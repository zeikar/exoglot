// The two custom GA4 events. gtag exists only on zeikar.dev (the inline script in index.html), so
// they are no-ops in dev, preview and tests. Neither carries the text, its length or the output.
import type { Direction } from '../../src/core/types.ts';
import type { ApiFailure, ApiOutcome } from './api.ts';
import type { Rating } from './render.ts';

declare global {
  interface Window {
    gtag?: (...args: unknown[]) => void;
  }
}

type Finished = Exclude<ApiOutcome, { aborted: true }>;

export function resultLabel(outcome: Finished): string {
  if (!outcome.ok) return failureLabel(outcome.failure);
  const result = outcome.result;
  if (result.status === 'validation_unavailable') return 'unavailable';
  if (result.status === 'validated') return 'validated';
  if (result.direction === 'to_navi') return result.draft !== undefined ? 'draft' : 'unvalidated';
  if (result.translation !== undefined) return 'unvalidated';
  // No translation: the model lost or invented a placeholder, or the input had no Na'vi words at all.
  return result.errors.some((e) => e.code === 'placeholder') ? 'withheld' : 'no_words';
}

function failureLabel(failure: ApiFailure): string {
  return failure.kind === 'api' ? failure.code : failure.kind;
}

// `lang` is the output language out of Na'vi; into Na'vi the input's is not known, and it is `any`.
const paramsOf = (direction: Direction, lang: string | null, outcome: Finished) => ({ direction, lang: lang ?? 'any', result: resultLabel(outcome) });

export function trackTranslate(direction: Direction, lang: string | null, outcome: Finished) {
  window.gtag?.('event', 'translate', paramsOf(direction, lang, outcome));
}

export function trackFeedback(rating: Rating, direction: Direction, lang: string | null, outcome: Finished) {
  window.gtag?.('event', 'translate_feedback', { rating, ...paramsOf(direction, lang, outcome) });
}
