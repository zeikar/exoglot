// One eval row through the pipeline and, where the row is judged, the judge: the record a run
// writes for it. Everything a row needs comes in as a parameter, so a fake seam can drive it.
import { LlmError, type Usage } from '../core/llm.ts';
import { SCHEMA_NAME as TRANSLATION_SCHEMA, translate, type Grounding, type PipelineDeps, type Repair } from '../core/pipeline.ts';
import type { Direction, ToNaviResult } from '../core/types.ts';
import { getLanguage, type Language } from '../lang/index.ts';
import { withNames } from '../morphology/names.ts';
import type { Morphology } from '../morphology/types.ts';
import { validate } from '../validate/index.ts';
import type { TimedSeam } from './budget.ts';
import { chrf } from './chrf.ts';
import { coverage } from './coverage.ts';
import type { NaviteriRow, ProbeRow } from './dataset.ts';
import { judgeKorean, judgeNavi, type Judgement, type NaviVerdict } from './judge.ts';
import type { CallFailure, FromNaviRecord, GroundingRecord, Judged, ModelIds, RunRecord, ToNaviRecord, TranslationTokens } from './metrics.ts';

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
// a model mismatch) leaves the row. So does an `auth` failure, which every row would repeat: the
// run ends without a result rather than publishing a file of failures.
export async function attempt<T>(work: () => Promise<T>): Promise<{ value: T; failure: null } | { value: null; failure: CallFailure }> {
  try {
    return { value: await work(), failure: null };
  } catch (error) {
    if (error instanceof LlmError && error.kind !== 'auth') return { value: null, failure: { kind: error.kind, message: error.message } };
    throw error;
  }
}

const JUDGE_FAILED = 'the judge call failed';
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
  if (judgement.failure) return withheld(`${JUDGE_FAILED}: ${judgement.failure.kind}: ${judgement.failure.message}`);
  const call = seen.at(-1);
  return { ...judgement.value, model: judgement.value.model && call ? idsOf(call) : null };
}

function language(code: string): Language {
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

// The Na'vi judge's verdict on a human to Na'vi candidate, or why it was withheld.
async function judgeCandidate(reference: string, result: ToNaviResult | null, seam: TimedSeam, morphology: Morphology, strict = false): Promise<Judged<NaviVerdict>> {
  if (!result) return withheld('the translation call failed');
  if (result.status === 'validation_unavailable') return withheld('the dictionary could not check the output');
  // Without claims, so the judge sees every exact parse of each word.
  const cards = result.breakdown ?? [];
  const names = cards.flatMap(({ reading }) => (reading?.status === 'name' ? [{ name: reading.gloss ?? reading.root, navi: reading.root }] : []));
  const meant = cards.map(({ surface, reading }) => ({ surface, name: reading?.status === 'name' }));
  const v = await validate(withNames(morphology, names, meant), result.sentence ?? result.draft);
  // A rescore must not turn saved verdicts into withheld ones because the dictionary is down.
  if (!v.ok && strict) throw new Error(`the dictionary could not analyze a saved candidate (${v.failure.detail}); rescore stopped`);
  if (v.ok) {
    const verdict = await judged(seam, (judgeSeam) => judgeNavi(reference, v, judgeSeam));
    // The same rule for a failed judge call: a rescore keeps its saved verdicts rather than withhold them.
    if (strict && verdict.verdict === 'withheld') throw new Error(`${verdict.reason}; rescore stopped`);
    return verdict;
  }
  return withheld('the dictionary could not analyze the output for the judge');
}

// A saved Na'viteri record judged again with the current judge, its candidate unchanged: no
// generation is made. A probe has no reference and is returned as it was.
export async function rejudge(record: ToNaviRecord, seam: TimedSeam, morphology: Morphology): Promise<ToNaviRecord> {
  if (record.reference === null) return record;
  return { ...record, judged: await judgeCandidate(record.reference, record.result, seam, morphology, true) };
}

async function toNaviRow(row: Row, seam: TimedSeam, spec: RunSpec, deps: PipelineDeps, candidate: () => ModelIds, tokens: () => TranslationTokens, repairMs: () => number | null): Promise<ToNaviRecord> {
  const input = row.kind === 'naviteri' ? row.data.en : row.data.text;
  let grounding: Grounding | null = null;
  let repair: Repair | null = null;
  const run = await attempt(() =>
    translate({ text: input, direction: 'to_navi' }, { ...deps, onGrounding: (g) => (grounding = g), onRepair: (r) => (repair = r) }),
  );
  // translate's result type covers both directions; this call's is always human to Na'vi.
  const result = run.value?.direction === 'to_navi' ? run.value : null;
  let judgement: ToNaviRecord['judged'] = null;
  if (row.kind === 'naviteri') {
    const reference = row.data.en;
    judgement = await judgeCandidate(reference, result, seam, spec.morphology);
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
    repair: repair ? { ...(repair as Repair), ms: repairMs() } : null,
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
  // A translation's second generation is its repair.
  const repairMs = () => seen.filter((s) => s.schemaName === TRANSLATION_SCHEMA)[1]?.ms ?? null;
  return spec.direction === 'to_navi'
    ? toNaviRow(row, seam, spec, deps, candidate, tokens, repairMs)
    : fromNaviRow(row, seam, spec, deps, candidate, tokens);
}

// A finished run replaces the published result only if the outcome it reports was measured: a
// Reykunyu or judge outage, or a model that failed every call, would otherwise publish a file of
// failures over a good one. To Na'vi that is a row whose validation ran; from Na'vi a row with a
// translation. Where any candidate needed the judge (a reply or a failed call), at least one
// real reply is required too, so pre-check verdicts alone cannot carry a judge outage; a run
// that needed no judge call (probes, or only pre-check verdicts) stays publishable.
export function hasUsableResult(records: readonly RunRecord[]): boolean {
  const toNavi = records.filter((r): r is ToNaviRecord => r.direction === 'to_navi');
  const measured =
    toNavi.length > 0
      ? toNavi.some((r) => r.result !== null && r.result.status !== 'validation_unavailable')
      : records.some((r) => r.direction === 'from_navi' && r.result?.translation !== undefined);
  const replied = (r: RunRecord) => r.judged !== null && r.judged.model !== null;
  const needed = (r: RunRecord) => replied(r) || (r.judged !== null && r.judged.reason.startsWith(JUDGE_FAILED));
  return measured && (!records.some(needed) || records.some(replied));
}
