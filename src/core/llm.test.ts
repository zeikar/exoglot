// No request leaves the process: the SDK's fetch is stubbed for every test.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_OUTPUT_TOKENS, REASONING_EFFORT } from '../config.ts';
import { generate, LlmError } from './llm.ts';
import { translationSchema } from './schema.ts';

const request = {
  model: 'gpt-5.6-terra',
  prefix: 'Stable rules.',
  content: 'Per-request input.',
  schema: translationSchema,
  schemaName: 'translation',
};
const valid = { sentence: 'oel ngati kameie', tokens: [], untranslatable: [] };

function respond(overrides: Record<string, unknown> = {}, text = JSON.stringify(valid)) {
  return {
    id: 'resp_1',
    object: 'response',
    status: 'completed',
    model: 'gpt-5.6-terra-2026-11-01',
    error: null,
    incomplete_details: null,
    output: [
      {
        type: 'message',
        id: 'msg_1',
        role: 'assistant',
        status: 'completed',
        content: [{ type: 'output_text', text, annotations: [] }],
      },
    ],
    usage: {
      input_tokens: 1200,
      input_tokens_details: { cached_tokens: 512, cache_write_tokens: 300 },
      output_tokens: 80,
      output_tokens_details: { reasoning_tokens: 40 },
      total_tokens: 1280,
    },
    ...overrides,
  };
}

const fetchMock = vi.fn<typeof fetch>();
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

beforeEach(() => {
  vi.stubEnv('OPENAI_API_KEY', 'test-key');
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const kindOf = async (promise: Promise<unknown>) => {
  const error = await promise.catch((e: unknown) => e);
  expect(error).toBeInstanceOf(LlmError);
  return (error as LlmError).kind;
};

describe('generate', () => {
  it('sends the prefix as a cached developer message, the content as a user message, and a strict text format', async () => {
    fetchMock.mockResolvedValueOnce(json(respond()));
    await generate(request);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toMatch(/\/responses$/);
    const body = JSON.parse(String(init!.body));
    expect(body).toEqual({
      model: 'gpt-5.6-terra',
      input: [
        {
          role: 'developer',
          content: [{ type: 'input_text', text: 'Stable rules.', prompt_cache_breakpoint: { mode: 'explicit' } }],
        },
        { role: 'user', content: 'Per-request input.' },
      ],
      prompt_cache_options: { mode: 'explicit' },
      text: { format: { type: 'json_schema', name: 'translation', strict: true, schema: expect.any(Object) } },
      reasoning: { effort: REASONING_EFFORT },
      max_output_tokens: MAX_OUTPUT_TOKENS,
    });
    expect(body).not.toHaveProperty('instructions');
    expect(body).not.toHaveProperty('tools');
    expect(body.text.format.schema).toMatchObject({ additionalProperties: false, required: ['sentence', 'tokens', 'untranslatable'] });
  });

  it('returns the parsed output, the reported model and the split usage', async () => {
    fetchMock.mockResolvedValueOnce(json(respond()));
    expect(await generate(request)).toEqual({
      output: valid,
      model: 'gpt-5.6-terra-2026-11-01',
      usage: { uncachedInput: 388, cachedRead: 512, cacheWrite: 300, output: 80 },
    });
  });

  it('reports cache writes as null when the response leaves them out', async () => {
    const usage = { input_tokens: 1200, input_tokens_details: { cached_tokens: 0 }, output_tokens: 80 };
    fetchMock.mockResolvedValueOnce(json(respond({ usage })));
    expect((await generate(request)).usage).toEqual({ uncachedInput: 1200, cachedRead: 0, cacheWrite: null, output: 80 });
  });

  it('parses only the final answer, not a commentary message before it', async () => {
    const output = [
      { type: 'message', id: 'msg_0', role: 'assistant', status: 'completed', phase: 'commentary', content: [{ type: 'output_text', text: 'Thinking aloud.', annotations: [] }] },
      { type: 'message', id: 'msg_1', role: 'assistant', status: 'completed', phase: 'final_answer', content: [{ type: 'output_text', text: JSON.stringify(valid), annotations: [] }] },
    ];
    fetchMock.mockResolvedValueOnce(json(respond({ output })));
    expect((await generate(request)).output).toEqual(valid);
  });

  it('types a response without usage as a provider error', async () => {
    fetchMock.mockResolvedValueOnce(json(respond({ usage: undefined })));
    const error = await generate(request).catch((e: unknown) => e);
    expect(error).toMatchObject({ kind: 'provider', message: 'response carried no usage' });
  });

  it('types a failed response as a provider error, with its message only when it has one', async () => {
    fetchMock.mockResolvedValueOnce(json(respond({ status: 'failed' })));
    expect(await generate(request).catch((e: unknown) => e)).toMatchObject({ kind: 'provider', message: 'response failed' });
    fetchMock.mockResolvedValueOnce(json(respond({ status: 'failed', error: { code: 'server_error', message: 'Boom' } })));
    expect(await generate(request).catch((e: unknown) => e)).toMatchObject({ kind: 'provider', message: 'response failed: Boom' });
  });

  it('types a refusal', async () => {
    const output = [
      { type: 'message', id: 'msg_1', role: 'assistant', status: 'completed', content: [{ type: 'refusal', refusal: 'No.' }] },
    ];
    fetchMock.mockResolvedValueOnce(json(respond({ output })));
    expect(await kindOf(generate(request))).toBe('refusal');
  });

  it('types an incomplete response', async () => {
    fetchMock.mockResolvedValueOnce(json(respond({ status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' } })));
    expect(await kindOf(generate(request))).toBe('incomplete');
  });

  it.each([
    ['not JSON', '{"sentence": '],
    ['off the schema', JSON.stringify({ sentence: 'x', tokens: [] })],
  ])('types an output that is %s as a schema error', async (_, text) => {
    fetchMock.mockResolvedValueOnce(json(respond({}, text)));
    expect(await kindOf(generate(request))).toBe('schema');
  });

  it('types a rate limit and makes no retry', async () => {
    fetchMock.mockResolvedValue(json({ error: { message: 'Rate limit reached' } }, 429));
    expect(await kindOf(generate(request))).toBe('rate_limit');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('types a refused key as an auth error, with no retry', async () => {
    fetchMock.mockResolvedValue(json({ error: { message: 'Incorrect API key' } }, 401));
    expect(await kindOf(generate(request))).toBe('auth');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('types any other API failure as a provider error, with no retry', async () => {
    fetchMock.mockResolvedValue(json({ error: { message: 'Server error' } }, 500));
    expect(await kindOf(generate(request))).toBe('provider');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('times out at the caller\'s shorter deadline', async () => {
    fetchMock.mockImplementation(
      (_, init) =>
        new Promise((_, reject) => init!.signal!.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))),
    );
    expect(await kindOf(generate({ ...request, timeoutMs: 20 }))).toBe('timeout');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('types a body cut off or not JSON as a provider error', async () => {
    fetchMock.mockResolvedValue(
      new Response(new ReadableStream({ start: (body) => (body.enqueue(new TextEncoder().encode('{"id":')), body.error(new TypeError('terminated'))) }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
    expect(await kindOf(generate(request))).toBe('provider');
    fetchMock.mockResolvedValue(new Response('{"id": ', { status: 200, headers: { 'content-type': 'application/json' } }));
    expect(await kindOf(generate(request))).toBe('provider');
    fetchMock.mockResolvedValue(json(respond({ output: {} })));
    expect(await kindOf(generate(request))).toBe('provider');
  });

  it('lets a fault in building the request through as it is, before anything is sent', async () => {
    const broken = { ...request, schema: { ...translationSchema, _def: null } as unknown as typeof translationSchema };
    const error = await generate(broken).catch((e: unknown) => e);
    expect(error).not.toBeInstanceOf(LlmError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('times out at the deadline when the headers come and the body does not', async () => {
    fetchMock.mockImplementation(
      async (_, init) =>
        new Response(new ReadableStream({ start: (body) => init!.signal!.addEventListener('abort', () => body.error(new DOMException('aborted', 'AbortError'))) }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
    );
    const started = Date.now();
    expect(await kindOf(generate({ ...request, timeoutMs: 50 }))).toBe('timeout');
    expect(Date.now() - started).toBeLessThan(2_000);
  });
});
