// Per group (a split, or a probe's input language) and per direction, with n beside every rate.
// Every attempted row stays in its denominator: a draft, a withheld translation and a call that
// still failed after the script's retries count as failures, never as missing data.
import type { Repair } from '../core/pipeline.ts';
import type { FromNaviResult, ToNaviResult } from '../core/types.ts';
import type { CaseOutcome, IssueCode } from '../validate/types.ts';
import type { Coverage } from './coverage.ts';
import type { KoreanVerdict, NaviVerdict } from './judge.ts';

export interface ModelIds {
  requested: string;
  // Null when no call answered.
  reported: string | null;
  // Wall time of the call that answered, replayed from the cache with its answer; null when no
  // call answered or the cache entry predates timing.
  ms: number | null;
}

// A call that still failed after the script's retries.
export interface CallFailure {
  kind: string;
  message: string;
}

// `withheld`: no candidate reached the judge (a failed call, a withheld translation, or nothing
// the dictionary could check), or the judge's own call failed.
export interface Judged<V> {
  verdict: V | 'withheld';
  reason: string;
  model: ModelIds | null;
}

// What the translation's own calls reported (the keyword call into Na'vi, the generation and its
// repair, never the judge); replayed answers carry their original usage. A call that failed reports none.
export interface TranslationTokens {
  // The generation's input, cached or not; null when the generation did not answer.
  prompt: number | null;
  cachedInput: number;
  // Input and output of every answered call.
  total: number;
  calls: number;
}

// What retrieval made of a human to Na'vi row.
export interface GroundingRecord {
  keywords: string[];
  unmatched: string[];
  entries: number;
  // Frommer's own Na'vi against the entries; null for probes, which have none.
  coverage: Coverage | null;
}

interface RecordBase {
  id: string;
  // The split for Na'viteri rows, the input language for probes.
  group: string;
  input: string;
  // Frommer's English for Na'viteri rows; probes have none.
  reference: string | null;
  model: ModelIds;
  failure: CallFailure | null;
  tokens: TranslationTokens;
}

export interface ToNaviRecord extends RecordBase {
  direction: 'to_navi';
  result: ToNaviResult | null;
  expectGap: boolean;
  gapTerms: string[];
  // Null for probes, which have no reference to judge against.
  judged: Judged<NaviVerdict> | null;
  // Null when the row failed before retrieval (a failed keyword call).
  grounding: GroundingRecord | null;
  // Null when the first answer needed no repair; absent from runs saved before repairs existed.
  // `ms` is the repair call's, null when it failed.
  repair?: (Repair & { ms: number | null }) | null;
}

export interface FromNaviRecord extends RecordBase {
  direction: 'from_navi';
  target: 'en' | 'ko';
  result: FromNaviResult | null;
  // English target only.
  chrf: number | null;
  // Korean target only.
  judged: Judged<KoreanVerdict> | null;
}

export type RunRecord = ToNaviRecord | FromNaviRecord;

// The issue codes that mean a word with no exact Forest parse: the output holds a word outside
// the dictionary as Reykunyu reads it.
const OUT_OF_DICTIONARY = new Set<string>(['unknown_word', 'corrected_form', 'dialect']);

export interface Count {
  k: number;
  of: number;
}

export interface ToNaviMetrics {
  n: number;
  failed: number;
  drafts: number;
  // Status `validated`: every word and the case marking checked, no error.
  validated: Count;
  // Rows with at least one error of each code, the failure categories; `call_failed` for a
  // failed call.
  categories: Partial<Record<IssueCode | 'placeholder' | 'upstream' | 'call_failed', number>>;
  caseOutcomes: Record<CaseOutcome, number>;
  // `passed` over the checked rows (`passed` + `failed`).
  caseAgreement: Count;
  verdicts: Record<NaviVerdict | 'withheld', number> | null;
  // Where the `unresolved` verdicts came from: the pre-check (no exact parse, no judge call, no
  // judge model) or the judge's own answer about an ambiguous word.
  unresolvedBy: { preCheck: number; judge: number };
  gaps: {
    expected: number;
    correct: number;
    otherFlag: number;
    notFlagged: number;
    invented: number;
    // No output that could be checked: a failed call or an unreachable dictionary.
    noOutput: number;
  };
  falseFlags: Count;
}

export interface RepairStats {
  // Rows whose first answer was sent back, those whose second answer was used, and the rows
  // validated before and after.
  asked: number;
  used: number;
  // The second call failed, or Reykunyu could not check its answer.
  failed: number;
  validatedFirst: number;
  validated: number;
}

export function repairStats(records: ToNaviRecord[]): RepairStats {
  const repairs = records.flatMap((r) => (r.repair ? [r.repair] : []));
  const used = repairs.filter((r) => r.outcome === 'used').length;
  const validated = records.filter((r) => r.result?.status === 'validated').length;
  return {
    asked: repairs.length,
    used,
    failed: repairs.filter((r) => r.outcome !== 'used' && r.outcome !== 'kept').length,
    // A first answer that validated is never sent back.
    validatedFirst: validated - records.filter((r) => r.repair && r.result?.status === 'validated').length,
    validated,
  };
}

export interface FromNaviMetrics {
  n: number;
  failed: number;
  withheld: number;
  // English target: withheld and failed rows score 0.
  meanChrf: number | null;
  verdicts: Record<KoreanVerdict | 'withheld', number> | null;
}

const tally = <K extends string>(keys: readonly K[], values: K[]): Record<K, number> =>
  Object.fromEntries(keys.map((k) => [k, values.filter((v) => v === k).length])) as Record<K, number>;

// Case-folded, with the typographic hyphens and dashes read as `-`, so a flag for `Wi‑Fi`
// (non-breaking hyphen) names `wi-fi`.
const fold = (text: string) => text.toLowerCase().replace(/[\u2010-\u2015\u2212]/g, '-');

function namesConcept(record: ToNaviRecord): boolean {
  const terms = record.gapTerms.map(fold);
  return (record.result?.untranslatable ?? []).some((f) => terms.some((t) => fold(f.concept).includes(t)));
}

export function toNaviMetrics(records: ToNaviRecord[]): ToNaviMetrics {
  const categories: ToNaviMetrics['categories'] = {};
  for (const r of records) {
    const codes = r.result ? new Set(r.result.errors.map((e) => e.code)) : new Set(['call_failed' as const]);
    for (const code of codes) categories[code] = (categories[code] ?? 0) + 1;
  }
  const outcomes = tally(['passed', 'failed', 'unchecked'], records.flatMap((r) => (r.result ? [r.result.caseCheck] : [])));
  const judged = records.filter((r) => r.judged);

  const gaps = { expected: 0, correct: 0, otherFlag: 0, notFlagged: 0, invented: 0, noOutput: 0 };
  const noGap = records.filter((r) => !r.expectGap);
  for (const r of records.filter((x) => x.expectGap)) {
    gaps.expected++;
    const result = r.result;
    if (!result || result.status === 'validation_unavailable' || result.errors.some((e) => e.code === 'no_words')) gaps.noOutput++;
    else if (result.errors.some((e) => OUT_OF_DICTIONARY.has(e.code))) gaps.invented++;
    else if (namesConcept(r)) gaps.correct++;
    else if (result.untranslatable.length > 0) gaps.otherFlag++;
    else gaps.notFlagged++;
  }

  return {
    n: records.length,
    failed: records.filter((r) => !r.result).length,
    drafts: records.filter((r) => r.result && 'draft' in r.result && r.result.draft !== undefined).length,
    validated: { k: records.filter((r) => r.result?.status === 'validated').length, of: records.length },
    categories,
    caseOutcomes: outcomes,
    caseAgreement: { k: outcomes.passed, of: outcomes.passed + outcomes.failed },
    verdicts:
      judged.length > 0
        ? tally(['same', 'partial', 'different', 'unresolved', 'withheld'], judged.map((r) => r.judged!.verdict))
        : null,
    unresolvedBy: {
      preCheck: judged.filter((r) => r.judged!.verdict === 'unresolved' && r.judged!.model === null).length,
      judge: judged.filter((r) => r.judged!.verdict === 'unresolved' && r.judged!.model !== null).length,
    },
    gaps,
    falseFlags: { k: noGap.filter((r) => (r.result?.untranslatable.length ?? 0) > 0).length, of: noGap.length },
  };
}

export function fromNaviMetrics(records: FromNaviRecord[]): FromNaviMetrics {
  const scored = records.filter((r) => r.target === 'en');
  const judged = records.filter((r) => r.judged);
  return {
    n: records.length,
    failed: records.filter((r) => !r.result).length,
    withheld: records.filter((r) => r.result && r.result.translation === undefined).length,
    meanChrf: scored.length > 0 ? scored.reduce((sum, r) => sum + (r.chrf ?? 0), 0) / scored.length : null,
    verdicts: judged.length > 0 ? tally(['same', 'partial', 'different', 'withheld'], judged.map((r) => r.judged!.verdict)) : null,
  };
}

// What a retrieval miss costs: Na'viteri rows split by whether every content lemma of Frommer's
// Na'vi was among the retrieved entries. Probes have no reference and are left out.
export interface CoverageSide {
  n: number;
  validated: Count;
  verdicts: Record<NaviVerdict | 'withheld', number>;
  falseFlags: Count;
}

export function byCoverage(records: ToNaviRecord[]): { covered: CoverageSide; missed: CoverageSide } {
  const side = (rs: ToNaviRecord[]): CoverageSide => ({
    n: rs.length,
    validated: { k: rs.filter((r) => r.result?.status === 'validated').length, of: rs.length },
    verdicts: tally(['same', 'partial', 'different', 'unresolved', 'withheld'], rs.flatMap((r) => (r.judged ? [r.judged.verdict] : []))),
    falseFlags: { k: rs.filter((r) => (r.result?.untranslatable.length ?? 0) > 0).length, of: rs.length },
  });
  const scored = records.filter((r) => r.grounding?.coverage);
  return {
    covered: side(scored.filter((r) => r.grounding!.coverage!.missing.length === 0)),
    missed: side(scored.filter((r) => r.grounding!.coverage!.missing.length > 0)),
  };
}

export interface Recall {
  rows: number;
  // Content words of Frommer's Na'vi, and those whose lemma was retrieved.
  content: Count;
  // Words the rules block names, which need no entry.
  rules: number;
  fullyCovered: Count;
  meanEntries: number;
  maxEntries: number;
  unmatchedKeywords: number;
}

export function recall(groundings: GroundingRecord[]): Recall {
  const covs = groundings.flatMap((g) => (g.coverage ? [g.coverage] : []));
  const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
  const entries = groundings.map((g) => g.entries);
  return {
    rows: groundings.length,
    content: { k: sum(covs.map((c) => c.retrieved)), of: sum(covs.map((c) => c.content)) },
    rules: sum(covs.map((c) => c.rules)),
    fullyCovered: { k: covs.filter((c) => c.missing.length === 0).length, of: covs.length },
    meanEntries: entries.length > 0 ? sum(entries) / entries.length : 0,
    maxEntries: entries.length > 0 ? Math.max(...entries) : 0,
    unmatchedKeywords: sum(groundings.map((g) => g.unmatched.length)),
  };
}

export interface TokenStats {
  // Rows whose generation answered, and so report a prompt size.
  n: number;
  meanPrompt: number | null;
  maxPrompt: number | null;
  // Every translation call's input and output, per row with an answered generation.
  meanPerTranslation: number | null;
  cachedInput: number;
  // Rows whose generation stopped at the output limit.
  outputLimit: number;
}

export function tokenStats(records: RunRecord[]): TokenStats {
  const answered = records.filter((r) => r.tokens.prompt !== null);
  const prompts = answered.map((r) => r.tokens.prompt!);
  const mean = (xs: number[]) => (xs.length > 0 ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);
  return {
    n: answered.length,
    meanPrompt: mean(prompts),
    maxPrompt: prompts.length > 0 ? Math.max(...prompts) : null,
    meanPerTranslation: mean(answered.map((r) => r.tokens.total)),
    cachedInput: records.reduce((a, r) => a + r.tokens.cachedInput, 0),
    outputLimit: records.filter((r) => r.failure?.kind === 'incomplete').length,
  };
}

export interface Latency {
  n: number;
  meanMs: number | null;
  maxMs: number | null;
}

const latencyOf = (times: number[]): Latency =>
  times.length === 0
    ? { n: 0, meanMs: null, maxMs: null }
    : { n: times.length, meanMs: Math.round(times.reduce((a, b) => a + b, 0) / times.length), maxMs: Math.max(...times) };

// Over the answered calls that carry a time; a failed call has none, so timeouts are counted
// by `failed`, not here.
export function latency(records: RunRecord[]): { candidate: Latency; repair: Latency; judge: Latency } {
  const timed = (ids: (ModelIds | null | undefined)[]) => ids.flatMap((m) => (m?.ms == null ? [] : [m.ms]));
  return {
    candidate: latencyOf(timed(records.map((r) => r.model))),
    repair: latencyOf(records.flatMap((r) => (r.direction === 'to_navi' && r.repair?.ms != null ? [r.repair.ms] : []))),
    judge: latencyOf(timed(records.map((r) => r.judged?.model))),
  };
}

// Each group, then `all` over every row.
export function byGroup<R extends RunRecord, M>(records: R[], metrics: (rs: R[]) => M): [string, M][] {
  const groups = [...new Set(records.map((r) => r.group))];
  return [...groups.map((g): [string, M] => [g, metrics(records.filter((r) => r.group === g))]), ['all', metrics(records)]];
}
