// English keywords for looking up a text in the dictionary, whatever language it is in: one small
// model call. The dictionary is glossed in English, so every text is looked up the same way.
import { z } from 'zod';
import { GAP_TIMEOUT_MS, KEYWORD_TIMEOUT_MS } from '../config.ts';
import { RULE_ENGLISH } from './covered.ts';
import type { LexiconEntry } from '../lexicon/format.ts';
import { normalize } from '../core/normalize.ts';
import { properNouns } from '../lexicon/retrieve.ts';
import type { SoundName } from '../morphology/names.ts';
import { isPronounceable } from '../phonetics/ipa.ts';
import { englishForms } from './en.ts';
import type { Keyword, KeywordModel } from './types.ts';

export const KEYWORD_SCHEMA_NAME = 'keywords';
const keywordSchema = z.object({ keywords: z.array(z.string()) });

export const KEYWORD_PREFIX = `You list English keywords for looking up a text in a Na'vi dictionary whose entries are glossed in English. The text may be in any language, English included.

For each content word of the text (nouns, verbs, adjectives, adverbs, numbers and names), give the English word a dictionary would list it under: a verb in its base form without "to", a noun in the singular, an adjective in its plain form. For a noun that names someone or something by what it does (translator, dancer), give the verb as well (translate, dance). Where a word has more than one common English equivalent, give each, up to three. Write a name as it is spelled in English. If the text has a Na'vi word in it, list that word as it is written. Leave out pronouns, particles, endings and helper verbs.`;

// The rules block carries these, so they are not looked up.
const COVERED = new Set(RULE_ENGLISH);

// Its failure is the seam's typed LlmError, as for a generation. Each keyword also offers its
// lighter English forms, in case a plural or an -ing form comes back.
export async function keywords(text: string, { generate, model }: KeywordModel): Promise<Keyword[]> {
  const { output } = await generate({
    model,
    prefix: KEYWORD_PREFIX,
    content: `Text:\n${text}`,
    schema: keywordSchema,
    schemaName: KEYWORD_SCHEMA_NAME,
    timeoutMs: KEYWORD_TIMEOUT_MS,
  });
  return listed(output.keywords);
}

const nameSchema = keywordSchema.extend({ names: z.array(z.object({ part: z.string(), english: z.string(), navi: z.string() })) });

// A wider net for what an answer left out as having no Na'vi word. Asked of every word it doubled
// the entries and translated no better (docs/EVAL.md, "A wider keyword prompt"). A name has no
// entry to find, so it gets its Na'vi spelling instead.
export const GAP_PREFIX = `You list English words for looking up parts of a text in a small Na'vi dictionary, about 3,000 entries glossed in English. The text may be in any language. The parts were looked up once and not found, so the dictionary may have their meaning under another English word.

For each part, give up to eight English words or short phrases the dictionary may list for what it means in this text: its dictionary form (a verb in its base form without "to", a noun in the singular), the related noun, verb, adjective or adverb, synonyms, and a plainer word. Give only words with that meaning, not words for something merely like it or used with it. For a thing with a name of its own, such as an invention, do not give a more general word. Give one plain list for all the parts, each item only the word or phrase itself.

A part that is the name of a person, a place, a brand, a company or a shop gets no such words. List it under \`names\` instead: \`part\` as it is given, \`english\`, its usual English spelling, and \`navi\`, the name as Na'vi writes it, by its sound. Jake is Tsyeyk, Grace is Kìreysì, Paris is Pari, California is Kälìfornia, Starbucks is Sätapakx. A word that is a brand's name only in another sense (an apple one eats) is not a name. Languages and everything else with a name are not listed there.
- The vowels are a (father), ä (cat), e (get), i (see), ì (sit), o, u (moon), aw ay ew ey, and the consonants p t k px tx kx ts ' f s h v z m n ng l r w y. Go by how the name is said in its own language, and use the nearest sound for any other consonant: p for b, t for d, k for a hard g, tsy for j and ch, sy for sh.
- A syllable is a vowel with at most one consonant before and after it; f, s or ts may stand before another consonant at its start. It can end only in p t k px tx kx m n ng l r or '. Where the name has more consonants together, or ends in another, put ì between or after them, or drop one that is hardly heard.`;

export interface GapLookup {
  keywords: Keyword[];
  // Those with no entry of their own, spelled in a way Na'vi can say; any other is left out.
  names: SoundName[];
  // The entries of those that have one.
  entries: LexiconEntry[];
}

// How a concept is compared, since the model does not always copy its capitals.
export const sameConcept = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

const wordsOf = (s: string) => s.trim().toLowerCase().split(/\s+/);

// Where a concept has the name among its words (at McDonald's), as the model may list a gap with
// the words around a name and then give the name alone; -1 if it has not.
function nameAt(concept: string, name: string): number {
  const [c, n] = [wordsOf(concept), wordsOf(name)];
  return c.findIndex((_, i) => n.every((w, k) => c[i + k] === w));
}

export const hasName = (concept: string, name: string) => nameAt(concept, name) >= 0;

// Words that say only where the name stands, so that a gap of them and a name is that name. Not
// articles: an apple is the fruit, even where Apple is the company.
const AROUND = new Set(['at', 'in', 'on', 'to', 'from', 'of', 'for', 'with', 'by', 'into']);

// Whether a concept is the name and nothing more: Apple stock is not Apple.
export function isOnlyName(concept: string, name: string): boolean {
  const at = nameAt(concept, name);
  const rest = wordsOf(concept).filter((_, i) => i < at || i >= at + wordsOf(name).length);
  return at >= 0 && rest.every((w) => AROUND.has(w));
}

// `é` and `ù` are a dictionary's marks, not Forest letters, and the model writes `ə` for a sound
// Na'vi has no letter for (Cheolsu, Tsyəlsu), and at times a `b` or `d` of the English. A hyphen is left over from the English (Heung-min).
const LETTERS: Record<string, string> = { é: 'e', ù: 'u', ə: 'e', É: 'E', Ù: 'U', Ə: 'E', b: 'p', B: 'P', d: 't', D: 'T', '-': '' };

// The model's spelling of a name, with the ì it was asked to put after consonants Na'vi does not
// say together, or at the end (Parìs, Parìsì), where it left one out.
function spell(navi: string): string {
  const mend = (word: string) => {
    if (isPronounceable(word)) return word;
    const mended = [...word].map((_, i) => `${word.slice(0, i + 1)}ì${word.slice(i + 1)}`);
    return mended.find(isPronounceable) ?? word;
  };
  return normalize(navi).replace(/[éùəÉÙƏbBdD-]/g, (l) => LETTERS[l]!).split(' ').map(mend).join(' ');
}

export async function lookUpGaps(text: string, parts: string[], { generate, model }: KeywordModel): Promise<GapLookup> {
  const content = `Text:\n${text}\n\nParts:\n${parts.map((p) => `- ${p}`).join('\n')}`;
  const { output } = await generate({ model, prefix: GAP_PREFIX, content, schema: nameSchema, schemaName: KEYWORD_SCHEMA_NAME, timeoutMs: GAP_TIMEOUT_MS });
  const names: SoundName[] = [];
  const entries: LexiconEntry[] = [];
  for (const { part, english, navi } of output.names) {
    const found = parts.find((p) => sameConcept(p, part)) ?? parts.find((p) => hasName(p, part));
    const spelled = spell(navi);
    if (found === undefined) continue;
    // The name alone, which its gap may have more words around.
    const name = sameConcept(found, part) ? found : part.trim();
    const own = properNouns([name, english], spelled);
    if (own.length > 0) entries.push(...own);
    else if (spelled !== '' && spelled.split(' ').every(isPronounceable)) names.push({ name, navi: spelled });
  }
  // The parts come first as they stand, since the model tends to list only other words for them.
  return { keywords: listed([...parts, ...output.names.map((n) => n.english), ...output.keywords]), names, entries };
}

function listed(keywords: string[]): Keyword[] {
  const words = new Set(keywords.map((k) => k.trim().toLowerCase()).filter((k) => k !== '' && !COVERED.has(k)));
  return [...words].map((word): Keyword => ({ word, forms: englishForms(word).filter((f) => !COVERED.has(f)) }));
}
