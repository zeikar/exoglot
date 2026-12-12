// Retrieval recall: how many of the lemmas in Frommer's own Na'vi for a row were among the
// entries retrieved for his English. A word the rules block names needs no entry and is counted
// apart; a word with no exact parse has no lemma to look for and is left out.
import { RULE_NAVI } from '../lang/covered.ts';
import { foldNavi } from '../lexicon/format.ts';
import type { Validation } from '../validate/types.ts';

export interface Coverage {
  // Word units whose lemma the rules block names.
  rules: number;
  // The other word units with an exact parse.
  content: number;
  retrieved: number;
  // Content words none of whose readings' lemmas was retrieved, as `lemma` or `lemma|lemma`.
  missing: string[];
}

const RULES = new Set(RULE_NAVI.map(foldNavi));

export function coverage({ units, admissible }: Pick<Validation, 'units' | 'admissible'>, entries: { word: string }[]): Coverage {
  const got = new Set(entries.map((e) => foldNavi(e.word)));
  const result: Coverage = { rules: 0, content: 0, retrieved: 0, missing: [] };
  units.forEach((u, i) => {
    const lemmas = [...new Set(admissible[i]!.map((p) => foldNavi(p.lemma)))];
    if (u.kind !== 'word' || lemmas.length === 0) return;
    if (lemmas.some((l) => RULES.has(l))) result.rules++;
    else if (lemmas.some((l) => got.has(l))) {
      result.content++;
      result.retrieved++;
    } else {
      result.content++;
      result.missing.push(lemmas.join('|'));
    }
  });
  return result;
}
