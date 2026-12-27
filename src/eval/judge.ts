// Meaning verdicts for the eval. The Na'vi judge never reads Na'vi: it is shown the analyzer's
// parse of the candidate, unit by unit, so `oel ngati` and `oeti ngal` reach it as different
// inputs. A candidate with a word the analyzer can't parse exactly is `unresolved` without asking.
import { z } from 'zod';
import type { Case, Morpheme, Parse } from '../morphology/types.ts';
import type { Validation } from '../validate/types.ts';
import type { Seam } from './budget.ts';

// The production model judges too (the plan's call): it keeps the eval in the free pool, and a
// model judging its own family's output is a limit stated in docs/EVAL.md.
export const JUDGE_MODEL = 'gpt-5.6-terra';

export type NaviVerdict = 'same' | 'partial' | 'different' | 'unresolved';
export type KoreanVerdict = 'same' | 'partial' | 'different';

export interface Judgement<V> {
  verdict: V;
  reason: string;
  // Null when the verdict was reached without asking the judge.
  model: { requested: string; reported: string } | null;
}

const naviSchema = z.object({ verdict: z.enum(['same', 'partial', 'different', 'unresolved']), reason: z.string() });
const koreanSchema = z.object({ verdict: z.enum(['same', 'partial', 'different']), reason: z.string() });

export const NAVI_PREFIX = `You judge whether a Na'vi sentence means what an English reference sentence means.

You are not given the Na'vi text. You are given a dictionary analysis of each of its words, in sentence order, and you judge from that analysis alone. For each word: its dictionary form (lemma), part of speech and English gloss; for a noun or pronoun, the role its case gives it and its number; for an adjective, which side of its noun it stands on; and every affix with its meaning. Na'vi word order is free: the roles come from the case endings, not from the order.

Na'vi doubles its negation: a negative word such as kea "no", kawtu "no one", ke'u "nothing" or kawkrr "never" goes with ke "not" before the verb, and the two are one negation, never a positive. "No one" with "not know" means that no one knows. A sentence with only one of the two is negative as well; one with neither has lost the negation of a negative reference, and is different.

A word may have more than one reading. All of them are listed.

Verdicts:
- same: the analysis says what the reference says: the same event, the same participants in the same roles, the same negation, and every content element of the reference. Na'vi often leaves tense unmarked; an unmarked verb fits any tense.
- partial: the main event and its participants match, but an element of the reference is missing, added or changed.
- different: the main meaning differs: another event or thing, roles reversed, or a negation lost or added.
- unresolved: a word has more than one reading that fits the sentence's grammar (its role, the case endings and the verbs around it), and the reference meaning holds under one of them but fails under another. A reading that the rest of the sentence rules out does not count: only readings that could stand in that place are candidates, so do not answer unresolved because a word has some other meaning elsewhere.

\`reason\`: one short sentence saying what decided the verdict.`;

export const KOREAN_PREFIX = `You compare a Korean translation with an English reference translation of the same Na'vi sentence, and judge whether the Korean means what the English means.

Verdicts:
- same: the same event, the same participants in the same roles, the same negation, and every content element of the English. Differences of wording, politeness or word order that keep the meaning are fine.
- partial: the main event and its participants match, but an element of the English is missing, added or changed.
- different: the main meaning differs: another event or thing, roles reversed, or a negation lost or added.

\`reason\`: one short sentence saying what decided the verdict.`;

const ROLES: Record<Case, string> = {
  subjective: 'unmarked (subjective)',
  agentive: 'agentive, the doer of a transitive verb',
  patientive: 'patientive, the thing acted on',
  dative: 'dative, the one something is given or done to or for',
  genitive: 'genitive, the possessor',
  topical: 'topical, the topic ("as for")',
  adposition: 'governed by an adposition (see affixes)',
};

const affixLabel = (m: Morpheme) => (m.kind === 'prefix' ? `${m.form}-` : m.kind === 'suffix' ? `-${m.form}` : `‹${m.form}›`);
const affix = (m: Morpheme) => (m.en ? `${affixLabel(m)} ${m.en}` : affixLabel(m));

function reading(p: Parse): string {
  const parts = [`${p.lemma} (${p.pos}) "${p.gloss}"`];
  if (p.case) parts.push(`role: ${ROLES[p.case]}`);
  if (p.number) parts.push(`number: ${p.number}`);
  if (p.attributive) parts.push(`attributive adjective, ${p.attributive === 'prenoun' ? 'before' : 'after'} its noun`);
  if (p.morphemes.length > 0) parts.push(`affixes: ${p.morphemes.map(affix).join(', ')}`);
  if (p.unmapped) parts.push('some of its morphology could not be mapped, so the affixes may be incomplete');
  return parts.join('; ');
}

// Word units only: punctuation is not a word and is not shown.
export function naviContent(reference: string, { units, admissible }: Pick<Validation, 'units' | 'admissible'>): string {
  const lines: string[] = [];
  let n = 0;
  units.forEach((u, i) => {
    if (u.kind !== 'word') return;
    n++;
    const parses = admissible[i]!;
    if (parses.length === 1) {
      lines.push(`${n}. ${reading(parses[0]!)}`);
      return;
    }
    lines.push(`${n}. ${parses.length} readings:`);
    parses.forEach((p, k) => lines.push(`   ${String.fromCharCode(97 + k)}) ${reading(p)}`));
  });
  return `Reference (English):
${reference}

Analysis of the Na'vi sentence, word by word:
${lines.join('\n')}`;
}

// `candidate` comes from a validation run without claims, so a word unit's admissible parses are
// all its exact Forest parses, and an empty list is a word with none.
export async function judgeNavi(
  reference: string,
  candidate: Pick<Validation, 'units' | 'admissible'>,
  generate: Seam,
  model = JUDGE_MODEL,
): Promise<Judgement<NaviVerdict>> {
  const words = candidate.units.flatMap((u, i) => (u.kind === 'word' ? [{ u, i }] : []));
  if (words.length === 0) return { verdict: 'unresolved', reason: 'the candidate has no words', model: null };
  const unparsed = words.find(({ i }) => candidate.admissible[i]!.length === 0);
  if (unparsed) {
    return { verdict: 'unresolved', reason: `"${unparsed.u.tokens.join(' ')}" has no exact parse`, model: null };
  }
  const answer = await generate({
    model,
    prefix: NAVI_PREFIX,
    content: naviContent(reference, candidate),
    schema: naviSchema,
    schemaName: 'navi_verdict',
  });
  return { ...answer.output, model: { requested: model, reported: answer.model } };
}

export async function judgeKorean(
  reference: string,
  candidate: string,
  generate: Seam,
  model = JUDGE_MODEL,
): Promise<Judgement<KoreanVerdict>> {
  const answer = await generate({
    model,
    prefix: KOREAN_PREFIX,
    content: `English reference:\n${reference}\n\nKorean translation:\n${candidate}`,
    schema: koreanSchema,
    schemaName: 'korean_verdict',
  });
  return { ...answer.output, model: { requested: model, reported: answer.model } };
}
