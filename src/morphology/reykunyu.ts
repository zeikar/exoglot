// Morphology backed by Reykunyu's public `GET /api/fwew`, asked for the Forest dialect.
// The response shape follows Reykunyu's src/reykunyu.ts and src/affixList.ts (read 2026-12-11).
import { z } from 'zod';
import { REYKUNYU_TIMEOUT_MS, REYKUNYU_URL, USER_AGENT } from '../config.ts';
import { bareWord, normalize, withoutMarks } from '../core/normalize.ts';
import { CASE_ENDINGS, endingsOf } from './case-endings.ts';
import type {
  Analysis,
  Case,
  GrammaticalNumber,
  Morpheme,
  Morphology,
  Parse,
  Unit,
  UpstreamFailure,
} from './types.ts';

// --- Trim and guard: only the fields the mapper reads survive the parse.

const side = z.enum(['prefix', 'infix', 'suffix']);
const translations = z.array(z.object({ en: z.string().optional() }));
const affixEntry = z.object({ "na'vi": z.string(), type: z.string(), translations });
const affixItem = z.union([
  z.object({ type: side, affix: affixEntry }),
  // A combined infix such as `alm` is a bare string with its parts beside it.
  z.object({ type: side, affix: z.string(), combinedFrom: z.array(z.object({ type: side, affix: affixEntry })) }),
]);

const NUMBERS = new Map<string, GrammaticalNumber>([
  ['', 'singular'],
  ['me', 'dual'],
  ['pxe', 'trial'],
  ['ay', 'plural'],
  ['(ay)', 'plural'],
]);
// Reykunyu's noun parser (src/nouns/parser.ts, tryCaseSuffixes) writes every case ending into
// slot 5 as one of these names, and the pronoun forms (src/pronouns.ts) use the same names, so
// anything else in slot 5 is one of the parser's adpositions.
const CASES = new Map<string, Case>([
  ['', 'subjective'],
  ['l', 'agentive'],
  ['t', 'patientive'],
  ['r', 'dative'],
  ['ä', 'genitive'],
  ['ri', 'topical'],
]);

const conjugation = z.object({
  root: z.string(),
  result: z.array(z.string()).min(1),
  // Reykunyu puts the query as typed here when the form only parses after correcting it.
  correction: z.string().optional(),
  affixes: z.array(z.string()).optional(),
  infixes: z.array(z.string()).optional(),
  form: z.string().optional(),
});
type Conjugation = z.infer<typeof conjugation>;

const oneAffix = (c: Conjugation) => c.affixes?.length === 1;
// The slot data each step type carries. A type missing here is kept with the common fields and
// its parse is marked unmapped; a known type whose slot data is off is a changed shape.
const SLOT_RULES: Record<string, (c: Conjugation) => boolean> = {
  n: (c) => c.affixes?.length === 7 && NUMBERS.has(c.affixes[1]!),
  v: (c) => c.infixes?.length === 3,
  adj: (c) => c.form !== undefined,
  gerund: () => true,
  v_to_n: oneAffix,
  v_to_part: oneAffix,
  v_to_adj: oneAffix,
  adj_to_adv: oneAffix,
};

const known = (type: string) => Object.hasOwn(SLOT_RULES, type);

const step = z
  .object({ type: z.string(), conjugation, translation: z.string().optional(), affixes: z.array(affixItem) })
  .refine((s) => !known(s.type) || SLOT_RULES[s.type]!(s.conjugation), 'slot data does not match the step type');

const entry = z.object({
  "na'vi": z.string(),
  type: z.string(),
  // The three values words.json holds (2026-12-11). A new one fails the guard rather than pass as
  // an ordinary entry, since it may mark a word the validator should not accept without a warning.
  status: z.enum(['unconfirmed', 'loan', 'unofficial']).optional(),
  infixes: z.string().optional(),
  word_raw: z.object({ FN: z.string() }),
  translations,
  // Only the spoken form reads it, so an odd one is dropped instead of failing the analysis.
  pronunciation: z.array(z.object({ syllables: z.string(), stressed: z.number().int().positive() })).optional().catch(undefined),
  externalLenition: z.object({ from: z.string(), to: z.string(), by: z.string() }).optional(),
  conjugated: z.array(step).optional(),
});

export const fwewResponse = z.array(
  z.object({ tìpawm: z.string(), "sì'eyng": z.array(entry), aysämok: z.array(z.string()).optional() }),
);
export type FwewResponse = z.infer<typeof fwewResponse>;
type Entry = z.infer<typeof entry>;
type Step = z.infer<typeof step>;

export type Fetched = { ok: true; response: FwewResponse } | { ok: false; failure: UpstreamFailure };
export type ResponseSource = (sentence: string) => Promise<Fetched>;

const fail = (reason: UpstreamFailure['reason'], detail: string) => ({ ok: false, failure: { reason, detail } }) as const;

export function guardResponse(body: unknown): Fetched {
  const parsed = fwewResponse.safeParse(body);
  return parsed.success ? { ok: true, response: parsed.data } : fail('shape', z.prettifyError(parsed.error));
}

// --- Fetch.

// An unencoded `tìpawm` is answered with 400.
const QUERY_PARAM = encodeURIComponent('tìpawm'.normalize('NFC'));

export async function fetchFwew(sentence: string, fetchImpl: typeof fetch = fetch): Promise<Fetched> {
  const url = `${REYKUNYU_URL}/api/fwew?${QUERY_PARAM}=${encodeURIComponent(sentence)}&dialect=FN`;
  let text: string;
  try {
    const res = await fetchImpl(url, {
      headers: { 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(REYKUNYU_TIMEOUT_MS),
    });
    if (res.status !== 200) return fail('status', `Reykunyu answered ${res.status}`);
    text = await res.text();
  } catch (e) {
    const timeout = (e as { name?: unknown } | null)?.name === 'TimeoutError';
    return fail(timeout ? 'timeout' : 'network', String(e));
  }
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return fail('shape', 'the body is not JSON');
  }
  return guardResponse(body);
}

// --- Map.

// Reykunyu drops .,!?:; anywhere in a token before lookup; the comparison drops punctuation at the
// edges only, so `ka.meie` is not taken for a clean `kameie`.
export const fold = (token: string) => bareWord(token.toLowerCase());
export const PUNCTUATION_ONLY = /^\p{P}+$/u;

// affixList.ts lists a noun step's slots in this order, a verb step's in slot order.
const SLOT_ORDER: Record<string, number[]> = { n: [3, 2, 1, 0, 4, 5, 6], v: [0, 1, 2] };

const english = (t: z.infer<typeof translations>) => t.flatMap((x) => (x.en ? [x.en] : [])).join('; ');

function stepMorphemes(s: Step): Morpheme[] {
  const slots = s.type === 'n' ? s.conjugation.affixes : s.type === 'v' ? s.conjugation.infixes : undefined;
  const order = SLOT_ORDER[s.type] ?? [];
  let next = 0;
  return s.affixes.map((item) => {
    const form = 'combinedFrom' in item ? item.affix : item.affix["na'vi"];
    let slot: number | null = null;
    if (slots) {
      // An affix the dictionary has no entry for is left out of the list, so a slot may be skipped.
      const skip = order.slice(next).findIndex((i) => slots[i]?.replace(/[()]/g, '') === form);
      if (skip >= 0) {
        slot = order[next + skip]!;
        next += skip + 1;
      }
    }
    if ('combinedFrom' in item) {
      const parts = item.combinedFrom.map((p) => ({
        kind: p.type,
        form: p.affix["na'vi"],
        slot: null,
        en: english(p.affix.translations),
        parts: [],
      }));
      return { kind: item.type, form, slot, en: parts.map((p) => p.en).join(' + '), parts };
    }
    return { kind: item.type, form, slot, en: english(item.affix.translations), parts: [] };
  });
}

function licensedSurfaces(e: Entry): string[] {
  const last = e.conjugated?.at(-1)?.conjugation.result;
  // A si-verb unit carries the steps of `si` alone.
  let forms = !last ? [e.word_raw.FN] : e.type === 'nv:si' ? last.map((f) => `${e.word_raw.FN} ${f}`) : last;
  // Reykunyu reports lenition after an adposition only for a lenited token, so the lenited
  // form takes the unlenited one's place.
  const lenition = e.externalLenition;
  if (lenition) forms = forms.map((f) => (f.toLowerCase() === lenition.from.toLowerCase() ? lenition.to : f));
  return forms;
}

function mapParse(e: Entry, folded: string): Parse {
  const steps = e.conjugated ?? [];
  const noun = steps.filter((s) => s.type === 'n').at(-1)?.conjugation.affixes;
  const form = steps.filter((s) => s.type === 'adj').at(-1)?.conjugation.form;
  const licenses = licensedSurfaces(e);
  const exact =
    !steps.some((s) => s.conjugation.correction !== undefined) &&
    licenses.some((l) => l.toLowerCase() === folded);
  return {
    lemma: e["na'vi"],
    pos: e.type,
    status: e.status ?? null,
    case: noun ? (CASES.get(noun[5]!) ?? 'adposition') : null,
    number: noun ? NUMBERS.get(noun[1]!)! : null,
    attributive: form === 'prenoun' || form === 'postnoun' ? form : null,
    morphemes: steps.flatMap(stepMorphemes),
    steps: steps.map((s) => ({
      type: s.type,
      root: s.conjugation.root,
      result: s.conjugation.result,
      translation: s.translation ?? null,
    })),
    unmapped: steps.some((s) => !known(s.type)),
    gloss: english(e.translations),
    pronunciation: e.pronunciation?.[0] ? { ...e.pronunciation[0], infixes: e.infixes ?? null } : null,
    licenses,
    exact,
    corrected: exact ? null : licenses[0]!,
  };
}

// Reykunyu lists tupe and pesu (who) bare only. It knows no `tupel`, which Frommer calls canonical
// (naviteri.org, April 2026), nor `pesuä` (Horen Lenavi 3.4.1.1), and takes `pesur` for pe- and sur
// alone, "which flavor". Their case forms are read here, ahead of that.
const WHO = [
  { lemma: 'tupe', syllables: 'tu-pe', stressed: 1 },
  { lemma: 'pesu', syllables: 'pe-su', stressed: 2 },
];

function whoParses(folded: string): Parse[] {
  return WHO.flatMap(({ lemma, syllables, stressed }) =>
    CASE_ENDINGS.filter((c) => endingsOf(c, lemma).some((e) => folded === lemma + e)).map((c) => ({
      lemma,
      pos: 'inter',
      status: null,
      case: c.case,
      number: null,
      attributive: null,
      morphemes: [{ kind: 'suffix' as const, form: c.form, slot: 5, en: c.en, parts: [] }],
      steps: [],
      unmapped: false,
      gloss: 'who',
      pronunciation: { syllables, stressed, infixes: null },
      licenses: [folded],
      exact: true,
      corrected: null,
    })),
  );
}

// Units line up with the sentence by position and word count: a span keeps capitals and
// punctuation, and Reykunyu rewrites non-Forest spellings before lookup (`bay` comes back as `pxay`).
export function mapResponse(sentence: string, response: FwewResponse): Analysis {
  const tokens = sentence.split(' ');
  const units: Unit[] = [];
  let at = 0;
  for (const piece of response) {
    const span = piece.tìpawm.split(' ');
    const unitTokens = tokens.slice(at, at + span.length);
    at += span.length;
    if (unitTokens.length < span.length) break;
    const folded = unitTokens.map(fold).join(' ');
    const forest = span.map(fold).join(' ');
    const entries = piece["sì'eyng"];
    const punctuation = entries.length === 0 && unitTokens.length === 1 && PUNCTUATION_ONLY.test(unitTokens[0]!);
    units.push({
      tokens: unitTokens,
      kind: punctuation ? 'punctuation' : 'word',
      respelled: forest === folded ? null : forest,
      parses: [...whoParses(folded), ...entries.map((e) => mapParse(e, folded))],
    });
  }
  if (at !== tokens.length) {
    return fail('shape', `the units cover ${at} words of a ${tokens.length}-word sentence`);
  }
  return { ok: true, units };
}

export class ReykunyuMorphology implements Morphology {
  private readonly source: ResponseSource;

  constructor(source: ResponseSource = fetchFwew) {
    this.source = source;
  }

  async analyze(sentence: string): Promise<Analysis> {
    const text = normalize(sentence);
    if (text === '') return { ok: true, units: [] };
    const fetched = await this.source(withoutMarks(text));
    return fetched.ok ? mapResponse(text, fetched.response) : fetched;
  }
}
