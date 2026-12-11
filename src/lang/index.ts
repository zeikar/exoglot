// Adding a language is one file and one line here.
import { en } from './en';
import { ko } from './ko';
import type { LanguageAdapter } from './types';

export type { Keyword, KeywordModel, LanguageAdapter } from './types';

export const languages: readonly LanguageAdapter[] = [en, ko];

// Null for an unknown code, and for `navi`, which is the other side of every translation.
export const getLanguage = (code: string): LanguageAdapter | null => languages.find((l) => l.code === code) ?? null;
