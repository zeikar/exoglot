// One card per word unit, read from the data the case rule and the judge read: the validator's
// admissible parses (the claimed parse when claims were given, every exact parse otherwise).
import type { GlossProvider } from '../gloss/types.ts';
import type { Case, Morpheme } from '../morphology/types.ts';
import type { Parse } from '../morphology/types.ts';
import { fold } from '../morphology/reykunyu.ts';
import { toIpa } from '../phonetics/ipa.ts';
import type { Validation } from '../validate/types.ts';
import type { ResultIssue } from './types.ts';

export interface CardMorpheme {
  kind: Morpheme['kind'];
  form: string;
  // Index in the noun step's seven slots or the verb step's three; null elsewhere.
  slot: number | null;
  meaning: string;
}

export interface CardReading {
  root: string;
  pos: string;
  gloss: string | null;
  case: Case | null;
  attributive: 'prenoun' | 'postnoun' | null;
  morphemes: CardMorpheme[];
  status: 'unconfirmed' | 'loan' | 'unofficial' | null;
  // Some of the word's morphology could not be mapped, so `morphemes` may be incomplete.
  unmapped: boolean;
}

export interface CardIssue {
  code: ResultIssue['code'];
  message: string;
  hint?: string;
}

export interface WordCard {
  unit: number;
  // The unit's text as it stands in the sentence; a si-verb is one card.
  surface: string;
  // Null for a word with no admissible parse (unknown, correction only, respelled, or a claim that
  // matches none): no gloss is guessed.
  reading: CardReading | null;
  // The word's other admissible readings; `reading` is the first.
  otherReadings: CardReading[];
  // IPA of the surface by `reading`, words separated by spaces. Null without a reading, and for a
  // word with letters Forest Na'vi doesn't have.
  pronunciation: string | null;
  // Na'vi input only: the word never reached the model.
  unverified: boolean;
  errors: CardIssue[];
}

const readingOf = (parse: Parse, gloss: GlossProvider): CardReading => ({
  root: parse.lemma,
  pos: parse.pos,
  gloss: gloss.gloss(parse),
  case: parse.case,
  attributive: parse.attributive,
  morphemes: parse.morphemes.map((m) => ({ kind: m.kind, form: m.form, slot: m.slot, meaning: m.en })),
  status: parse.status,
  unmapped: parse.unmapped,
});

// In a unit of several words (`kaltxì si`) the dictionary's pronunciation is the first one's.
function pronounce(tokens: string[], parse: Parse): string | null {
  // The affixes of a si-verb are on `si`.
  const affixes = tokens.length === 1 ? parse.morphemes : [];
  const words = tokens.map((t, i) => toIpa(fold(t), i === 0 ? parse.pronunciation : null, affixes, parse.lemma));
  return words.includes(null) ? null : words.join(' ');
}

// `errors` is the request's final list, so an error that came after validation (a lost
// placeholder) is on its card too; `unverified` lists the units of the input's unverified spans.
export function buildBreakdown(
  { units, admissible }: Pick<Validation, 'units' | 'admissible'>,
  errors: ResultIssue[],
  gloss: GlossProvider,
  unverified: number[] = [],
): WordCard[] {
  return units.flatMap((u, i): WordCard[] => {
    if (u.kind !== 'word') return [];
    const [parse, ...others] = admissible[i]!;
    return [
      {
        unit: i,
        surface: u.tokens.join(' '),
        reading: parse ? readingOf(parse, gloss) : null,
        otherReadings: others.map((p) => readingOf(p, gloss)),
        pronunciation: parse ? pronounce(u.tokens, parse) : null,
        unverified: unverified.includes(i),
        errors: errors.filter((e) => e.unit === i).map((e) => ({ code: e.code, message: e.message, ...('hint' in e && e.hint ? { hint: e.hint } : {}) })),
      },
    ];
  });
}
