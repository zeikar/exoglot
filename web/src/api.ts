// The one call the page makes. Type-only imports from the server side, so no server code ships.
import { BROWSER_TIMEOUT_MS } from '../../src/config.ts';
import type { TranslateResult } from '../../src/core/types.ts';
import type { ErrorCode } from '../../src/server/handler.ts';

// `target` is `navi` into Na'vi, where the input may be in any language, or the language to
// translate a Na'vi text into.
export interface TranslateRequest {
  text: string;
  target: string;
}

export type ApiFailure =
  // The function answered with its typed error.
  | { kind: 'api'; status: number; code: ErrorCode; message: string }
  // Nothing came back within the browser's budget, which is above the function's own limit.
  | { kind: 'timeout' }
  // The request never reached the function (offline, refused, blocked by CORS).
  | { kind: 'network' }
  // An answer that is not the API's JSON.
  | { kind: 'bad_response'; status: number }
  // This build was made without VITE_API_URL.
  | { kind: 'no_endpoint' };

export type ApiOutcome =
  | { ok: true; result: TranslateResult }
  | { ok: false; failure: ApiFailure }
  // A newer request replaced this one; its caller ignores it.
  | { ok: false; aborted: true };

export interface ClientOptions {
  url: string | undefined;
  timeoutMs?: number;
  fetch?: typeof fetch;
}

const ERROR_CODES: readonly string[] = [
  'bad_request',
  'origin_not_allowed',
  'method_not_allowed',
  'not_configured',
  'busy',
  'upstream_error',
] satisfies ErrorCode[];

function readError(status: number, body: unknown): ApiFailure {
  const error = (body as { error?: { code?: unknown; message?: unknown } } | null)?.error;
  if (error && typeof error.code === 'string' && ERROR_CODES.includes(error.code)) {
    return { kind: 'api', status, code: error.code as ErrorCode, message: typeof error.message === 'string' ? error.message : '' };
  }
  return { kind: 'bad_response', status };
}

// Each call aborts the one before it, so only the latest answer is ever rendered.
export function createClient({ url, timeoutMs = BROWSER_TIMEOUT_MS, fetch: fetchImpl = fetch }: ClientOptions) {
  let current: AbortController | null = null;

  return async function translate(request: TranslateRequest): Promise<ApiOutcome> {
    current?.abort();
    if (!url) return { ok: false, failure: { kind: 'no_endpoint' } };
    const controller = new AbortController();
    current = controller;
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);

    try {
      const response = await fetchImpl(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
        signal: controller.signal,
      });
      let body: unknown;
      try {
        body = await response.json();
      } catch (error) {
        // An abort while the body streams in is a timeout or a newer request, not a bad answer.
        if (controller.signal.aborted) throw error;
        return { ok: false, failure: { kind: 'bad_response', status: response.status } };
      }
      if (!response.ok) return { ok: false, failure: readError(response.status, body) };
      const result = body as Partial<Record<'status' | 'direction' | 'errors' | 'untranslatable', unknown>> | null;
      if (
        !result ||
        typeof result !== 'object' ||
        typeof result.status !== 'string' ||
        typeof result.direction !== 'string' ||
        !Array.isArray(result.errors) ||
        !Array.isArray(result.untranslatable)
      ) {
        return { ok: false, failure: { kind: 'bad_response', status: response.status } };
      }
      return { ok: true, result: body as TranslateResult };
    } catch {
      if (timedOut) return { ok: false, failure: { kind: 'timeout' } };
      if (controller.signal.aborted) return { ok: false, aborted: true };
      return { ok: false, failure: { kind: 'network' } };
    } finally {
      clearTimeout(timer);
      if (current === controller) current = null;
    }
  };
}
