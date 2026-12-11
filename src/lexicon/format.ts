// Reykunyu's words.json entry, only the fields the trim reads.
export interface RawEntry {
  "na'vi": string;
  type: string;
  infixes?: string;
  status?: string;
  translations: Array<{ en?: string }>;
}

export interface LexiconEntry {
  word: string;
  type: string;
  infixes: string;
  status: string | null;
  en: string[];
}

// Headwords mark syllable stress as `[ka]/me`; lookup and prompts want the plain word.
export function plainHeadword(headword: string): string {
  return headword.replace(/[[\]/]/g, '');
}

// Unofficial entries and entries without an English translation are left out.
export function trimEntry(raw: RawEntry): LexiconEntry | null {
  if (raw.status === 'unofficial') return null;
  const en = raw.translations.flatMap((t) => (t.en ? [t.en] : []));
  if (en.length === 0) return null;
  return {
    word: plainHeadword(raw["na'vi"]),
    type: raw.type,
    infixes: raw.infixes ?? '',
    status: raw.status ?? null,
    en,
  };
}

// For comparing Na'vi words: lowercase, one apostrophe, and ù read as u (entries may spell it,
// the analyzer's lemmas don't).
export const foldNavi = (word: string) => word.normalize('NFC').toLowerCase().replace(/’/g, "'").replace(/ù/g, 'u');

function escapeField(text: string): string {
  return text.replace(/\|/g, '\\|').replace(/\r?\n/g, '\\n');
}

// Reykunyu's headwords mark the vowel ù, which its Forest analysis respells as u and the
// validator then rejects as a dialect error, so a prompt shows the u spelling.
const forest = (navi: string) => navi.replace(/ù/g, 'u').replace(/Ù/g, 'U');

// `word|type|infix-dots|en gloss`; the infix field is empty for non-verbs.
export function promptLine(entry: LexiconEntry): string {
  const verb = entry.type.startsWith('v:');
  return [
    escapeField(forest(entry.word)),
    entry.type,
    verb ? forest(entry.infixes) : '',
    escapeField(entry.en.join('; ')),
  ].join('|');
}
