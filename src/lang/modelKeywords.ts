// English keywords for a text in any language but English: one small model call.
import { z } from 'zod';
import { KEYWORD_TIMEOUT_MS } from '../config.ts';
import type { Keyword, KeywordModel } from './types.ts';

export const KEYWORD_SCHEMA_NAME = 'keywords';
const keywordSchema = z.object({ keywords: z.array(z.string()) });

export const keywordPrefix = (language: string) => `You list English keywords for looking up a ${language} text in a Na'vi dictionary whose entries are glossed in English.

For each content word of the text (nouns, verbs, adjectives, adverbs, numbers and names), give the English word a dictionary would list it under: a verb in its base form without "to", a noun in the singular, an adjective in its plain form. Where a word has more than one common English equivalent, give each, up to three. Write a name as it is spelled in English. Leave out pronouns, particles, endings and helper verbs.`;

// Its failure is the seam's typed LlmError, as for a generation.
export async function modelKeywords(prefix: string, text: string, { generate, model }: KeywordModel): Promise<Keyword[]> {
  const { output } = await generate({
    model,
    prefix,
    content: `Text:\n${text}`,
    schema: keywordSchema,
    schemaName: KEYWORD_SCHEMA_NAME,
    timeoutMs: KEYWORD_TIMEOUT_MS,
  });
  const words = new Set(output.keywords.map((k) => k.trim().toLowerCase()).filter(Boolean));
  return [...words].map((word): Keyword => ({ word, forms: [word] }));
}
