// One eval row through the pipeline and, where the row is judged, the judge: the record a run
// writes for it. Everything a row needs comes in as a parameter, so a fake seam can drive it.
import { LlmError, type Usage } from '../core/llm';
import { SCHEMA_NAME as TRANSLATION_SCHEMA, translate, type Grounding, type PipelineDeps } from '../core/pipeline';
import type { Direction } from '../core/types';
import { getLanguage, type LanguageAdapter } from '../lang';
import type { Morphology } from '../morphology/types';
import { validate } from '../validate';
import type { TimedSeam } from './budget';
import { chrf } from './chrf';
import { coverage } from './coverage';
import type { NaviteriRow, ProbeRow } from './dataset';
import { judgeKorean, judgeNavi, type Judgement } from './judge';
import type { CallFailure, FromNaviRecord, GroundingRecord, Judged, ModelIds, RunRecord, ToNaviRecord, TranslationTokens } from './metrics';

export type Row =
  | { kind: 'naviteri'; id: string; group: string; data: NaviteriRow }
  | { kind: 'probe'; id: string; group: string; data: ProbeRow };

export interface RunSpec {
  direction: Direction;
  // The human language of a Na'vi to human run; a human to Na'vi row's comes from the row.
  target: 'en' | 'ko';
  model: string;
  morphology: Morphology;
  // Recorded analyses of Frommer's own Na'vi, for retrieval recall.
  references: Morphology;
}

interface SeenCall extends ModelIds {
  schemaName: string;
  usage: Usage;
}

// Records every answered call's model ids and time, and stops the run on a reported id that is
// not the requested model.
export function tapModels(seam: TimedSeam, seen: SeenCall[]): TimedSeam {
  return async (request) => {
    const answer = await seam(request);
    if (!answer.model.startsWith(request.model)) {
      throw new Error(`requested ${request.model}, but the API reported ${answer.model}`);
    }
    seen.push({ schemaName: request.schemaName, requested: request.model, reported: answer.model, ms: answer.ms, usage: answer.usage });
    return answer;
  };
}

// A call that still fails is the row's failure; anything else (a budget stop, a planning miss,
// a model mismatch) leaves the row.
export async function attempt<T>(work: () => Promise<T>): Promise<{ value: T; failure: null } | { value: null; failure: CallFailure }> {
  try {
    return { value: await work(), failure: null };
  } catch (error) {
    if (error instanceof LlmError) return { value: null, failure: { kind: error.kind, message: error.message } };
    throw error;
  }
}

const withheld = (reason: string) => ({ verdict: 'withheld' as const, reason, model: null });
const idsOf = ({ requested, reported, ms }: SeenCall): ModelIds => ({ requested, reported, ms });

// The judge gets a seam of its own, so the verdict is paired with the judge's call and never
// with the candidate's.
export async function judged<V extends string>(
  seam: TimedSeam,
  ask: (judgeSeam: TimedSeam) => Promise<Judgement<V>>,
): Promise<Judged<V>> {
  const seen: SeenCall[] = [];
  const judgement = await attempt(() => ask(tapModels(seam, seen)));
  if (judgement.failure) return withheld(`the judge call failed: ${judgement.failure.kind}: ${judgement.failure.message}`);
  const call = seen.at(-1);
  return { ...judgement.value, model: judgement.value.model && call ? idsOf(call) : null };
}

function language(code: string): LanguageAdapter {
  const adapter = getLanguage(code);
  if (!adapter) throw new Error(`no language adapter for ${code}`);
  return adapter;
}

const inputOf = (u: Usage) => u.uncachedInput + u.cachedRead + (u.cacheWrite ?? 0);

function tokensOf(seen: SeenCall[]): TranslationTokens {
  const generation = seen.find((s) => s.schemaName === TRANSLATION_SCHEMA);
  return {
    prompt: generation ? inputOf(generation.usage) : null,
    cachedInput: seen.reduce((a, s) => a + s.usage.cachedRead, 0),
    total: seen.reduce((a, s) => a + inputOf(s.usage) + s.usage.output, 0),
    calls: seen.length,
  };
}

async function groundingRecord(row: Row, grounding: Grounding, spec: RunSpec): Promise<GroundingRecord> {
  const { keywords, retrieval } = grounding;
  let covered: GroundingRecord['coverage'] = null;
  if (row.kind === 'naviteri') {
    const reference = await validate(spec.references, row.data.navi);
    if (!reference.ok) throw new Error(`${row.id}: no recorded analysis of the reference: ${reference.failure.detail}`);
    covered = coverage(reference, retrieval.entries);
  }
  return { keywords, unmatched: retrieval.unmatched, entries: retrieval.entries.length, coverage: covered };
}

async function toNaviRow(row: Row, seam: TimedSeam, spec: RunSpec, deps: PipelineDeps, candidate: () => ModelIds, tokens: () => TranslationTokens): Promise<ToNaviRecord> {
  const input = row.kind === 'naviteri' ? row.data.en : row.data.text;
  const lang = row.kind === 'naviteri' ? 'en' : row.data.lang;
  let grounding: Grounding | null = null;
  const run = await attempt(() =>
    translate({ text: input, direction: 'to_navi', language: language(lang) }, { ...deps, onGrounding: (g) => (grounding = g) }),
  );
  // translate's result type covers both directions; this call's is always human to Na'vi.
  const result = run.value?.direction === 'to_navi' ? run.value : null;
  let judgement: ToNaviRecord['judged'] = null;
  if (row.kind === 'naviteri') {
    const reference = row.data.en;
    if (!result) judgement = withheld('the translation call failed');
    else if (result.status === 'validation_unavailable') judgement = withheld('the dictionary could not check the output');
    else {
      // Without claims, so the judge sees every exact parse of each word.
      const v = await validate(spec.morphology, result.sentence ?? result.draft);
      judgement = v.ok
        ? await judged(seam, (judgeSeam) => judgeNavi(reference, v, judgeSeam))
        : withheld('the dictionary could not analyze the output for the judge');
    }
  }
  return {
    id: row.id,
    group: row.group,
    input,
    reference: row.kind === 'naviteri' ? row.data.en : null,
    model: candidate(),
    failure: run.failure,
    tokens: tokens(),
    direction: 'to_navi',
    result,
    expectGap: row.kind === 'probe' ? row.data.expect_gap : false,
    gapTerms: row.kind === 'probe' ? (row.data.gap_terms ?? []) : [],
    judged: judgement,
    grounding: grounding ? await groundingRecord(row, grounding, spec) : null,
  };
}

async function fromNaviRow(row: Row, seam: TimedSeam, spec: RunSpec, deps: PipelineDeps, candidate: () => ModelIds, tokens: () => TranslationTokens): Promise<FromNaviRecord> {
  if (row.kind !== 'naviteri') throw new Error(`${row.id}: probes run human to Na'vi only`);
  const { navi, en } = row.data;
  const run = await attempt(() => translate({ text: navi, direction: 'from_navi', language: language(spec.target) }, deps));
  const result = run.value?.direction === 'from_navi' ? run.value : null;
  const translation = result?.translation;
  const record: FromNaviRecord = {
    id: row.id,
    group: row.group,
    input: navi,
    reference: en,
    model: candidate(),
    failure: run.failure,
    tokens: tokens(),
    direction: 'from_navi',
    target: spec.target,
    result,
    chrf: null,
    judged: null,
  };
  if (spec.target === 'en') record.chrf = translation === undefined ? 0 : chrf(translation, en);
  else {
    record.judged =
      translation === undefined
        ? withheld(result ? 'the translation was withheld' : 'the translation call failed')
        : await judged(seam, (judgeSeam) => judgeKorean(en, translation, judgeSeam));
  }
  return record;
}

export async function workRow(row: Row, seam: TimedSeam, spec: RunSpec): Promise<RunRecord> {
  const seen: SeenCall[] = [];
  const deps = { generate: tapModels(seam, seen), morphology: spec.morphology, model: spec.model };
  // The generation's call, not any other the pipeline makes on the way (a keyword call).
  const candidate = (): ModelIds => {
    const call = seen.find((s) => s.schemaName === TRANSLATION_SCHEMA);
    return call ? idsOf(call) : { requested: spec.model, reported: null, ms: null };
  };
  const tokens = () => tokensOf(seen);
  return spec.direction === 'to_navi'
    ? toNaviRow(row, seam, spec, deps, candidate, tokens)
    : fromNaviRow(row, seam, spec, deps, candidate, tokens);
}
