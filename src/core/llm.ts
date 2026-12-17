// The provider seam: the only file that imports the OpenAI SDK. One structured call through the
// Responses API, with no retries and an explicit deadline.
import OpenAI, { APIConnectionTimeoutError, AuthenticationError, OpenAIError, PermissionDeniedError, RateLimitError } from 'openai';
import { zodTextFormat } from 'openai/helpers/zod';
import type { z } from 'zod';
import { LLM_TIMEOUT_MS, MAX_OUTPUT_TOKENS, REASONING_EFFORT } from '../config.ts';

export interface GenerateRequest<T> {
  model: string;
  // The stable part of the prompt, identical across requests so its cache can be reused.
  prefix: string;
  // Everything that changes per request.
  content: string;
  schema: z.ZodType<T>;
  schemaName: string;
  // A caller's deadline shorter than the config's; a longer one is cut to the config's.
  timeoutMs?: number;
}

export interface Usage {
  // Input billed at the ordinary rate: input_tokens less cache reads and cache writes.
  uncachedInput: number;
  cachedRead: number;
  // Null when the response doesn't report it.
  cacheWrite: number | null;
  // Includes reasoning tokens.
  output: number;
}

export interface Generation<T> {
  output: T;
  // As the API reports it, which may be a dated snapshot of the requested id.
  model: string;
  usage: Usage;
}

// The seam as callers hold it: `generate` below, or a wrapper around it (the eval's budget).
export type Generate = <T>(request: GenerateRequest<T>) => Promise<Generation<T>>;

export type LlmErrorKind = 'refusal' | 'incomplete' | 'schema' | 'timeout' | 'rate_limit' | 'auth' | 'provider';

export class LlmError extends Error {
  readonly kind: LlmErrorKind;

  constructor(kind: LlmErrorKind, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'LlmError';
    this.kind = kind;
  }
}

// The deadline a request is actually sent with.
export const deadlineOf = (request: Pick<GenerateRequest<unknown>, 'timeoutMs'>): number =>
  Math.min(request.timeoutMs ?? LLM_TIMEOUT_MS, LLM_TIMEOUT_MS);

export async function generate<T>(request: GenerateRequest<T>): Promise<Generation<T>> {
  const timeout = deadlineOf(request);
  // The SDK's own timeout stops once the headers are in; this one holds until the body is read too.
  const deadline = new AbortController();
  // Built before the call, so that a fault in it is not taken for the provider's.
  const format = zodTextFormat(request.schema, request.schemaName);
  const timer = setTimeout(() => deadline.abort(), timeout);
  let response: OpenAI.Responses.Response;
  try {
    // Built per call so the key is read from the environment at call time.
    const client = new OpenAI({ timeout: LLM_TIMEOUT_MS, maxRetries: 0 });
    response = await client.responses.create(
      {
        model: request.model,
        // The prefix leads `input` as a developer message rather than going in top-level
        // `instructions`, which newer models place after the input, outside any cached prefix.
        // GPT-5.6 and later write their implicit breakpoint at the end of the last message, which
        // changes every request, so the prefix gets an explicit breakpoint and the request turns
        // implicit writes off (OpenAI's prompt-caching guide, read 2026-12-11).
        input: [
          {
            role: 'developer',
            content: [{ type: 'input_text', text: request.prefix, prompt_cache_breakpoint: { mode: 'explicit' } }],
          },
          { role: 'user', content: request.content },
        ],
        prompt_cache_options: { mode: 'explicit' },
        // A text format, never a function tool: tool use is outside the complimentary tokens.
        text: { format },
        reasoning: { effort: REASONING_EFFORT },
        max_output_tokens: MAX_OUTPUT_TOKENS,
      },
      { timeout, maxRetries: 0, signal: deadline.signal },
    );
  } catch (error) {
    if (error instanceof APIConnectionTimeoutError || deadline.signal.aborted) throw new LlmError('timeout', `no response within ${timeout} ms`, { cause: error });
    if (error instanceof RateLimitError) throw new LlmError('rate_limit', error.message, { cause: error });
    // A key the provider refuses fails every call alike, so it is a run-wide failure.
    if (error instanceof AuthenticationError || error instanceof PermissionDeniedError) throw new LlmError('auth', error.message, { cause: error });
    if (error instanceof OpenAIError) throw new LlmError('provider', error.message, { cause: error });
    // A response body cut off on the way (fetch rejects with a TypeError) or not JSON is the
    // provider's failure, which a caller can stand through.
    if (error instanceof TypeError || error instanceof SyntaxError) throw new LlmError('provider', error.message, { cause: error });
    throw error;
  } finally {
    clearTimeout(timer);
  }

  if (response.status === 'incomplete') {
    throw new LlmError('incomplete', `response incomplete: ${response.incomplete_details?.reason ?? 'no reason given'}`);
  }
  if (response.status !== 'completed') {
    const detail = response.error?.message;
    throw new LlmError('provider', `response ${response.status ?? 'without a status'}${detail ? `: ${detail}` : ''}`);
  }
  // A message may be marked as commentary on the way to the answer; only the answer is parsed.
  // A message without a phase is the answer.
  const answer: string[] = [];
  for (const item of response.output) {
    if (item.type !== 'message' || item.phase === 'commentary') continue;
    for (const part of item.content) {
      if (part.type === 'refusal') throw new LlmError('refusal', part.refusal);
      answer.push(part.text);
    }
  }
  // The budget is counted from usage, so a response without it can't be accounted for.
  if (!response.usage) throw new LlmError('provider', 'response carried no usage');

  let json: unknown;
  try {
    json = JSON.parse(answer.join(''));
  } catch (error) {
    throw new LlmError('schema', `output is not JSON: ${(error as Error).message}`, { cause: error });
  }
  const parsed = request.schema.safeParse(json);
  if (!parsed.success) {
    throw new LlmError('schema', `output does not match the schema: ${parsed.error.message}`, { cause: parsed.error });
  }

  const { input_tokens, input_tokens_details: details, output_tokens } = response.usage;
  // The SDK types it as a number, but OpenAI documents it as reported only "when available".
  const cacheWrite = typeof details?.cache_write_tokens === 'number' ? details.cache_write_tokens : null;
  const cachedRead = details?.cached_tokens ?? 0;
  return {
    output: parsed.data,
    model: response.model,
    usage: { uncachedInput: input_tokens - cachedRead - (cacheWrite ?? 0), cachedRead, cacheWrite, output: output_tokens },
  };
}
