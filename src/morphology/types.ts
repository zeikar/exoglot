// The analysis the validator, the breakdown and the judge all read, whatever produced it.
import type { RootPronunciation } from '../phonetics/ipa.ts';

export interface Morphology {
  analyze(sentence: string): Promise<Analysis>;
}

export type Analysis = { ok: true; units: Unit[] } | { ok: false; failure: UpstreamFailure };

// Kept apart from an unknown word: the analyzer could not be asked, or its answer can't be read.
export interface UpstreamFailure {
  reason: 'network' | 'timeout' | 'status' | 'shape';
  detail: string;
}

export interface Unit {
  // As they stand in the normalized sentence; a si-verb or a phrase entry spans several.
  tokens: string[];
  // Punctuation stands alone in the text and has no parses; a word with no parses is unknown.
  kind: 'word' | 'punctuation';
  // The Forest spelling the analyzer looked up, when it rewrote the token (`bay` as `pxay`),
  // folded like the token is for comparison: lowercase, punctuation dropped at the word edges.
  respelled: string | null;
  parses: Parse[];
}

export type Case = 'subjective' | 'agentive' | 'patientive' | 'dative' | 'genitive' | 'topical' | 'adposition';
export type GrammaticalNumber = 'singular' | 'dual' | 'trial' | 'plural';

export interface Parse {
  lemma: string;
  pos: string;
  // Null for an ordinary entry; `name` is no entry but a name written by its sound (names.ts).
  status: 'unconfirmed' | 'loan' | 'unofficial' | 'name' | null;
  // From the noun step's slots; null when the parse has no noun step.
  case: Case | null;
  number: GrammaticalNumber | null;
  // An attributive adjective's side of its noun: `prenoun` (`lora utral`) or `postnoun` (`utral alor`).
  attributive: 'prenoun' | 'postnoun' | null;
  morphemes: Morpheme[];
  steps: DerivationStep[];
  // A step of a type this mapper doesn't know: its morphology is shown as unmapped.
  unmapped: boolean;
  gloss: string;
  // The lemma's, not the inflected form's; null when the dictionary has none.
  pronunciation: RootPronunciation | null;
  // As Reykunyu spells them (a bare proper noun keeps its capital); `exact` compares them in
  // lowercase with the folded token.
  licenses: string[];
  exact: boolean;
  // The first licensed surface, on an inexact parse only.
  corrected: string | null;
}

export interface Morpheme {
  kind: 'prefix' | 'infix' | 'suffix';
  form: string;
  // Index in the noun step's seven slots or the verb step's three; null elsewhere.
  slot: number | null;
  en: string;
  // A combined infix (`alm`) lists the infixes it is made of.
  parts: Morpheme[];
}

export interface DerivationStep {
  type: string;
  root: string;
  result: string[];
  translation: string | null;
}
