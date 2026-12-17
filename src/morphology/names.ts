// Names of people, places, brands, companies and shops the dictionary does not have, written by their sound (Jake is Tsyeyk).
// The analyzer knows none of them, so the ones a request settled on are read here: the name as it
// was spelled for this request, bare or with a case ending, and lenited after an adposition that
// lenites, but nothing else.
import { normalize } from '../core/normalize.ts';
import { fold, PUNCTUATION_ONLY } from './reykunyu.ts';
import type { Case, Morphology, Parse, Unit } from './types.ts';

// `name` is what the text calls it, and `navi` its Na'vi spelling, which can be several words.
export interface SoundName {
  name: string;
  navi: string;
}

// As Reykunyu lists them: one form for each case, whatever the noun's ending made of it.
const CASES: { case: Case; form: string; en: string; afterVowel: string[]; afterConsonant: string[] }[] = [
  { case: 'agentive', form: 'l', en: '(agentive case: subject of transitive verb)', afterVowel: ['l'], afterConsonant: ['ìl'] },
  { case: 'patientive', form: 't', en: '(patientive case: direct object of transitive verb)', afterVowel: ['t', 'ti'], afterConsonant: ['it', 'ti'] },
  { case: 'dative', form: 'r', en: '(dative case: indirect object)', afterVowel: ['r', 'ru'], afterConsonant: ['ur'] },
  { case: 'genitive', form: 'ä', en: '(genitive case: possessive)', afterVowel: ['yä'], afterConsonant: ['ä'] },
  { case: 'topical', form: 'ri', en: '(topical case)', afterVowel: ['ri'], afterConsonant: ['ìri'] },
];

// The name with each case ending, as the model is shown it: it tends to take a vowel's ending for
// a consonant's (Teyvitìit for Teyvitìt).
export function caseForms(navi: string): string {
  const root = fold(navi.split(/\s+/).at(-1)!);
  return CASES.map((c) => `${c.case} ${navi}${endingsOf(c, root)[0]}`).join(', ');
}

// The endings a case takes on a folded root. After o and u the genitive is -ä, as after a consonant.
function endingsOf(c: (typeof CASES)[number], root: string): string[] {
  const vowel = /[aäeiìou]$/.test(root);
  return vowel && !(c.case === 'genitive' && /[ou]$/.test(root)) ? c.afterVowel : c.afterConsonant;
}

const LENITED: [RegExp, string][] = [[/^px/, 'p'], [/^tx/, 't'], [/^kx/, 'k'], [/^ts/, 's'], [/^p/, 'f'], [/^t/, 's'], [/^k/, 'h'], [/^'(?!ll|rr)/, '']];
function lenite(word: string): string {
  const change = LENITED.find(([sound]) => sound.test(word));
  return change ? word.replace(...change) : word;
}

// The name standing in these words, the last of which has its ending.
function parseOf({ name, navi }: SoundName, words: string[], lenites: boolean): Parse | null {
  const roots = navi.split(/\s+/).map(fold);
  if (lenites && words[0] !== roots[0] && !words[0]!.startsWith(roots[0]!)) roots[0] = lenite(roots[0]!);
  const word = words.at(-1)!;
  const root = roots.at(-1)!;
  if (words.length !== roots.length || words.slice(0, -1).some((w, i) => w !== roots[i])) return null;
  const parse = (kase: Case, morphemes: Parse['morphemes']): Parse => ({
    lemma: navi,
    pos: 'n:pr',
    status: 'name',
    case: kase,
    number: 'singular',
    attributive: null,
    morphemes,
    steps: [],
    unmapped: false,
    gloss: name,
    pronunciation: null,
    licenses: [words.join(' ')],
    exact: true,
    corrected: null,
  });
  if (word === root) return parse('subjective', []);
  for (const c of CASES) {
    if (endingsOf(c, root).some((e) => word === root + e)) return parse(c.case, [{ kind: 'suffix', form: c.form, slot: 5, en: c.en, parts: [] }]);
  }
  return null;
}

// `meant` goes through the sentence's words and says which are meant as names: one can be spelled
// like a word of the dictionary (`Lu`, and `lu` "be"), which stays that word where it is not. A name of several words
// is one unit, as a phrase of the dictionary is.
export function withNames(morphology: Morphology, names: SoundName[], meant: { surface: string; name: boolean }[]): Morphology {
  if (names.length === 0) return morphology;
  const said = meant.flatMap(({ surface, name }) => normalize(surface).split(' ').filter((w) => w !== '' && !PUNCTUATION_ONLY.test(w)).map(() => name));
  const lengths = [...new Set(names.map((n) => n.navi.split(/\s+/).length))].sort((a, b) => b - a);
  // `word` is where `at` stands among the words, since a unit can have several, or none.
  const nameAt = (units: Unit[], at: number, word: number): Unit | null => {
    const lenites = units[at - 1]?.parses.some((p) => p.pos === 'adp:len') ?? false;
    for (const length of lengths) {
      const run = units.slice(at, at + length);
      const words = run.map((u) => fold(u.tokens[0]!));
      if (run.length < length || run.some((u) => u.kind !== 'word' || u.tokens.length !== 1) || !run.every((_, i) => said[word + i])) continue;
      const parses = names.flatMap((n) => parseOf(n, words, lenites) ?? []);
      if (parses.length > 0) return { tokens: run.map((u) => u.tokens[0]!), kind: 'word', respelled: null, parses };
    }
    return null;
  };
  return {
    async analyze(sentence) {
      const analysis = await morphology.analyze(sentence);
      if (!analysis.ok) return analysis;
      const units: Unit[] = [];
      for (let at = 0, word = 0; at < analysis.units.length; ) {
        const unit = nameAt(analysis.units, at, word) ?? analysis.units[at]!;
        units.push(unit);
        if (unit.kind === 'word') word += unit.tokens.length;
        at += unit === analysis.units[at] ? 1 : unit.tokens.length;
      }
      return { ok: true, units };
    },
  };
}
