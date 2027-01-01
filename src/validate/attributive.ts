// Rule g, over the admissible parses only: an adjective beside a noun says what kind the noun is,
// and takes a on the side facing it (lora utral, utral alor). Without a it can only be what lu
// says something is (utral lu lor, utral lor lu), so it is flagged only in a clause where it can't
// be that: one without lu, or one where lu already has a noun or pronoun on each side (Na'vi lu
// zäfi lì'fya). Subjects joined by -sì count as one. An adjective made with le- (or kel-) may
// stand bare on either side of its noun (lì'fya leNa'vi; Frommer's lesnonrra tute), and kea is ke
// with its a already on. One that starts or ends in a (apxa) is let be too: the analyzer reads its
// a-forms (aapxa) only as misspellings, so there is nothing to check it against. An
// a written apart between an adjective and a noun (hì'i a sälatem) is read as the relative-clause
// a, and is flagged as the adjective's own, whatever the adjective, unless lu comes before it (lu
// lor a tute, the person who is beautiful), or one that may stand bare follows its noun (lì'fya
// leNa'vi a tutel plltxe, the Na'vi language, which people speak).
import { bareWord } from '../core/normalize.ts';
import type { Parse, Unit } from '../morphology/types.ts';
import type { Issue } from './types.ts';

// Punctuation stays on the token it follows (`lì'fya,`, `lor."`); a final ' is a Na'vi letter.
const CLAUSE_END = /[.,!?;:…—–"“”«»()[\]]+$/;
// A quotation or a bracket opens on the token it comes before (`"Txantsan!"`).
const CLAUSE_START = /^["“”„«([]/;
// Besides conjunctions (fwa and its kin are typed ctr), a quotation (san ... sìk) and a relative
// clause (a) are clauses of their own.
const MARKERS = new Set(['san', 'sìk', 'a']);
const startsClause = (p: Parse) =>
  p.pos === 'conj' || p.pos === 'ctr' || (p.pos === 'part' && MARKERS.has(p.lemma.toLowerCase()));
const exempt = (lemma: string) =>
  lemma === 'kea' || lemma.startsWith('le') || lemma.startsWith('kel') || lemma.startsWith('a') || lemma.endsWith('a');

const all = (parses: Parse[], test: (p: Parse) => boolean) => parses.length > 0 && parses.every(test);
// An adverb made with nì- (nìfe') is an adjective with an adj_to_adv step, and takes no a.
const plainAdjective = (parses: Parse[]) =>
  all(parses, (p) => p.pos === 'adj' && p.attributive === null && p.steps.every((s) => s.type === 'adj') && p.lemma.toLowerCase() !== 'kea');
const bareAdjective = (parses: Parse[]) => plainAdjective(parses) && parses.every((p) => !exempt(p.lemma.toLowerCase()));
// Both ways to write it, for the model to pick from; none for an adjective that starts or ends in a.
const forms = (adjective: string, noun: string) =>
  /^a|a$/i.test(adjective) ? '' : ` (${adjective}a ${noun}, or ${noun} a${adjective.charAt(0).toLowerCase()}${adjective.slice(1)})`;
const isNoun = (parses: Parse[]) => all(parses, (p) => p.pos === 'n' || p.pos === 'n:pr');
const isRelativeA = (parses: Parse[]) => parses.some((p) => p.pos === 'part' && p.lemma.toLowerCase() === 'a');
const isSubject = (parses: Parse[]) => all(parses, (p) => ['n', 'n:pr', 'pn'].includes(p.pos) && p.case === 'subjective');
// The analyzer lists no morpheme for -sì (and), so it is read off the word.
const joined = (u: Unit, parses: Parse[]) => {
  const word = u.tokens.at(-1)!.toLowerCase().replace(CLAUSE_END, '');
  return word.endsWith('sì') && parses.every((p) => !p.lemma.toLowerCase().endsWith('sì'));
};

export function checkAttributive(units: Unit[], admissible: Parse[][], errors: Issue[]): Issue[] {
  // Claims that don't spell the sentence were never checked, so their parses are no evidence.
  if (errors.some((e) => e.code === 'structure')) return [];

  // Runs of adjacent word units, split at punctuation and where a clause starts.
  const clauses: number[][] = [[]];
  for (const [i, u] of units.entries()) {
    if (u.kind !== 'word' || admissible[i]!.some(startsClause)) {
      clauses.push([]);
      continue;
    }
    if (CLAUSE_START.test(u.tokens[0]!)) clauses.push([]);
    clauses.at(-1)!.push(i);
    if (CLAUSE_END.test(u.tokens.at(-1)!)) clauses.push([]);
  }

  const text = (i: number) => bareWord(units[i]!.tokens.join(' ').replace(CLAUSE_END, ''));
  const issues: Issue[] = [];
  const detached = new Set<number>();
  for (const [i, u] of units.entries()) {
    const [a, noun] = [units[i + 1], units[i + 2]];
    if (u.kind !== 'word' || a?.kind !== 'word' || noun?.kind !== 'word') continue;
    if (CLAUSE_END.test(u.tokens.at(-1)!) || CLAUSE_END.test(a.tokens.at(-1)!)) continue;
    if (CLAUSE_START.test(a.tokens[0]!) || CLAUSE_START.test(noun.tokens[0]!)) continue;
    // Even an adjective that may stand bare (leNa'vi) takes no a standing apart.
    if (!plainAdjective(admissible[i]!) || !isRelativeA(admissible[i + 1]!) || !isNoun(admissible[i + 2]!)) continue;
    const before = i > 0 && units[i - 1]!.kind === 'word' ? admissible[i - 1]! : [];
    if (before.some((p) => p.pos === 'v:cp')) continue;
    if (!bareAdjective(admissible[i]!) && isNoun(before)) continue;
    detached.add(i);
    issues.push({
      code: 'attributive',
      unit: i,
      message: `the a between the adjective "${text(i)}" and the noun "${text(i + 2)}" stands apart, where it reads as the a of a relative clause; an adjective's a is written on it, on the side facing the noun${forms(text(i), text(i + 2))}`,
    });
  }
  for (const clause of clauses) {
    const copula = clause.some((i) => admissible[i]!.some((p) => p.pos === 'v:cp'));
    if (copula && clause.filter((i) => isSubject(admissible[i]!) && !joined(units[i]!, admissible[i]!)).length < 2) continue;
    clause.forEach((i, k) => {
      if (detached.has(i) || !bareAdjective(admissible[i]!)) return;
      const noun = [clause[k - 1], clause[k + 1]].find((j) => j !== undefined && isNoun(admissible[j]!));
      if (noun === undefined) return;
      issues.push({
        code: 'attributive',
        unit: i,
        message: `the adjective "${text(i)}" stands beside the noun "${text(noun)}" without a; an adjective on a noun takes a on the side facing it${forms(text(i), text(noun))}, and only one that lu says something is goes without (utral lu lor)`,
      });
    });
  }
  return issues;
}
