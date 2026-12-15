// English keywords for looking up a text in the dictionary, whatever language it is in: one small
// model call. The dictionary is glossed in English, so every text is looked up the same way.
import { z } from 'zod';
import { KEYWORD_TIMEOUT_MS } from '../config.ts';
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
export async function keywords(text: string, { generate, model }: KeywordModel): Promise<Keyword[]> {
  const { output } = await generate({
    model,
    prefix: KEYWORD_PREFIX,
    content: `Text:\n${text}`,
    schema: keywordSchema,
    schemaName: KEYWORD_SCHEMA_NAME,
    timeoutMs: KEYWORD_TIMEOUT_MS,
  });
  const words = new Set(output.keywords.map((k) => k.trim().toLowerCase()).filter((k) => k !== '' && !COVERED.has(k)));
  return [...words].map((word): Keyword => ({ word, forms: englishForms(word).filter((f) => !COVERED.has(f)) }));
}
