import { describe, expect, it } from 'vitest';
import { createClient } from './api.ts';
import * as fx from './fixtures.ts';

const REQUEST = { text: 'I see you', source: 'en', target: 'navi' };
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('the API client', () => {
  it('posts the request as JSON and returns the result', async () => {
    let sent: RequestInit | undefined;
    const translate = createClient({
      url: 'http://api.test/',
      fetch: async (_url, init) => {
        sent = init;
        return json(200, fx.validatedPassed);
      },
    });
    expect(await translate(REQUEST)).toEqual({ ok: true, result: fx.validatedPassed });
    expect(sent?.method).toBe('POST');
    expect(JSON.parse(String(sent?.body))).toEqual(REQUEST);
  });

  it('reads the function\'s typed error', async () => {
    const translate = createClient({ url: 'http://api.test/', fetch: async () => json(503, { error: { code: 'not_configured', message: 'the translator is not configured' } }) });
    expect(await translate(REQUEST)).toEqual({
      ok: false,
      failure: { kind: 'api', status: 503, code: 'not_configured', message: 'the translator is not configured' },
    });
  });

  it('reports an answer that is not the API\'s JSON', async () => {
    const translate = createClient({ url: 'http://api.test/', fetch: async () => new Response('<html>', { status: 502 }) });
    expect(await translate(REQUEST)).toEqual({ ok: false, failure: { kind: 'bad_response', status: 502 } });
  });

  it('reports a 200 whose body is not a result', async () => {
    for (const body of [{ status: 'validated', direction: 'to_navi' }, { ...fx.validatedPassed, errors: null }, { ...fx.validatedPassed, untranslatable: 'x' }]) {
      const translate = createClient({ url: 'http://api.test/', fetch: async () => json(200, body) });
      expect(await translate(REQUEST)).toEqual({ ok: false, failure: { kind: 'bad_response', status: 200 } });
    }
  });

  it('reports a request that never arrived', async () => {
    const translate = createClient({ url: 'http://api.test/', fetch: () => Promise.reject(new TypeError('Failed to fetch')) });
    expect(await translate(REQUEST)).toEqual({ ok: false, failure: { kind: 'network' } });
  });

  const hanging: typeof fetch = (_url, init) =>
    new Promise((_, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))));

  it('times out', async () => {
    const translate = createClient({ url: 'http://api.test/', timeoutMs: 10, fetch: hanging });
    expect(await translate(REQUEST)).toEqual({ ok: false, failure: { kind: 'timeout' } });
  });

  it('aborts the previous request when a new one starts', async () => {
    let n = 0;
    const translate = createClient({
      url: 'http://api.test/',
      fetch: (url, init) => (n++ === 0 ? hanging(url, init) : Promise.resolve(json(200, fx.validatedPassed))),
    });
    const first = translate(REQUEST);
    const second = translate(REQUEST);
    expect(await first).toEqual({ ok: false, aborted: true });
    expect(await second).toEqual({ ok: true, result: fx.validatedPassed });
  });

  it('fails plainly when the build has no API URL', async () => {
    expect(await createClient({ url: undefined })(REQUEST)).toEqual({ ok: false, failure: { kind: 'no_endpoint' } });
  });
});
