// Adding a language is its names in names.ts (which the UI reads), an adapter (one line in more.ts
// unless it needs its own file) and its place here.
import { en } from './en.ts';
import { ko } from './ko.ts';
import { de, es, fr, ja, pt, zh } from './more.ts';
import type { LanguageAdapter } from './types.ts';

export type { Keyword, KeywordModel, LanguageAdapter } from './types.ts';

export const languages: readonly LanguageAdapter[] = [en, ko, es, fr, de, pt, ja, zh];

// Null for an unknown code, and for `navi`, which is the other side of every translation.
export const getLanguage = (code: string): LanguageAdapter | null => languages.find((l) => l.code === code) ?? null;
