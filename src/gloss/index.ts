// A language with its own provider gets its glosses; every other gets English, and the provider's
// own `code` is what the response labels the glosses with. There is none besides English, and
// glosses in other languages are not planned.
import { en } from './en.ts';
import type { GlossProvider } from './types.ts';

export type { GlossProvider } from './types.ts';

const providers: readonly GlossProvider[] = [en];

export const glossProviderFor = (languageCode: string): GlossProvider => providers.find((p) => p.code === languageCode) ?? en;
