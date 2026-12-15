// The languages a Na'vi text is translated into. Adding one is its names in names.ts (which the UI
// reads) and its place here.
import { DE, EN, ES, FR, JA, KO, PT, ZH } from './names.ts';
import type { Language } from './types.ts';

export type { Keyword, KeywordModel, Language } from './types.ts';

export const languages: readonly Language[] = [
  EN,
  { ...KO, note: 'When writing Korean, use the polite 해요체 style.' },
  ES,
  FR,
  DE,
  { ...PT, note: 'When writing Portuguese, use Brazilian Portuguese.' },
  { ...JA, note: 'When writing Japanese, use the polite です・ます style.' },
  { ...ZH, note: 'When writing Chinese, use Simplified characters.' },
];

// Null for an unknown code, and for `navi`, which is the other side of every translation.
export const getLanguage = (code: string): Language | null => languages.find((l) => l.code === code) ?? null;
