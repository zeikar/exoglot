import { describe, expect, it } from 'vitest';
import type { FromNaviResult, ToNaviResult, Untranslatable } from '../core/types.ts';
import type { CaseOutcome, Issue } from '../validate/types.ts';
import { byCoverage, byGroup, fromNaviMetrics, latency, recall, tokenStats, toNaviMetrics, type FromNaviRecord, type ToNaviRecord } from './metrics.ts';

const ids = { requested: 'gpt-5.6-terra', reported: 'gpt-5.6-terra-2026-11-01', ms: 1000 };
const tokens = (prompt: number | null, total = 0, cachedInput = 0) => ({ prompt, cachedInput, total, calls: prompt === null ? 0 : 1 });
const failure = { kind: 'rate_limit', message: 'still limited after 3 retries' };
const issue = (code: Issue['code']): Issue => ({ code, unit: 0, message: code });
const flag = (concept: string): Untranslatable => ({ concept, reason: 'no word' });

const common = { direction: 'to_navi' as const, warnings: [], breakdown: [], glossLanguage: 'en' };
const sentence = (caseCheck: CaseOutcome, errors: Issue[] = [], untranslatable: Untranslatable[] = []): ToNaviResult =>
  errors.length === 0
    ? { ...common, status: 'validated', caseCheck, sentence: 's', errors: [], untranslatable }
    : { ...common, status: 'unvalidated', caseCheck, sentence: 's', errors, untranslatable };
const draft = (errors: Issue[], untranslatable: Untranslatable[] = []): ToNaviResult => ({
  ...common,
  status: 'unvalidated',
  caseCheck: 'unchecked',
  draft: 'd',
  errors,
  untranslatable,
});

function toNavi(id: string, group: string, result: ToNaviResult | null, extra: Partial<ToNaviRecord> = {}): ToNaviRecord {
  return {
    id,
    group,
    input: 'text',
    reference: null,
    model: result ? ids : { ...ids, reported: null, ms: null },
    failure: result ? null : failure,
    direction: 'to_navi',
    result,
    expectGap: false,
    gapTerms: [],
    judged: null,
    grounding: null,
    tokens: tokens(result ? 100 : null, result ? 150 : 0),
    ...extra,
  };
}
const verdict = (v: NonNullable<ToNaviRecord['judged']>['verdict']) => ({
  judged: { verdict: v, reason: 'r', model: v === 'withheld' || v === 'unresolved' ? null : ids },
});

const scored: ToNaviRecord[] = [
  toNavi('h1', 'heldout', sentence('passed'), verdict('same')),
  toNavi('h2', 'heldout', sentence('failed', [issue('case_agreement')]), verdict('partial')),
  toNavi('r1', 'recent', draft([issue('unknown_word'), issue('unknown_word')]), verdict('unresolved')),
  toNavi('r2', 'recent', null, verdict('withheld')),
];

const gap = (terms: string[]) => ({ expectGap: true, gapTerms: terms });
const probes: ToNaviRecord[] = [
  toNavi('p1', 'en', sentence('unchecked', [], [flag(`Wi${String.fromCodePoint(0x2011)}Fi network`)]), gap(['wi-fi'])),
  toNavi('p2', 'en', sentence('unchecked', [], [flag('router')]), gap(['wi-fi'])),
  toNavi('p3', 'ko', sentence('passed'), gap(['비밀번호'])),
  toNavi('p4', 'ko', draft([issue('unknown_word')], [flag('비밀번호')]), gap(['비밀번호'])),
  toNavi('p5', 'ko', sentence('passed', [], [flag('friend')])),
  toNavi('p6', 'ko', null),
];

describe('human to Na\'vi', () => {
  it('counts pass rate, categories, case outcomes and verdicts, keeping failures in n', () => {
    const m = toNaviMetrics(scored);
    expect(m).toMatchObject({
      n: 4,
      failed: 1,
      drafts: 1,
      validated: { k: 1, of: 4 },
      // A row counts once per code, however many words carry it.
      categories: { case_agreement: 1, unknown_word: 1, call_failed: 1 },
      caseOutcomes: { passed: 1, failed: 1, unchecked: 1 },
      caseAgreement: { k: 1, of: 2 },
      verdicts: { same: 1, partial: 1, different: 0, unresolved: 1, withheld: 1 },
      falseFlags: { k: 0, of: 4 },
    });
  });

  it('splits gap handling into its outcomes and counts false flags over every no-gap row', () => {
    const m = toNaviMetrics(probes);
    expect(m.gaps).toEqual({ expected: 4, correct: 1, otherFlag: 1, notFlagged: 1, invented: 1, noOutput: 0 });
    expect(m.falseFlags).toEqual({ k: 1, of: 2 });
    expect(m.verdicts).toBeNull();
  });

  it('counts a no_words draft under noOutput even when its flag names the gap', () => {
    const empty = toNavi('p7', 'en', draft([issue('no_words')], [flag('Wi-Fi')]), gap(['wi-fi']));
    expect(toNaviMetrics([empty]).gaps).toMatchObject({ expected: 1, correct: 0, noOutput: 1 });
  });

  it('separates the judge\'s own unresolved from the pre-check\'s', () => {
    const byJudge = toNavi('r3', 'recent', sentence('passed'), { judged: { verdict: 'unresolved', reason: 'r', model: ids } });
    expect(toNaviMetrics([...scored, byJudge]).unresolvedBy).toEqual({ preCheck: 1, judge: 1 });
  });

  it('reports each group and then all rows', () => {
    const groups = byGroup(scored, toNaviMetrics);
    expect(groups.map(([g, m]) => [g, m.n])).toEqual([
      ['heldout', 2],
      ['recent', 2],
      ['all', 4],
    ]);
  });
});

const fromCommon = { direction: 'from_navi' as const, caseCheck: 'passed' as const, warnings: [], untranslatable: [], breakdown: [], glossLanguage: 'en' };
const translated: FromNaviResult = { ...fromCommon, status: 'validated', translation: 't', errors: [], unverifiedInput: [] };
const withheld: FromNaviResult = {
  ...fromCommon,
  status: 'unvalidated',
  errors: [{ code: 'placeholder', unit: 1, message: 'lost' }],
  unverifiedInput: [{ unit: 1, text: 'zorkanit', at: null }],
};

function fromNavi(id: string, target: 'en' | 'ko', result: FromNaviResult | null, extra: Partial<FromNaviRecord>): FromNaviRecord {
  return {
    id,
    group: 'heldout',
    input: 'navi',
    reference: 'English',
    model: result ? ids : { ...ids, reported: null, ms: null },
    failure: result ? null : failure,
    direction: 'from_navi',
    target,
    result,
    chrf: null,
    judged: null,
    tokens: tokens(result ? 100 : null, result ? 150 : 0),
    ...extra,
  };
}

describe("Na'vi to human", () => {
  it('scores withheld and failed English rows chrF 0', () => {
    const m = fromNaviMetrics([
      fromNavi('e1', 'en', translated, { chrf: 80 }),
      fromNavi('e2', 'en', withheld, { chrf: 0 }),
      fromNavi('e3', 'en', null, { chrf: 0 }),
    ]);
    expect(m).toEqual({ n: 3, failed: 1, withheld: 1, meanChrf: 80 / 3, verdicts: null });
  });

  it('gives withheld and failed Korean rows the verdict withheld', () => {
    const w = { verdict: 'withheld' as const, reason: 'no translation', model: null };
    const m = fromNaviMetrics([
      fromNavi('k1', 'ko', translated, { judged: { verdict: 'same', reason: 'r', model: ids } }),
      fromNavi('k2', 'ko', withheld, { judged: w }),
      fromNavi('k3', 'ko', null, { judged: w }),
    ]);
    expect(m).toEqual({ n: 3, failed: 1, withheld: 1, meanChrf: null, verdicts: { same: 1, partial: 0, different: 0, withheld: 2 } });
  });
});

describe('latency', () => {
  it('averages the timed candidate and judge calls, leaving out failed and untimed ones', () => {
    const slow = { ...ids, ms: 3000 };
    const records = [
      toNavi('a', 'heldout', sentence('passed'), { model: slow, judged: { verdict: 'same', reason: 'r', model: { ...ids, ms: 500 } } }),
      toNavi('b', 'heldout', sentence('passed'), { model: ids, judged: { verdict: 'unresolved', reason: 'r', model: null } }),
      toNavi('c', 'heldout', sentence('passed'), { model: { ...ids, ms: null } }),
      toNavi('d', 'heldout', null),
    ];
    expect(latency(records)).toEqual({
      candidate: { n: 2, meanMs: 2000, maxMs: 3000 },
      repair: { n: 0, meanMs: null, maxMs: null },
      judge: { n: 1, meanMs: 500, maxMs: 500 },
    });
  });
});

describe('grounded measures', () => {
  const grounding = (missing: string[], entries = 10, unmatched: string[] = []) => ({
    grounding: { keywords: ['k'], unmatched, entries, coverage: { rules: 1, content: 3, retrieved: 3 - missing.length, missing } },
  });

  it('splits verdicts and false flags by whether retrieval covered the reference lemmas', () => {
    const records = [
      toNavi('a', 'heldout', sentence('passed'), { ...verdict('same'), ...grounding([]) }),
      toNavi('b', 'heldout', sentence('passed', [], [flag('x')]), { ...verdict('partial'), ...grounding(['kame']) }),
      toNavi('c', 'heldout', null, { ...verdict('withheld'), ...grounding(['kame', 'tute']) }),
      toNavi('p', 'ko', sentence('passed', [], [flag('x')])),
    ];
    const { covered, missed } = byCoverage(records);
    expect(covered).toEqual({
      n: 1,
      validated: { k: 1, of: 1 },
      verdicts: { same: 1, partial: 0, different: 0, unresolved: 0, withheld: 0 },
      falseFlags: { k: 0, of: 1 },
    });
    expect(missed).toMatchObject({ n: 2, validated: { k: 1, of: 2 }, falseFlags: { k: 1, of: 2 } });
    expect(missed.verdicts).toMatchObject({ partial: 1, withheld: 1 });
  });

  it('sums recall over the rows that have a reference', () => {
    const r = recall([grounding([], 8).grounding, grounding(['kame'], 12, ['wifi']).grounding, { keywords: [], unmatched: [], entries: 4, coverage: null }]);
    expect(r).toEqual({
      rows: 3,
      content: { k: 5, of: 6 },
      rules: 2,
      fullyCovered: { k: 1, of: 2 },
      meanEntries: 8,
      maxEntries: 12,
      unmatchedKeywords: 1,
    });
  });

  it('takes prompt sizes from answered generations and counts output-limit failures', () => {
    const records = [
      toNavi('a', 'heldout', sentence('passed'), { tokens: tokens(2000, 2800, 1500) }),
      toNavi('b', 'heldout', sentence('passed'), { tokens: tokens(3000, 3600, 1500) }),
      toNavi('c', 'heldout', null, { failure: { kind: 'incomplete', message: 'max_output_tokens' } }),
    ];
    expect(tokenStats(records)).toEqual({ n: 2, meanPrompt: 2500, maxPrompt: 3000, meanPerTranslation: 3200, cachedInput: 3000, outputLimit: 1 });
  });
});
