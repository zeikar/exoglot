import type { Parse, Unit, UpstreamFailure } from '../morphology/types.ts';

export type IssueCode =
  | 'unknown_word'
  | 'corrected_form'
  | 'claim_mismatch'
  | 'structure'
  | 'case_agreement'
  | 'attributive'
  | 'dialect'
  | 'no_words'
  | 'unconfirmed'
  | 'loan'
  | 'unofficial'
  | 'name';

export interface Issue {
  code: IssueCode;
  // Index into the units; null when the issue is about the whole sentence.
  unit: number | null;
  message: string;
  // For display only.
  hint?: string;
  // A form the analyzer itself supplied that can replace the unit's text as it stands; set only
  // when the claims single it out.
  replacement?: string;
}

// What the model says a token is. A si-verb may be claimed as one token or as two.
export interface Claim {
  surface: string;
  lemma: string;
  affixes: string[];
}

export type CaseOutcome = 'passed' | 'failed' | 'unchecked';

export interface Validation {
  units: Unit[];
  // Per unit: the parses the case and attributive rules and the breakdown may read, and nothing else.
  admissible: Parse[][];
  errors: Issue[];
  warnings: Issue[];
  caseCheck: CaseOutcome;
  // At least one word unit, and every word unit has an exact Forest parse. The one flag that
  // decides whether the text may be shown as a sentence rather than a draft.
  allExact: boolean;
}

export type ValidationResult = ({ ok: true } & Validation) | { ok: false; failure: UpstreamFailure };
