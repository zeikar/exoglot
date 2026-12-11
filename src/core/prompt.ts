// The ungrounded prompt: no lexicon, no examples. One static prefix serves both directions and
// every language, so it is one cache; everything that varies goes in the per-request content.
import type { LanguageAdapter } from '../lang';

export const PREFIX = `You translate between Na'vi, the language of the Na'vi in Avatar, and human languages.

Na'vi:
- Write and read the Forest dialect in the standard spelling: ' for the tìftang, and ä, ì, ng, ts, kx, px, tx, ll and rr as written. Never use Reef spellings such as b, d or g.
- Use only Na'vi words you know exist. Never coin, borrow or guess a word. When you find no Na'vi word for a concept, list it under \`untranslatable\` with a short reason and translate the rest without it.

Output:
- \`sentence\`: the translation alone.
- \`tokens\`: when the translation is Na'vi, one entry per word of \`sentence\` in order: \`surface\` as written there, \`lemma\` its dictionary form, \`pos\` its part of speech, and \`intended_affixes\` every affix you added to the lemma (prefixes as \`ay-\`, infixes as \`‹ei›\`, suffixes as \`-l\`). When the translation is not Na'vi, an empty list.
- \`untranslatable\`: when the translation is Na'vi, the concepts you left out. When it is not Na'vi, or nothing was left out, an empty list.

Na'vi input:
- It comes with a dictionary analysis of each word. Read the words through it.
- It may contain numbered placeholders, each standing for a word the dictionary does not know; the request lists them. Keep each placeholder in your translation exactly once, where that word belongs, and add nothing for it: do not translate it, guess its meaning or write any other word in its place.`;

const note = (language: LanguageAdapter) => (language.note ? `\n${language.note}` : '');

export function toNaviContent(text: string, language: LanguageAdapter): string {
  return `Translate from ${language.name} into Na'vi.${note(language)}

Input:
${text}`;
}

// `analysis` has one line per word, and `placeholders` the forms standing for words the dictionary
// does not know, so the model never sees those words.
export function fromNaviContent(text: string, analysis: string[], placeholders: string[], language: LanguageAdapter): string {
  const listed = placeholders.length > 0 ? `\n\nPlaceholders: ${placeholders.join(', ')}` : '';
  return `Translate from Na'vi into ${language.name}.${note(language)}

Input:
${text}${listed}

Analysis:
${analysis.join('\n')}`;
}
