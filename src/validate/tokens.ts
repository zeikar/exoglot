// Rules b, c, e and f: every word unit needs an exact Forest parse, and the model's claims must
// name one, except for a phrase entry claimed word by word (`claimMatches`). Units are Reykunyu's,
// so a si-verb or a phrase entry is checked as one unit.
import { normalize } from '../core/normalize.ts';
import { fold, PUNCTUATION_ONLY } from '../morphology/reykunyu.ts';
import type { Morpheme, Parse, Unit } from '../morphology/types.ts';
import type { Claim, Issue } from './types.ts';

export interface TokenCheck {
  errors: Issue[];
  warnings: Issue[];
  admissible: Parse[][];
  allExact: boolean;
}

const quote = (u: Unit) => `"${u.tokens.join(' ')}"`;
const sortedKey = (forms: string[]) => [...forms].sort().join(' ');
// Reykunyu lists each case suffix under one form (`l`, `t`, `r`, `ä`, `ri`) whatever the noun's
// ending made of it; the model may write the form it used. No other affix is spelled like these.
const CASE_ALLOMORPHS = new Map([
  ['ìl', 'l'],
  ['ti', 't'],
  ['it', 't'],
  ['ru', 'r'],
  ['ur', 'r'],
  ['yä', 'ä'],
  ['ìri', 'ri'],
]);
// The model may write `-l`, `‹ei›` or `<ei>`; the parse lists the bare form.
const affixForm = (a: string) => {
  const bare = normalize(a).toLowerCase().replace(/[-‹›<>\s]/g, '');
  return CASE_ALLOMORPHS.get(bare) ?? bare;
};

// Whether the claims covering a unit name this parse. A si-verb's lemma is its noun part, so
// `kaltxì si` (one token or two) names it as well as `kaltxì` does. A combined infix may be
// claimed whole (`alm`) or by its parts (`am`, `ol`). A phrase entry (`zola'u nìprrte'`, welcome)
// described word by word names its words, never the entry; standing exactly as the entry spells
// it, it is accepted.
function claimMatches(parse: Parse, claims: Claim[]): boolean {
  if (parse.pos === 'phr' && parse.exact && claims.length > 1) return true;
  const lemma = claims.map((c) => normalize(c.lemma).toLowerCase()).join(' ');
  const own = parse.lemma.toLowerCase();
  if (lemma !== own && !(parse.pos === 'nv:si' && lemma === `${own} si`)) return false;
  const claimed = sortedKey(claims.flatMap((c) => c.affixes.map(affixForm)).filter((a) => a !== ''));
  const whole = parse.morphemes.map((m) => m.form.toLowerCase());
  const parts = parse.morphemes.flatMap((m) => (m.parts.length > 0 ? m.parts : [m]).map((p) => p.form.toLowerCase()));
  return claimed === sortedKey(whole) || claimed === sortedKey(parts);
}

export const affixLabel = (m: Morpheme) => (m.kind === 'prefix' ? `${m.form}-` : m.kind === 'suffix' ? `-${m.form}` : `‹${m.form}›`);
const parseLabel = (p: Parse) => [p.lemma, ...p.morphemes.map(affixLabel)].join(' ');

const claimWords = (c: Claim) =>
  normalize(c.surface)
    .split(' ')
    .filter((w) => w !== '' && !PUNCTUATION_ONLY.test(w))
    .map(fold);

// The claims each unit covers, by folded word position: null for a unit no run of claims lines
// up with exactly. Null overall when the claims don't spell the sentence (a `structure` error),
// since then no claim can be placed.
function alignClaims(units: Unit[], claims: Claim[]): (Claim[] | null)[] | null {
  const words = claims.map(claimWords);
  const sentence = units.flatMap((u) => (u.kind === 'word' ? u.tokens.map(fold) : []));
  if (words.flat().join(' ') !== sentence.join(' ')) return null;
  const starts: number[] = [];
  let at = 0;
  for (const w of words) {
    starts.push(at);
    at += w.length;
  }
  let unitStart = 0;
  return units.map((u) => {
    if (u.kind !== 'word') return [];
    const unitEnd = unitStart + u.tokens.length;
    const mine = words.flatMap((w, i) => (w.length > 0 && starts[i]! >= unitStart && starts[i]! < unitEnd ? [i] : []));
    const end = mine.length > 0 ? starts[mine.at(-1)!]! + words[mine.at(-1)!]!.length : unitStart;
    const lined = mine.length > 0 && starts[mine[0]!] === unitStart && end === unitEnd;
    unitStart = unitEnd;
    return lined ? mine.map((i) => claims[i]!) : null;
  });
}

const STATUS_MESSAGE = {
  unconfirmed: 'is marked unconfirmed in the dictionary',
  loan: 'is a loanword',
  unofficial: 'is not an official word',
  name: 'is not in the dictionary',
} as const;

// Claims are optional so Frommer's own sentences can be validated.
export function checkTokens(units: Unit[], claims?: Claim[]): TokenCheck {
  const errors: Issue[] = [];
  const warnings: Issue[] = [];
  const words = units.filter((u) => u.kind === 'word');
  if (words.length === 0) errors.push({ code: 'no_words', unit: null, message: 'no translatable words' });

  const aligned = claims ? alignClaims(units, claims) : null;
  if (claims && !aligned) {
    errors.push({
      code: 'structure',
      unit: null,
      message: 'the claimed tokens do not spell the sentence, so no claim could be checked',
    });
  }

  const admissible = units.map((u, i): Parse[] => {
    if (u.kind !== 'word') return [];
    const own = aligned?.[i];
    if (u.parses.length === 0) {
      errors.push({ code: 'unknown_word', unit: i, message: `${quote(u)} is not a word the analyzer knows` });
      return [];
    }
    if (u.respelled !== null) {
      const forest = u.respelled;
      // `exact` compares a parse with the token as typed, so it is false for every parse here; a
      // parse that licenses the Forest form itself is the exact parse of that form.
      const replaceable =
        own && u.parses.some((p) => p.licenses.some((l) => l.toLowerCase() === forest) && claimMatches(p, own));
      errors.push({
        code: 'dialect',
        unit: i,
        message: `${quote(u)} is not the Forest spelling`,
        hint: forest,
        ...(replaceable ? { replacement: forest } : {}),
      });
      return [];
    }
    const exact = u.parses.filter((p) => p.exact);
    if (exact.length === 0) {
      // Reykunyu orders corrections by spelling distance, not by what was meant, so every one is
      // shown and only the claim can pick one to apply.
      const hint = [...new Set(u.parses.map((p) => `${p.corrected} (${p.lemma})`))].join('; ');
      const picked = own ? u.parses.filter((p) => claimMatches(p, own)) : [];
      errors.push({
        code: 'corrected_form',
        unit: i,
        message: `${quote(u)} only parses after correction`,
        hint,
        ...(picked.length === 1 ? { replacement: picked[0]!.corrected! } : {}),
      });
      return [];
    }
    if (!aligned) return exact;
    if (!own) {
      errors.push({ code: 'claim_mismatch', unit: i, message: `no claimed token lines up with ${quote(u)}` });
      return [];
    }
    const matching = exact.filter((p) => claimMatches(p, own));
    if (matching.length === 0) {
      errors.push({
        code: 'claim_mismatch',
        unit: i,
        message: `the claimed lemma and affixes match no parse of ${quote(u)}`,
        hint: exact.map(parseLabel).join('; '),
      });
    }
    return matching;
  });

  admissible.forEach((parses, i) => {
    for (const status of new Set(parses.flatMap((p) => (p.status ? [p.status] : [])))) {
      const lemmas = [...new Set(parses.filter((p) => p.status === status).map((p) => p.lemma))].join(', ');
      warnings.push({ code: status, unit: i, message: `${lemmas} ${STATUS_MESSAGE[status]}` });
    }
  });

  const allExact = words.length > 0 && words.every((u) => u.respelled === null && u.parses.some((p) => p.exact));
  return { errors, warnings, admissible, allExact };
}
