// A fake seam and recorded Reykunyu analyses: nothing reaches the network.
import { describe, expect, it } from 'vitest';
import { LlmError, type GenerateRequest } from '../core/llm';
import type { Translation } from '../core/schema';
import { diskCache } from '../morphology/cache';
import { ReykunyuMorphology } from '../morphology/reykunyu';
import type { Answer, TimedSeam } from './budget';
import type { NaviteriRow } from './dataset';
import type { FromNaviRecord, ToNaviRecord } from './metrics';
import { workRow, type Row, type RunSpec } from './run';

const casesFile = new URL('../../test/fixtures/reykunyu/cases.json', import.meta.url);
const morphology = new ReykunyuMorphology(diskCache(casesFile, null).source);

const MODEL = 'gpt-5.6-terra';
const GEN_MS = 1200;
const JUDGE_MS = 300;

const naviteri = (navi: string, en: string): Row => {
  const data: NaviteriRow = {
    id: 'heldout-001',
    post_url: 'https://naviteri.org/2011/01/example/',
    post_date: '2011-01-01',
    navi,
    en,
    dialect: 'forest',
    split: 'heldout',
    attribution: 'test',
  };
  return { kind: 'naviteri', id: data.id, group: data.split, data };
};
const probe: Row = {
  kind: 'probe',
  id: 'probe-001',
  group: 'en',
  data: { id: 'probe-001', lang: 'en', text: 'I see you.', expect_gap: true, gap_terms: ['wifi'] },
};

const seeYou: Translation = {
  sentence: 'oel ngati kameie',
  tokens: [
    { surface: 'oel', lemma: 'oe', pos: 'pn', intended_affixes: ['-l'] },
    { surface: 'ngati', lemma: 'nga', pos: 'pn', intended_affixes: ['-ti'] },
    { surface: 'kameie', lemma: 'kame', pos: 'v:tr', intended_affixes: ['‹ei›'] },
  ],
  untranslatable: [],
};

// Answers the translation schema with `translation` (or throws it), and the judges with
// `verdict`; each answer reports a model id and a time of its own kind.
function fakeSeam(translation: Translation | LlmError, verdict = 'same') {
  const calls: string[] = [];
  const seam: TimedSeam = async <T,>(r: GenerateRequest<T>): Promise<Answer<T>> => {
    calls.push(r.schemaName);
    const usage = { uncachedInput: 40, cachedRead: 60, cacheWrite: 0, output: 7 };
    if (r.schemaName === 'translation') {
      if (translation instanceof LlmError) throw translation;
      return { output: r.schema.parse(translation), model: `${r.model}-gen`, usage, ms: GEN_MS };
    }
    return { output: r.schema.parse({ verdict, reason: 'stubbed' }), model: `${r.model}-judge`, usage, ms: JUDGE_MS };
  };
  return { seam, calls };
}

const spec = (direction: RunSpec['direction'], target: RunSpec['target'] = 'en'): RunSpec => ({ direction, target, model: MODEL, morphology, references: morphology });
const timeout = () => new LlmError('timeout', 'no response within 45000 ms');

describe("human to Na'vi rows", () => {
  it('pairs the candidate with the generation call and the verdict with the judge call', async () => {
    const { seam, calls } = fakeSeam(seeYou, 'same');
    const record = (await workRow(naviteri('oel ngati kameie', 'I see you.'), seam, spec('to_navi'))) as ToNaviRecord;
    expect(calls).toEqual(['translation', 'navi_verdict']);
    expect(record.model).toEqual({ requested: MODEL, reported: `${MODEL}-gen`, ms: GEN_MS });
    expect(record.judged).toEqual({ verdict: 'same', reason: 'stubbed', model: { requested: MODEL, reported: `${MODEL}-judge`, ms: JUDGE_MS } });
    expect(record).toMatchObject({ input: 'I see you.', reference: 'I see you.', failure: null, expectGap: false });
    expect(record.result).toMatchObject({ status: 'validated', sentence: 'oel ngati kameie' });
  });

  it('records what retrieval found against the reference, and the translation\'s tokens without the judge\'s', async () => {
    const { seam } = fakeSeam(seeYou, 'same');
    const record = (await workRow(naviteri('oel ngati kameie', 'I see you, smartphone.'), seam, spec('to_navi'))) as ToNaviRecord;
    expect(record.grounding).toMatchObject({
      keywords: ['see', 'smartphone'],
      unmatched: ['smartphone'],
      coverage: { rules: 2, content: 1, retrieved: 1, missing: [] },
    });
    expect(record.grounding!.entries).toBeGreaterThan(0);
    expect(record.tokens).toEqual({ prompt: 100, cachedInput: 60, total: 107, calls: 1 });
  });

  it('keeps the grounding of a row whose generation failed, with no prompt size', async () => {
    const { seam } = fakeSeam(timeout());
    const record = (await workRow(probe, seam, spec('to_navi'))) as ToNaviRecord;
    expect(record.grounding).toMatchObject({ keywords: ['see'], coverage: null });
    expect(record.tokens).toEqual({ prompt: null, cachedInput: 0, total: 0, calls: 0 });
  });

  it('withholds the verdict of a failed call without asking the judge', async () => {
    const { seam, calls } = fakeSeam(timeout());
    const record = (await workRow(naviteri('oel ngati kameie', 'I see you.'), seam, spec('to_navi'))) as ToNaviRecord;
    expect(calls).toEqual(['translation']);
    expect(record).toMatchObject({
      result: null,
      failure: { kind: 'timeout' },
      model: { requested: MODEL, reported: null, ms: null },
      judged: { verdict: 'withheld', model: null },
    });
  });

  it('calls a draft unresolved without asking the judge', async () => {
    const { seam, calls } = fakeSeam({ sentence: 'zorkanit', tokens: [], untranslatable: [] });
    const record = (await workRow(naviteri('oel ngati kameie', 'I see you.'), seam, spec('to_navi'))) as ToNaviRecord;
    expect(calls).toEqual(['translation']);
    expect(record.judged).toMatchObject({ verdict: 'unresolved', model: null });
  });

  it('withholds the verdict when the judge call itself fails', async () => {
    const calls: string[] = [];
    const seam: TimedSeam = async <T,>(r: GenerateRequest<T>): Promise<Answer<T>> => {
      calls.push(r.schemaName);
      if (r.schemaName !== 'translation') throw timeout();
      const usage = { uncachedInput: 0, cachedRead: 0, cacheWrite: 0, output: 0 };
      return { output: r.schema.parse(seeYou), model: MODEL, usage, ms: GEN_MS };
    };
    const record = (await workRow(naviteri('oel ngati kameie', 'I see you.'), seam, spec('to_navi'))) as ToNaviRecord;
    expect(calls).toEqual(['translation', 'navi_verdict']);
    expect(record.judged).toMatchObject({ verdict: 'withheld', reason: expect.stringContaining('the judge call failed: timeout'), model: null });
    expect(record.model.ms).toBe(GEN_MS);
  });

  it('does not judge a probe, and carries its gap terms', async () => {
    const { seam, calls } = fakeSeam(seeYou);
    const record = (await workRow(probe, seam, spec('to_navi'))) as ToNaviRecord;
    expect(calls).toEqual(['translation']);
    expect(record).toMatchObject({ reference: null, judged: null, expectGap: true, gapTerms: ['wifi'] });
  });

  it('stops the run on a reported model that is not the requested one', async () => {
    const seam: TimedSeam = async <T,>(r: GenerateRequest<T>): Promise<Answer<T>> => ({
      output: r.schema.parse(seeYou),
      model: 'gpt-5.6-luna',
      usage: { uncachedInput: 0, cachedRead: 0, cacheWrite: 0, output: 0 },
      ms: 1,
    });
    await expect(workRow(probe, seam, spec('to_navi'))).rejects.toThrow('the API reported gpt-5.6-luna');
  });
});

describe("Na'vi to human rows", () => {
  const korean = { sentence: '당신이 보여요.', tokens: [], untranslatable: [] };

  it('judges a Korean translation and pairs the verdict with the judge call', async () => {
    const { seam, calls } = fakeSeam(korean, 'partial');
    const record = (await workRow(naviteri('oel ngati kameie', 'I see you.'), seam, spec('from_navi', 'ko'))) as FromNaviRecord;
    expect(calls).toEqual(['translation', 'korean_verdict']);
    expect(record.model).toEqual({ requested: MODEL, reported: `${MODEL}-gen`, ms: GEN_MS });
    expect(record.judged).toEqual({ verdict: 'partial', reason: 'stubbed', model: { requested: MODEL, reported: `${MODEL}-judge`, ms: JUDGE_MS } });
    expect(record.chrf).toBeNull();
  });

  it('withholds the Korean verdict of a withheld translation without asking the judge', async () => {
    // The model drops the placeholder standing for the unknown word, so the translation is withheld.
    const { seam, calls } = fakeSeam(korean);
    const record = (await workRow(naviteri('zorkanit', 'Something.'), seam, spec('from_navi', 'ko'))) as FromNaviRecord;
    expect(calls).toEqual(['translation']);
    expect(record.result).toMatchObject({ status: 'unvalidated' });
    expect(record.result).not.toHaveProperty('translation');
    expect(record.judged).toEqual({ verdict: 'withheld', reason: 'the translation was withheld', model: null });
  });

  it('withholds the Korean verdict of a failed call', async () => {
    const { seam, calls } = fakeSeam(timeout());
    const record = (await workRow(naviteri('oel ngati kameie', 'I see you.'), seam, spec('from_navi', 'ko'))) as FromNaviRecord;
    expect(calls).toEqual(['translation']);
    expect(record.judged).toEqual({ verdict: 'withheld', reason: 'the translation call failed', model: null });
  });

  it('scores English with chrF, and a failed call 0', async () => {
    const answered = await workRow(naviteri('oel ngati kameie', 'I see you.'), fakeSeam({ ...korean, sentence: 'I see you.' }).seam, spec('from_navi'));
    expect((answered as FromNaviRecord).chrf).toBe(100);
    const failed = await workRow(naviteri('oel ngati kameie', 'I see you.'), fakeSeam(timeout()).seam, spec('from_navi'));
    expect(failed).toMatchObject({ chrf: 0, judged: null, failure: { kind: 'timeout' } });
  });

  it('refuses a probe', async () => {
    await expect(workRow(probe, fakeSeam(seeYou).seam, spec('from_navi'))).rejects.toThrow("probes run human to Na'vi only");
  });
});
