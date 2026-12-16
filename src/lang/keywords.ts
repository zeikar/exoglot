// English keywords for looking up a text in the dictionary, whatever language it is in: one small
// model call. The dictionary is glossed in English, so every text is looked up the same way.
import { z } from 'zod';
import { GAP_TIMEOUT_MS, KEYWORD_TIMEOUT_MS } from '../config.ts';
import { RULE_ENGLISH } from './covered.ts';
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
export const keywords = (text: string, model: KeywordModel): Promise<Keyword[]> =>
  ask(KEYWORD_PREFIX, `Text:\n${text}`, KEYWORD_TIMEOUT_MS, model);

// A wider net for the concepts an answer left out as having no Na'vi word. Asked of every word it
// doubled the entries and translated no better (docs/EVAL.md, "A wider keyword prompt").
export const GAP_PREFIX = `You list English words for looking up parts of a text in a small Na'vi dictionary, about 3,000 entries glossed in English. The text may be in any language. The parts were looked up once and not found, so the dictionary may have their meaning under another English word.

For each part, give up to eight English words or short phrases the dictionary may list for what it means in this text: its dictionary form (a verb in its base form without "to", a noun in the singular), the related noun, verb, adjective or adverb, synonyms, and a plainer word. Give only words with that meaning, not words for something merely like it or used with it. For a thing with a name of its own, such as an invention, do not give a more general word. Leave out names of people. Give one plain list for all the parts, each item only the word or phrase itself.`;

// The concepts come first as they stand, since the model tends to list only other words for them.
export const gapKeywords = (text: string, concepts: string[], model: KeywordModel): Promise<Keyword[]> =>
  ask(GAP_PREFIX, `Text:\n${text}\n\nParts:\n${concepts.map((c) => `- ${c}`).join('\n')}`, GAP_TIMEOUT_MS, model, concepts);

async function ask(prefix: string, content: string, timeoutMs: number, { generate, model }: KeywordModel, given: string[] = []): Promise<Keyword[]> {
  const { output } = await generate({ model, prefix, content, schema: keywordSchema, schemaName: KEYWORD_SCHEMA_NAME, timeoutMs });
  const words = new Set([...given, ...output.keywords].map((k) => k.trim().toLowerCase()).filter((k) => k !== '' && !COVERED.has(k)));
  return [...words].map((word): Keyword => ({ word, forms: englishForms(word).filter((f) => !COVERED.has(f)) }));
}
