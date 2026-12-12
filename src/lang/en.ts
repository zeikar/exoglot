// English keywords are local: no model call.
import { RULE_ENGLISH } from './covered.ts';
import type { Keyword, LanguageAdapter } from './types.ts';

// The rules block carries these, so they are not looked up.
const COVERED = new Set(RULE_ENGLISH);

const CONTRACTED: Record<string, string> = { ca: 'can', wo: 'will', sha: 'shall' };

// Common irregular forms; the suffix rules below handle the regular ones.
const IRREGULAR: Record<string, string> = {
  ate: 'eat', eaten: 'eat', began: 'begin', begun: 'begin', bought: 'buy', brought: 'bring', broke: 'break',
  broken: 'break', built: 'build', came: 'come', caught: 'catch', chose: 'choose', drank: 'drink', drove: 'drive',
  fell: 'fall', fallen: 'fall', felt: 'feel', flew: 'fly', flown: 'fly', fought: 'fight', found: 'find',
  forgot: 'forget', forgotten: 'forget', gave: 'give', given: 'give', got: 'get', gotten: 'get', went: 'go',
  gone: 'go', grew: 'grow', grown: 'grow', heard: 'hear', held: 'hold', hid: 'hide', kept: 'keep', knew: 'know',
  known: 'know', led: 'lead', left: 'leave', lent: 'lend', lost: 'lose', made: 'make', meant: 'mean', met: 'meet',
  paid: 'pay', ran: 'run', rode: 'ride', rose: 'rise', risen: 'rise', said: 'say', sang: 'sing', sung: 'sing',
  sat: 'sit', saw: 'see', seen: 'see', sent: 'send', shot: 'shoot', slept: 'sleep', sold: 'sell', spent: 'spend',
  spoke: 'speak', spoken: 'speak', stood: 'stand', struck: 'strike', swam: 'swim', taught: 'teach', took: 'take',
  taken: 'take', thought: 'think', threw: 'throw', thrown: 'throw', told: 'tell', understood: 'understand',
  woke: 'wake', won: 'win', wore: 'wear', wrote: 'write', written: 'write',
  children: 'child', feet: 'foot', men: 'man', women: 'woman', people: 'person', teeth: 'tooth',
  better: 'good', best: 'good', worse: 'bad', worst: 'bad',
};

const hasVowel = (s: string) => /[aeiouy]/.test(s);

// The word, then lighter forms with a plural, -ing or -ed ending taken off. A form that is no
// English word just matches nothing.
export function englishForms(word: string): string[] {
  const forms = [word];
  const irregular = Object.hasOwn(IRREGULAR, word) ? IRREGULAR[word] : undefined;
  if (irregular) forms.push(irregular);
  const stem = (base: string, restore: string[]) => {
    if (base.length < 2 || !hasVowel(base)) return;
    forms.push(base);
    if (base.length > 2 && base.at(-1) === base.at(-2)) forms.push(base.slice(0, -1));
    for (const r of restore) forms.push(base + r);
  };
  if (word.length > 3) {
    if (word.endsWith('ies')) forms.push(`${word.slice(0, -3)}y`, word.slice(0, -1));
    else if (word.endsWith('es')) forms.push(word.slice(0, -2), word.slice(0, -1));
    else if (word.endsWith('s') && !word.endsWith('ss')) forms.push(word.slice(0, -1));
    if (word.endsWith('ing')) stem(word.slice(0, -3), ['e']);
    if (word.endsWith('ied')) forms.push(`${word.slice(0, -3)}y`, word.slice(0, -1));
    else if (word.endsWith('ed')) stem(word.slice(0, -2), ['e']);
  }
  return [...new Set(forms)];
}

// Lowercased, the typographic apostrophe read as ', and split at anything that is not a letter,
// a digit or an apostrophe; a contraction or possessive ending comes off.
export function englishWords(text: string): string[] {
  return text
    .normalize('NFC')
    .toLowerCase()
    .replace(/’/g, "'")
    .split(/[^\p{L}\p{N}']+/u)
    .map((w) => w.replace(/^'+|'+$/g, ''))
    .map((w) => {
      const base = w.replace(/(n't|'s|'re|'m|'ll|'ve|'d)$/, '');
      return w.endsWith("n't") && Object.hasOwn(CONTRACTED, base) ? CONTRACTED[base]! : base;
    })
    .filter(Boolean);
}

export function englishKeywords(text: string): Keyword[] {
  const keywords: Keyword[] = [];
  for (const word of new Set(englishWords(text))) {
    if (COVERED.has(word)) continue;
    keywords.push({ word, forms: englishForms(word).filter((f) => !COVERED.has(f)) });
  }
  return keywords;
}

export const en: LanguageAdapter = {
  code: 'en',
  name: 'English',
  endonym: 'English',
  keywords: async (text) => englishKeywords(text),
};
