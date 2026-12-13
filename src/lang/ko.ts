import { keywordPrefix, modelKeywords } from './modelKeywords.ts';
import { KO } from './names.ts';
import type { LanguageAdapter } from './types.ts';

const PREFIX = keywordPrefix(KO.name);

export const ko: LanguageAdapter = {
  ...KO,
  note:
    'Korean often leaves the subject or object unstated; Na\'vi can drop them too, so supply one only where the meaning needs it. ' +
    'When writing Korean, use the polite 해요체 style.',
  keywords: (text, llm) => modelKeywords(PREFIX, text, llm),
};
