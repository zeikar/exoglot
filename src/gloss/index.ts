// A language with its own provider gets its glosses; every other gets English, and the provider's
// own `code` is what the response labels the glosses with. There is none besides English until
// Fwew's dictionary license is confirmed.
import { en } from './en';
import type { GlossProvider } from './types';

export type { GlossProvider } from './types';

const providers: readonly GlossProvider[] = [en];

export const glossProviderFor = (languageCode: string): GlossProvider => providers.find((p) => p.code === languageCode) ?? en;
