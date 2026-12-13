// Languages with no eval data: their output has been spot-checked, never measured (docs/EVAL.md).
import { keywordPrefix, modelKeywords } from './modelKeywords.ts';
import { DE, ES, FR, JA, PT, ZH, type LanguageNames } from './names.ts';
import type { LanguageAdapter } from './types.ts';

function adapter(names: LanguageNames, note?: string): LanguageAdapter {
  const prefix = `${keywordPrefix(names.name)} If the text has a Na'vi word in it, list that word as it is written.`;
  return {
    ...names,
    ...(note ? { note } : {}),
    // Spanish `mi` ("my") and German `wo` ("where") are also Na'vi headwords.
    naviWordsFrom: 'keywords',
    keywords: (text, llm) => modelKeywords(prefix, text, llm),
  };
}

export const es = adapter(ES);
export const fr = adapter(FR);
export const de = adapter(DE);
export const pt = adapter(PT, 'When writing Portuguese, use Brazilian Portuguese.');
export const ja = adapter(
  JA,
  "Japanese often leaves the subject or object unstated; Na'vi can drop them too, so supply one only where the meaning needs it. " +
    'When writing Japanese, use the polite です・ます style.',
);
export const zh = adapter(ZH, 'When writing Chinese, use Simplified characters.');
