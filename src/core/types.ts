// The pipeline's result, the shape the API returns. The unions make the rules below hold by type.
import type { UpstreamFailure } from '../morphology/types.ts';
import type { CaseOutcome, Issue } from '../validate/types.ts';
import type { WordCard } from './breakdown.ts';
import type { Translation } from './schema.ts';

export type Direction = 'to_navi' | 'from_navi';

// `validated`: every word and the case marking checked with no error; the meaning is not checked.
// `unvalidated`: checked, with errors attached. `validation_unavailable`: Reykunyu could check
// nothing (unreachable, or an answer that can't be read).
export type Status = 'validated' | 'unvalidated' | 'validation_unavailable';

// A placeholder the model lost, repeated or invented; `unit` is the input unit it stood for.
export interface PlaceholderIssue {
  code: 'placeholder';
  unit: number | null;
  message: string;
}

// Reykunyu could not be asked, or its answer could not be read.
export interface UpstreamIssue {
  code: 'upstream';
  unit: null;
  reason: UpstreamFailure['reason'];
  message: string;
}

export type ResultIssue = Issue | PlaceholderIssue | UpstreamIssue;

// `described` is there when the concept can be said with other words, which a reader who saw only
// their dictionary meanings recognised (src/core/describe.ts); `literal` gives those meanings word by
// word. They are not in the sentence, and it is still a concept no equivalent was found for.
export type Untranslatable = Translation['untranslatable'][number] & { described?: { navi: string; literal: string } };

interface Common {
  caseCheck: CaseOutcome;
  warnings: Issue[];
  untranslatable: Untranslatable[];
}

// Every analyzed result carries one card per word, from the analysis the validator used. The
// glosses are in `glossLanguage`, which is `en` for a language with no provider of its own.
interface Analyzed {
  breakdown: WordCard[];
  glossLanguage: string;
}

interface Unavailable {
  status: 'validation_unavailable';
  caseCheck: 'unchecked';
  errors: [UpstreamIssue];
  breakdown?: never;
  glossLanguage?: never;
}

// A Na'vi output is a `sentence` only when it has a word and every word has an exact Forest parse
// (the validator's `allExact`); otherwise it is a `draft`. Never both, and `validated` only with a
// sentence and no error.
type ToNavi = Common & { direction: 'to_navi' };
type ToNaviAnalyzed = ToNavi & Analyzed;
export type ToNaviResult =
  | (ToNaviAnalyzed & { status: 'validated'; sentence: string; draft?: never; errors: [] })
  | (ToNaviAnalyzed & { status: 'unvalidated'; sentence: string; draft?: never; errors: ResultIssue[] })
  | (ToNaviAnalyzed & { status: 'unvalidated'; draft: string; sentence?: never; errors: ResultIssue[] })
  | (ToNavi & Unavailable & { draft: string; sentence?: never });

// An input word with no exact Forest parse, which the model saw only as a placeholder: `at` is
// where it was put back in `translation`, or null when the translation was withheld.
export interface UnverifiedSpan {
  unit: number;
  text: string;
  at: number;
}
export type WithheldSpan = Omit<UnverifiedSpan, 'at'> & { at: null };

type FromNavi = Common & Analyzed & { direction: 'from_navi' };
export type FromNaviResult =
  | (FromNavi & { status: 'validated'; translation: string; unverifiedInput: []; errors: [] })
  | (FromNavi & { status: 'unvalidated'; translation: string; unverifiedInput: UnverifiedSpan[]; errors: ResultIssue[] })
  // A placeholder did not come back exactly once.
  | (FromNavi & {
      status: 'unvalidated';
      translation?: never;
      unverifiedInput: WithheldSpan[];
      errors: [PlaceholderIssue, ...ResultIssue[]];
    })
  // Nothing to translate (`no_words`); the model is not called.
  | (FromNavi & { status: 'unvalidated'; translation?: never; unverifiedInput: []; errors: ResultIssue[] })
  | (Common & { direction: 'from_navi' } & Unavailable & { translation?: never; unverifiedInput: [] });

export type TranslateResult = ToNaviResult | FromNaviResult;
