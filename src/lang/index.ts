// Adding a language is one file, one line here and its names in names.ts, which the UI reads.
import { en } from './en.ts';
import { ko } from './ko.ts';
import type { LanguageAdapter } from './types.ts';

export type { Keyword, KeywordModel, LanguageAdapter } from './types.ts';

export const languages: readonly LanguageAdapter[] = [en, ko];

// Null for an unknown code, and for `navi`, which is the other side of every translation.
export const getLanguage = (code: string): LanguageAdapter | null => languages.find((l) => l.code === code) ?? null;
