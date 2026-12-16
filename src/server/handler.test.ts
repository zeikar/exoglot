import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { BROWSER_TIMEOUT_MS, FUNCTION_MAX_DURATION_S, GAP_TIMEOUT_MS, KEYWORD_TIMEOUT_MS, LLM_TIMEOUT_MS, PIPELINE_DEADLINE_MS, REPAIR_TIMEOUT_MS, REYKUNYU_TIMEOUT_MS } from '../config.ts';
import { LlmError } from '../core/llm.ts';
import type { TranslateResult } from '../core/types.ts';
import { createHandler, type HandlerDeps } from './handler.ts';

const ORIGIN = 'http://localhost:5173';
const canned = { direction: 'to_navi', status: 'validated', caseCheck: 'passed', sentence: 'Oel ngati kameie.', errors: [], warnings: [], untranslatable: [], breakdown: [], glossLanguage: 'en' } as unknown as TranslateResult;

function setup(over: Partial<HandlerDeps> = {}) {
  const translate = vi.fn<HandlerDeps['translate']>(async () => canned);
  const log = vi.fn();
  const handler = createHandler({ translate, keyConfigured: () => true, log, ...over });
  const post = (body: unknown, headers: Record<string, string> = { Origin: ORIGIN }) =>
    handler(new Request('http://x/api/translate', { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) }));
  return { translate, log, handler, post };
}

const good = { text: 'I see you', target: 'navi' };
const errorCode = async (res: Response) => ((await res.json()) as { error: { code: string } }).error.code;

describe('handler', () => {
  it('answers the preflight for an allowed origin', async () => {
    const { handler } = setup();
    const res = await handler(new Request('http://x/', { method: 'OPTIONS', headers: { Origin: 'https://zeikar.dev' } }));
    expect(res.status).toBe(204);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('https://zeikar.dev');
    expect(res.headers.get('Access-Control-Allow-Methods')).toContain('POST');
    expect(res.headers.get('Access-Control-Allow-Headers')).toContain('Content-Type');
  });

  it('refuses an origin outside the list, preflight included, without translating', async () => {
    const { handler, post, translate } = setup();
    const res = await post(good, { Origin: 'https://example.com' });
    expect(res.status).toBe(403);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull();
    expect(await errorCode(res)).toBe('origin_not_allowed');
    expect((await handler(new Request('http://x/', { method: 'OPTIONS', headers: { Origin: 'https://example.com' } }))).status).toBe(403);
    expect(translate).not.toHaveBeenCalled();
  });

  it('accepts POST only', async () => {
    const { handler } = setup();
    const res = await handler(new Request('http://x/', { method: 'GET', headers: { Origin: ORIGIN } }));
    expect(res.status).toBe(405);
    expect(await errorCode(res)).toBe('method_not_allowed');
  });

  it('caps the text at 200 characters, after normalizing', async () => {
    const { post, translate } = setup();
    expect((await post({ ...good, text: 'a'.repeat(201) })).status).toBe(400);
    expect((await post({ ...good, text: 'a'.repeat(200) })).status).toBe(200);
    expect(translate).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['an unknown language', { ...good, target: 'xx' }],
    ['no target', { text: 'I see you' }],
    ['a non-string target', { ...good, target: 5 }],
    ['blank text', { ...good, text: '  ' }],
    ['a non-string text', { ...good, text: 5 }],
    ['not JSON', 'oops'],
    ['a JSON null', 'null'],
  ])('rejects %s with 400', async (_, body) => {
    const { post, translate } = setup();
    const res = await post(body);
    expect(res.status).toBe(400);
    expect(await errorCode(res)).toBe('bad_request');
    expect(translate).not.toHaveBeenCalled();
  });

  it('translates both ways with the normalized text', async () => {
    const { post, translate } = setup();
    const to = await post({ ...good, text: '  I   see you ' });
    expect(to.status).toBe(200);
    expect(to.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN);
    expect((await to.json()) as TranslateResult).toMatchObject({ status: 'validated', caseCheck: 'passed' });
    expect(translate.mock.calls[0]![0]).toEqual({ text: 'I see you', direction: 'to_navi' });

    await post({ text: 'Oel ngati kameie', target: 'ko' });
    expect(translate.mock.calls[1]![0]).toMatchObject({ direction: 'from_navi', language: { code: 'ko' } });
  });

  it('still answers a page that sends the input language too', async () => {
    const { post, translate } = setup();
    expect((await post({ text: '안녕', source: 'ko', target: 'navi' })).status).toBe(200);
    expect((await post({ text: 'Kaltxì', source: 'navi', target: 'ko' })).status).toBe(200);
    expect(translate.mock.calls.map(([input]) => input.direction)).toEqual(['to_navi', 'from_navi']);
  });

  it('logs the language only where one is asked for', async () => {
    const { post, log } = setup();
    await post(good);
    await post({ text: 'Kaltxì', target: 'ko' });
    expect(log.mock.calls[0]![0]).not.toHaveProperty('language');
    expect(log.mock.calls[1]![0]).toMatchObject({ language: 'ko' });
  });

  it('passes a validation_unavailable result through as a 200', async () => {
    const unavailable = { direction: 'to_navi', status: 'validation_unavailable', caseCheck: 'unchecked', draft: 'x', errors: [], warnings: [], untranslatable: [] } as unknown as TranslateResult;
    const { post } = setup({ translate: async () => unavailable });
    const res = await post(good);
    expect(res.status).toBe(200);
    expect(((await res.json()) as { status: string }).status).toBe('validation_unavailable');
  });

  it('maps a provider timeout and rate limit to 503, a provider fault to 502, with no message leaked', async () => {
    for (const [error, status, code] of [
      [new LlmError('timeout', 'secret detail'), 503, 'busy'],
      [new LlmError('rate_limit', 'secret detail'), 503, 'busy'],
      [new LlmError('provider', 'secret detail', { cause: Object.assign(new Error('x'), { status: 529 }) }), 503, 'busy'],
      [new LlmError('auth', 'secret detail'), 503, 'not_configured'],
      [new LlmError('provider', 'secret detail'), 502, 'upstream_error'],
      [new LlmError('schema', 'secret detail'), 502, 'upstream_error'],
      [new Error('secret detail'), 502, 'upstream_error'],
    ] as const) {
      const { post } = setup({ translate: async () => { throw error; } });
      const res = await post(good);
      const text = await res.text();
      expect(res.status).toBe(status);
      expect(text).toContain(code);
      expect(text).not.toContain('secret');
    }
  });

  it('answers 400 when the body cannot be read', async () => {
    const { handler, translate } = setup();
    const request = new Request('http://x/', { method: 'POST', headers: { Origin: ORIGIN }, body: '{}' });
    Object.defineProperty(request, 'text', { value: () => Promise.reject(new Error('aborted')) });
    const res = await handler(request);
    expect(res.status).toBe(400);
    expect(await errorCode(res)).toBe('bad_request');
    expect(translate).not.toHaveBeenCalled();
  });

  it('answers 503 not_configured without calling the pipeline when there is no key', async () => {
    const { post, translate } = setup({ keyConfigured: () => false });
    const res = await post(good);
    expect(res.status).toBe(503);
    expect(await errorCode(res)).toBe('not_configured');
    expect(translate).not.toHaveBeenCalled();
  });

  it('logs lengths and timings, never the text', async () => {
    const { post, log } = setup();
    await post({ ...good, text: 'a very private sentence' });
    await post({ ...good, text: 'another private one' }, { Origin: 'https://example.com' });
    const logged = JSON.stringify(log.mock.calls);
    expect(logged).not.toContain('private');
    expect(log.mock.calls[0]![0]).toMatchObject({ status: 200, chars: 'a very private sentence'.length, direction: 'to_navi' });
    expect(log.mock.calls[1]![0]).toMatchObject({ status: 403 });
  });
});

describe('time budgets', () => {
  const vercel = JSON.parse(readFileSync(new URL('../../vercel.json', import.meta.url), 'utf8')) as {
    functions: Record<string, { maxDuration: number; includeFiles: string }>;
  };
  const fn = vercel.functions['api/translate.ts']!;

  it('nest: keyword call + generation + gap look-up + repair + both Reykunyu calls < pipeline deadline < function max < browser timeout', () => {
    expect(KEYWORD_TIMEOUT_MS + LLM_TIMEOUT_MS + GAP_TIMEOUT_MS + REPAIR_TIMEOUT_MS + 2 * REYKUNYU_TIMEOUT_MS).toBeLessThan(PIPELINE_DEADLINE_MS);
    expect(PIPELINE_DEADLINE_MS).toBeLessThan(fn.maxDuration * 1000);
    expect(fn.maxDuration).toBe(FUNCTION_MAX_DURATION_S);
    expect(fn.maxDuration * 1000).toBeLessThan(BROWSER_TIMEOUT_MS);
  });

  it('serves no static output', () => {
    const config = vercel as unknown as Record<string, unknown>;
    expect(config.framework).toBeNull();
    expect(config.outputDirectory).toBe('public');
  });

  it('ships the data files the function reads at cold start', () => {
    expect(fn.includeFiles).toContain('data/lexicon.json');
    expect(fn.includeFiles).toContain('eval/naviteri.jsonl');
  });
});
