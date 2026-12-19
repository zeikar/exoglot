// Saved API responses for the UI's tests. The first few are real answers from the dev API
// (2026-12-12), trimmed; the rest are built to the same types for the cases that are hard to
// produce on demand. Typed against the response type, so a change to it breaks them here first.
import type { CardReading, WordCard } from '../../src/core/breakdown.ts';
import type { FromNaviResult, ToNaviResult } from '../../src/core/types.ts';

const AGENTIVE = { kind: 'suffix', form: 'l', slot: 5, meaning: '(agentive case: subject of transitive verb)' } as const;
const PATIENTIVE = { kind: 'suffix', form: 't', slot: 5, meaning: '(patientive case: direct object of transitive verb)' } as const;

const reading = (r: Partial<CardReading> & Pick<CardReading, 'root' | 'pos' | 'gloss'>): CardReading => ({
  case: null,
  attributive: null,
  morphemes: [],
  status: null,
  unmapped: false,
  ...r,
});

const word = (unit: number, surface: string, r: CardReading | null, extra: Partial<WordCard> = {}): WordCard => ({
  unit,
  surface,
  reading: r,
  otherReadings: [],
  pronunciation: null,
  unverified: false,
  errors: [],
  ...extra,
});

const oel = word(0, 'Oel', reading({ root: 'oe', pos: 'pn', gloss: 'I, me', case: 'agentive', morphemes: [AGENTIVE] }), { pronunciation: 'wɛl' });
const ngati = word(1, 'ngati', reading({ root: 'nga', pos: 'pn', gloss: 'you', case: 'patientive', morphemes: [PATIENTIVE] }), { pronunciation: 'ˈŋa.ti' });
const kameieReading = reading({
  root: 'kame',
  pos: 'v:tr',
  gloss: 'see, see into, understand, know (spiritual sense)',
  morphemes: [{ kind: 'infix', form: 'ei', slot: 2, meaning: '(positive affect)' }],
});

// Real: "I see you, my friend." en to navi.
export const validatedUnchecked: ToNaviResult = {
  direction: 'to_navi',
  caseCheck: 'unchecked',
  warnings: [],
  untranslatable: [],
  glossLanguage: 'en',
  status: 'validated',
  sentence: "Oel ngati tse'a, ma oeyä 'eylan.",
  errors: [],
  breakdown: [
    oel,
    ngati,
    word(2, "tse'a,", reading({ root: "tse'a", pos: 'v:tr', gloss: 'see (physical sense)' })),
    word(3, 'ma', reading({ root: 'ma', pos: 'part', gloss: '(vocative marker)' })),
    word(4, 'oeyä', reading({ root: 'oe', pos: 'pn', gloss: 'I, me', case: 'genitive', morphemes: [{ kind: 'suffix', form: 'ä', slot: 5, meaning: '(genitive case: possessive)' }] })),
    word(5, "'eylan.", reading({ root: "'eylan", pos: 'n', gloss: 'friend', case: 'subjective' })),
  ],
};

export const validatedPassed: ToNaviResult = {
  direction: 'to_navi',
  caseCheck: 'passed',
  warnings: [],
  untranslatable: [],
  glossLanguage: 'en',
  status: 'validated',
  sentence: 'Oel ngati kameie.',
  errors: [],
  breakdown: [oel, ngati, word(2, 'kameie.', kameieReading, { pronunciation: 'ˈka.mɛ.i.ɛ' })],
};

export const caseFailed: ToNaviResult = {
  direction: 'to_navi',
  caseCheck: 'failed',
  warnings: [],
  untranslatable: [],
  glossLanguage: 'en',
  status: 'unvalidated',
  sentence: 'Oel nga kameie.',
  errors: [{ code: 'case_agreement', unit: 2, message: 'with a transitive verb and both arguments present, one takes -l and the other -t/-ti' }],
  breakdown: [
    oel,
    word(1, 'nga', reading({ root: 'nga', pos: 'pn', gloss: 'you', case: 'subjective' })),
    word(2, 'kameie.', kameieReading, {
      errors: [{ code: 'case_agreement', message: 'with a transitive verb and both arguments present, one takes -l and the other -t/-ti' }],
    }),
  ],
};

// Made up: every word verified, an adjective without its a.
const attributiveError = { code: 'attributive' as const, message: 'the adjective "lor" stands beside the noun "utral" without a' };
export const attributiveFailed: ToNaviResult = {
  direction: 'to_navi',
  caseCheck: 'unchecked',
  warnings: [],
  untranslatable: [],
  glossLanguage: 'en',
  status: 'unvalidated',
  sentence: 'Oel tse\'a lor utral.',
  errors: [{ ...attributiveError, unit: 2 }],
  breakdown: [
    oel,
    word(1, "tse'a", reading({ root: "tse'a", pos: 'v:tr', gloss: 'see' })),
    word(2, 'lor', reading({ root: 'lor', pos: 'adj', gloss: 'beautiful' }), { errors: [attributiveError] }),
    word(3, 'utral.', reading({ root: 'utral', pos: 'n', gloss: 'tree', case: 'subjective' })),
  ],
};

// Real: "I forgot my password again." en to navi, a draft with an invented word and a gap.
export const draftUnknown: ToNaviResult = {
  direction: 'to_navi',
  caseCheck: 'unchecked',
  warnings: [],
  untranslatable: [{ concept: 'password', reason: 'No known Na\'vi word provided or known for "password."' }],
  glossLanguage: 'en',
  status: 'unvalidated',
  draft: "Oel nìmun tswam'a'.",
  errors: [{ code: 'unknown_word', unit: 2, message: '"tswam\'a\'." is not a word the analyzer knows' }],
  breakdown: [
    oel,
    word(1, 'nìmun', reading({ root: 'nìmun', pos: 'adv', gloss: 'again' })),
    word(2, "tswam'a'.", null, { errors: [{ code: 'unknown_word', message: '"tswam\'a\'." is not a word the analyzer knows' }] }),
  ],
};

export const draftCorrected: ToNaviResult = {
  direction: 'to_navi',
  caseCheck: 'unchecked',
  warnings: [],
  untranslatable: [],
  glossLanguage: 'en',
  status: 'unvalidated',
  draft: 'Oel ngati kaeiyme.',
  errors: [{ code: 'corrected_form', unit: 2, message: '"kaeiyme." only parses after correction', hint: 'kameie (kame)' }],
  breakdown: [
    oel,
    ngati,
    word(2, 'kaeiyme.', null, { errors: [{ code: 'corrected_form', message: '"kaeiyme." only parses after correction', hint: 'kameie (kame)' }] }),
  ],
};

export const draftRespelled: ToNaviResult = {
  direction: 'to_navi',
  caseCheck: 'unchecked',
  warnings: [],
  untranslatable: [],
  glossLanguage: 'en',
  status: 'unvalidated',
  draft: 'Bay lu sìltsan.',
  errors: [{ code: 'dialect', unit: 0, message: '"Bay" is not the Forest spelling', hint: 'pxay' }],
  breakdown: [
    word(0, 'Bay', null, { errors: [{ code: 'dialect', message: '"Bay" is not the Forest spelling', hint: 'pxay' }] }),
    word(1, 'lu', reading({ root: 'lu', pos: 'v:in', gloss: 'be' })),
    word(2, 'sìltsan.', reading({ root: 'sìltsan', pos: 'adj', gloss: 'good' })),
  ],
};

export const unavailable: ToNaviResult = {
  direction: 'to_navi',
  caseCheck: 'unchecked',
  warnings: [],
  untranslatable: [],
  status: 'validation_unavailable',
  draft: 'Oel ngati kameie.',
  errors: [{ code: 'upstream', unit: null, reason: 'timeout', message: 'Reykunyu did not answer in time' }],
};

const statusWord = (status: NonNullable<CardReading['status']>, root: string, gloss: string, message: string): ToNaviResult => ({
  direction: 'to_navi',
  caseCheck: 'unchecked',
  warnings: [{ code: status, unit: 0, message: `${root} ${message}` }],
  untranslatable: [],
  glossLanguage: 'en',
  status: 'validated',
  sentence: `${root}.`,
  errors: [],
  breakdown: [word(0, `${root}.`, reading({ root, pos: 'n', gloss, status }))],
});
export const warnUnconfirmed = statusWord('unconfirmed', 'tsyorina', 'flower (unconfirmed)', 'is marked unconfirmed in the dictionary');
export const warnLoan = statusWord('loan', 'kunsìp', 'gunship', 'is a loanword');
export const warnName = statusWord('name', 'Minsu', '민수', 'is not in the dictionary');
// A thing Na'vi has no word for, and how it could be said with words it has.
export const describedGap: ToNaviResult = {
  direction: 'to_navi',
  caseCheck: 'unchecked',
  status: 'validated',
  glossLanguage: 'en',
  errors: [],
  warnings: [],
  breakdown: [word(0, 'Kxamakx.', reading({ root: 'kxamakx', pos: 'v:in', gloss: 'break' }))],
  sentence: 'Kxamakx.',
  untranslatable: [{ concept: 'fan', reason: "No known Na'vi word for fan.", described: { navi: "txawnulsrung a 'ärìp yat", literal: 'machine · that · move · air' } }, { concept: 'radio', reason: 'No word.' }],
};
export const warnUnofficial = statusWord('unofficial', 'teswan', 'test word', 'is not an official word');

// Real: "나는 형을 정말 사랑해." ko to navi: validated, English glosses, and a reported gap.
export const koreanValidatedGap: ToNaviResult = {
  direction: 'to_navi',
  caseCheck: 'unchecked',
  warnings: [],
  untranslatable: [{ concept: 'older (in "older brother")', reason: "Na'vi tsmukan means brother without specifying relative age." }],
  glossLanguage: 'en',
  status: 'validated',
  sentence: 'Oel tsmukanit nìtxan yawne.',
  errors: [],
  breakdown: [
    oel,
    word(1, 'tsmukanit', reading({ root: 'tsmukan', pos: 'n', gloss: 'brother', case: 'patientive', morphemes: [PATIENTIVE] })),
    word(2, 'nìtxan', reading({ root: 'nìtxan', pos: 'adv', gloss: 'much (abstract), very' })),
    word(3, 'yawne.', reading({ root: 'yawne', pos: 'adj', gloss: 'beloved' })),
  ],
};

// Real: "Oel ngati blorpa kameie." navi to ko, with one input word not in the dictionary.
export const fromNaviUnverified: FromNaviResult = {
  direction: 'from_navi',
  caseCheck: 'unchecked',
  warnings: [],
  glossLanguage: 'en',
  untranslatable: [],
  status: 'unvalidated',
  translation: '저는 당신을 blorpa 기쁘게 봐요.',
  errors: [{ code: 'unknown_word', unit: 2, message: '"blorpa" is not a word the analyzer knows' }],
  unverifiedInput: [{ unit: 2, text: 'blorpa', at: 7 }],
  breakdown: [
    oel,
    ngati,
    word(2, 'blorpa', null, { unverified: true, errors: [{ code: 'unknown_word', message: '"blorpa" is not a word the analyzer knows' }] }),
    word(3, 'kameie.', kameieReading),
  ],
};

export const fromNaviWithheld: FromNaviResult = {
  direction: 'from_navi',
  caseCheck: 'unchecked',
  warnings: [],
  glossLanguage: 'en',
  untranslatable: [],
  status: 'unvalidated',
  unverifiedInput: [{ unit: 2, text: 'blorpa', at: null }],
  errors: [
    { code: 'placeholder', unit: 2, message: 'the translation lost the placeholder for "blorpa"' },
    { code: 'unknown_word', unit: 2, message: '"blorpa" is not a word the analyzer knows' },
  ],
  breakdown: fromNaviUnverified.breakdown,
};

// Real: "Oel ngati kameie, ma tsmukan." navi to en.
export const fromNaviValidated: FromNaviResult = {
  direction: 'from_navi',
  caseCheck: 'unchecked',
  warnings: [],
  glossLanguage: 'en',
  untranslatable: [],
  status: 'validated',
  translation: 'I see you, brother.',
  errors: [],
  unverifiedInput: [],
  breakdown: [oel, ngati, word(2, 'kameie,', kameieReading), word(3, 'ma', reading({ root: 'ma', pos: 'part', gloss: '(vocative marker)' })), word(4, 'tsmukan.', reading({ root: 'tsmukan', pos: 'n', gloss: 'brother', case: 'subjective' }))],
};

// Every input word has an exact parse; only the case marking fails.
export const fromNaviCaseFailed: FromNaviResult = {
  direction: 'from_navi',
  caseCheck: 'failed',
  warnings: [],
  glossLanguage: 'en',
  untranslatable: [],
  status: 'unvalidated',
  translation: 'I see you.',
  errors: [{ code: 'case_agreement', unit: 2, message: 'with a transitive verb and both arguments present, one takes -l and the other -t/-ti' }],
  unverifiedInput: [],
  breakdown: [
    oel,
    word(1, 'nga', reading({ root: 'nga', pos: 'pn', gloss: 'you', case: 'subjective' })),
    word(2, 'kameie.', kameieReading, {
      errors: [{ code: 'case_agreement', message: 'with a transitive verb and both arguments present, one takes -l and the other -t/-ti' }],
    }),
  ],
};

// The whole input was a gap: the model wrote no Na'vi at all.
export const emptyDraftGap: ToNaviResult = {
  direction: 'to_navi',
  caseCheck: 'unchecked',
  warnings: [],
  untranslatable: [{ concept: 'Wi-Fi password', reason: 'No dictionary entry was provided for Wi-Fi or a password.' }],
  glossLanguage: 'en',
  status: 'unvalidated',
  draft: '',
  errors: [{ code: 'no_words', unit: null, message: 'no translatable words' }],
  breakdown: [],
};

// Every word has an exact parse, but one is not the word the model claimed it wrote.
export const claimMismatch: ToNaviResult = {
  direction: 'to_navi',
  caseCheck: 'unchecked',
  warnings: [],
  untranslatable: [],
  glossLanguage: 'en',
  status: 'unvalidated',
  sentence: 'Oel ngati kameie.',
  errors: [{ code: 'claim_mismatch', unit: 2, message: 'the claimed lemma and affixes match no parse of "kameie."', hint: 'kame ‹ei›' }],
  breakdown: [oel, ngati, word(2, 'kameie.', null, { errors: [{ code: 'claim_mismatch', message: 'the claimed lemma and affixes match no parse of "kameie."', hint: 'kame ‹ei›' }] })],
};
