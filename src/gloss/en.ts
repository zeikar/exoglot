import type { GlossProvider } from './types.ts';

// The analyzer's own English gloss.
export const en: GlossProvider = {
  code: 'en',
  gloss: (parse) => (parse.gloss === '' ? null : parse.gloss),
};
