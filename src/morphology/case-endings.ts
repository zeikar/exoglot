// The case endings, for the words whose declined forms Reykunyu does not analyze.
import type { Case } from './types.ts';

// As Reykunyu lists them: one form for each case, whatever the noun's ending made of it.
export const CASE_ENDINGS: { case: Case; form: string; en: string; afterVowel: string[]; afterConsonant: string[] }[] = [
  { case: 'agentive', form: 'l', en: '(agentive case: subject of transitive verb)', afterVowel: ['l'], afterConsonant: ['ìl'] },
  { case: 'patientive', form: 't', en: '(patientive case: direct object of transitive verb)', afterVowel: ['t', 'ti'], afterConsonant: ['it', 'ti'] },
  { case: 'dative', form: 'r', en: '(dative case: indirect object)', afterVowel: ['r', 'ru'], afterConsonant: ['ur'] },
  { case: 'genitive', form: 'ä', en: '(genitive case: possessive)', afterVowel: ['yä'], afterConsonant: ['ä'] },
  { case: 'topical', form: 'ri', en: '(topical case)', afterVowel: ['ri'], afterConsonant: ['ìri'] },
];

// The endings a case takes on a folded root. After o and u the genitive is -ä, as after a consonant.
export function endingsOf(c: (typeof CASE_ENDINGS)[number], root: string): string[] {
  const vowel = /[aäeiìou]$/.test(root);
  return vowel && !(c.case === 'genitive' && /[ou]$/.test(root)) ? c.afterVowel : c.afterConsonant;
}
