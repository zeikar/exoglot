// The translate endpoint as a plain Request to Response function, so the Vercel entry and the
// local dev server share it and the tests pass fakes in.
import { ALLOWED_ORIGINS, INPUT_CAP } from '../config.ts';
import { LlmError } from '../core/llm.ts';
import { normalize } from '../core/normalize.ts';
import type { TranslateInput } from '../core/pipeline.ts';
import type { TranslateResult } from '../core/types.ts';
import { getLanguage } from '../lang/index.ts';

export interface HandlerDeps {
  translate(input: TranslateInput): Promise<TranslateResult>;
  // False when the provider key is missing, so the function answers instead of crashing.
  keyConfigured(): boolean;
  // Status, lengths and timings only: never a request's text. (api/translate.ts logs a repair's outcome itself.)
  log(entry: Record<string, unknown>): void;
}

export type ErrorCode = 'bad_request' | 'origin_not_allowed' | 'method_not_allowed' | 'not_configured' | 'busy' | 'upstream_error';

// Far above any valid body (300 characters), so a larger one is refused before it is parsed.
const MAX_BODY_CHARS = 4096;

const NAVI = 'navi';

class BadRequest extends Error {}

function parse(body: string): TranslateInput {
  if (body.length > MAX_BODY_CHARS) throw new BadRequest('the request body is too large');
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    throw new BadRequest('the body is not JSON');
  }
  const { text, source, target } = (json && typeof json === 'object' ? json : {}) as Record<string, unknown>;
  if (typeof text !== 'string' || typeof source !== 'string' || typeof target !== 'string') {
    throw new BadRequest('text, source and target must be strings');
  }
  if ((source === NAVI) === (target === NAVI)) throw new BadRequest("exactly one of source and target must be 'navi'");
  const human = source === NAVI ? target : source;
  const language = getLanguage(human);
  if (!language) throw new BadRequest(`unknown language '${human.slice(0, 20)}'`);
  const normalized = normalize(text);
  if (normalized === '') throw new BadRequest('the text is empty');
  if (normalized.length > INPUT_CAP) throw new BadRequest(`the text is over ${INPUT_CAP} characters`);
  return { text: normalized, direction: source === NAVI ? 'from_navi' : 'to_navi', language };
}

// A provider that is busy, rate limited or too slow is worth retrying later; anything else is
// not this request's to fix.
function isBusy(error: unknown): boolean {
  if (!(error instanceof LlmError)) return false;
  if (error.kind === 'timeout' || error.kind === 'rate_limit') return true;
  const status = (error.cause as { status?: unknown } | undefined)?.status;
  return error.kind === 'provider' && (status === 503 || status === 529);
}

export function createHandler(deps: HandlerDeps): (request: Request) => Promise<Response> {
  return async (request) => {
    const started = Date.now();
    const origin = request.headers.get('Origin');
    const allowed = origin === null || (ALLOWED_ORIGINS as readonly string[]).includes(origin);
    const headers: Record<string, string> = { Vary: 'Origin' };
    // A request with no Origin is not from a browser page, and CORS is no access control for it.
    if (origin !== null && allowed) headers['Access-Control-Allow-Origin'] = origin;

    const entry: Record<string, unknown> = { method: request.method };
    const respond = (status: number, body: unknown, extra: Record<string, string> = {}) => {
      deps.log({ ...entry, status, ms: Date.now() - started });
      return Response.json(body, { status, headers: { ...headers, ...extra } });
    };
    const fail = (status: number, code: ErrorCode, message: string, extra?: Record<string, string>) => {
      entry.code = code;
      return respond(status, { error: { code, message } }, extra);
    };

    if (!allowed) return fail(403, 'origin_not_allowed', 'this origin may not call the API');
    if (request.method === 'OPTIONS') {
      deps.log({ ...entry, status: 204, ms: Date.now() - started });
      return new Response(null, {
        status: 204,
        headers: { ...headers, 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400' },
      });
    }
    if (request.method !== 'POST') return fail(405, 'method_not_allowed', 'use POST', { Allow: 'POST, OPTIONS' });

    let input: TranslateInput;
    try {
      // A body that can't be read (the client hung up, a bad encoding) is the client's fault too.
      input = parse(await request.text().catch(() => { throw new BadRequest('the body could not be read'); }));
    } catch (error) {
      if (error instanceof BadRequest) return fail(400, 'bad_request', error.message);
      throw error;
    }
    entry.direction = input.direction;
    entry.language = input.language.code;
    entry.chars = input.text.length;

    if (!deps.keyConfigured()) return fail(503, 'not_configured', 'the translator is not configured');

    try {
      const result = await deps.translate(input);
      entry.result = result.status;
      return respond(200, result);
    } catch (error) {
      entry.cause = error instanceof LlmError ? error.kind : 'unexpected';
      // A key the provider refuses is a deployment fault; retrying can't help.
      if (error instanceof LlmError && error.kind === 'auth') return fail(503, 'not_configured', 'the translator is not configured');
      return isBusy(error)
        ? fail(503, 'busy', 'the language model is busy or slow; try again in a moment', { 'Retry-After': '10' })
        : fail(502, 'upstream_error', 'the translation failed');
    }
  };
}
