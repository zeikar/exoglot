// A fake seam and recorded Reykunyu analyses: nothing reaches the network.
import { describe, expect, it } from 'vitest';
import { LlmError, type GenerateRequest } from '../core/llm.ts';
import type { Translation } from '../core/schema.ts';
import { englishKeywords } from '../lang/en.ts';
import { diskCache } from '../morphology/cache.ts';
import { ReykunyuMorphology } from '../morphology/reykunyu.ts';
import type { Answer, TimedSeam } from './budget.ts';
import type { NaviteriRow } from './dataset.ts';
import { repairStats, type FromNaviRecord, type ToNaviRecord } from './metrics.ts';
import type { Morphology } from '../morphology/types.ts';
import { runReport } from './report.ts';
import { hasUsableResult, rejudge, workRow, type Row, type RunSpec } from './run.ts';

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

// Every human to Na'vi row asks for keywords first: answered with the text's English words, at no
// cost and with no time, and not listed among a seam's calls.
function keywordAnswer<T>(r: GenerateRequest<T>): Answer<T> {
  const words = englishKeywords(r.content.replace(/^Text:\n/, '')).map((k) => k.word);
  return { output: r.schema.parse({ keywords: words }), model: r.model, usage: { uncachedInput: 0, cachedRead: 0, cacheWrite: 0, output: 0 }, ms: 0 };
}

// Answers the translation schema with `translation` (or throws it), and the judges with
// `verdict`; each answer reports a model id and a time of its own kind.
function fakeSeam(translation: Translation | LlmError, verdict = 'same') {
  const calls: string[] = [];
  const seam: TimedSeam = async <T,>(r: GenerateRequest<T>): Promise<Answer<T>> => {
    if (r.schemaName === 'keywords') return keywordAnswer(r);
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

describe('a run that measured nothing', () => {
  const down: Morphology = { analyze: async () => ({ ok: false, failure: { reason: 'timeout', detail: 'stubbed' } }) };
  const run = (row: Row, s: RunSpec, translation: Translation | LlmError = seeYou) => workRow(row, fakeSeam(translation).seam, s);
  const navi = () => naviteri('oel ngati kameie', 'I see you.');

  it('is not publishable when every call failed', async () => {
    expect(hasUsableResult([await run(navi(), spec('to_navi'), timeout())])).toBe(false);
    expect(hasUsableResult([])).toBe(false);
  });

  it('is not publishable in a Reykunyu outage, where every row is validation_unavailable and withheld', async () => {
    const records = [await run(navi(), { ...spec('to_navi'), morphology: down })];
    expect(records[0]!.result).toMatchObject({ status: 'validation_unavailable' });
    expect(hasUsableResult(records)).toBe(false);
    expect(hasUsableResult([await run(probe, { ...spec('to_navi'), morphology: down })])).toBe(false);
  });

  it('is not publishable in a judge outage, where every verdict is withheld', async () => {
    const judgeDown: TimedSeam = async (r) => {
      if (r.schemaName === 'navi_verdict') throw timeout();
      return fakeSeam(seeYou).seam(r);
    };
    const record = (await workRow(navi(), judgeDown, spec('to_navi'))) as ToNaviRecord;
    expect(record.judged).toMatchObject({ verdict: 'withheld' });
    expect(hasUsableResult([record])).toBe(false);
    // Pre-check verdicts alone do not carry the outage; they stand when no judge call was needed.
    const preCheck = { ...record, judged: { verdict: 'unresolved' as const, reason: '"x" has no exact parse', model: null } };
    expect(hasUsableResult([preCheck, record])).toBe(false);
    expect(hasUsableResult([preCheck])).toBe(true);
    expect(hasUsableResult([preCheck, await run(navi(), spec('to_navi'))])).toBe(true);
  });

  it('applies the same rule to the Korean judge', async () => {
    const judgeDown: TimedSeam = async (r) => {
      if (r.schemaName === 'korean_verdict') throw timeout();
      return fakeSeam({ ...seeYou, sentence: '나는 너를 본다' }).seam(r);
    };
    const record = await workRow(naviteri('oel ngati kameie', 'I see you.'), judgeDown, spec('from_navi', 'ko'));
    expect(record.judged).toMatchObject({ verdict: 'withheld' });
    expect(hasUsableResult([record])).toBe(false);
  });

  it('is publishable with a validated row and a verdict, and from Na\'vi with a translation', async () => {
    expect(hasUsableResult([await run(navi(), spec('to_navi'))])).toBe(true);
    const en = await run(naviteri('oel ngati kameie', 'I see you.'), spec('from_navi'), { ...seeYou, sentence: 'I see you.' });
    expect(hasUsableResult([en])).toBe(true);
  });
});

describe('rejudging a saved run', () => {
  const down: Morphology = { analyze: async () => ({ ok: false, failure: { reason: 'timeout', detail: 'stubbed' } }) };

  it('stops instead of withholding when the dictionary cannot analyze a saved candidate', async () => {
    const saved = (await workRow(naviteri('oel ngati kameie', 'I see you.'), fakeSeam(seeYou).seam, spec('to_navi'))) as ToNaviRecord;
    await expect(rejudge(saved, fakeSeam(seeYou).seam, down)).rejects.toThrow(/rescore stopped/);
  });

  it('stops instead of withholding when a judge call fails', async () => {
    const saved = (await workRow(naviteri('oel ngati kameie', 'I see you.'), fakeSeam(seeYou).seam, spec('to_navi'))) as ToNaviRecord;
    const judgeDown: TimedSeam = async () => {
      throw timeout();
    };
    await expect(rejudge(saved, judgeDown, morphology)).rejects.toThrow(/rescore stopped/);
  });

  it('judges the saved candidate again with a working dictionary', async () => {
    const saved = (await workRow(naviteri('oel ngati kameie', 'I see you.'), fakeSeam(seeYou).seam, spec('to_navi'))) as ToNaviRecord;
    expect((await rejudge(saved, fakeSeam(seeYou, 'partial').seam, morphology)).judged).toMatchObject({ verdict: 'partial' });
  });
});

describe('a run-wide provider failure', () => {
  it('ends the run instead of becoming a failure record', async () => {
    const { seam } = fakeSeam(new LlmError('auth', 'Incorrect API key'));
    await expect(workRow(naviteri('oel ngati kameie', 'I see you.'), seam, spec('to_navi'))).rejects.toMatchObject({ kind: 'auth' });
  });
});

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
    expect(record.tokens).toEqual({ prompt: 100, cachedInput: 60, total: 107, calls: 2 });
  });

  it('keeps the grounding of a row whose generation failed, with no prompt size', async () => {
    const { seam } = fakeSeam(timeout());
    const record = (await workRow(probe, seam, spec('to_navi'))) as ToNaviRecord;
    expect(record.grounding).toMatchObject({ keywords: ['see'], coverage: null });
    expect(record.tokens).toEqual({ prompt: null, cachedInput: 0, total: 0, calls: 1 });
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
    expect(calls).toEqual(['translation', 'translation']);
    expect(record.judged).toMatchObject({ verdict: 'unresolved', model: null });
  });

  it('records a repair with the first answer and its own time, and counts its tokens', async () => {
    const answers: Translation[] = [{ sentence: 'zorkanit', tokens: [], untranslatable: [] }, seeYou];
    const seam: TimedSeam = async <T,>(r: GenerateRequest<T>): Promise<Answer<T>> =>
      r.schemaName === 'keywords'
        ? keywordAnswer(r)
        : {
            output: r.schema.parse(answers.shift()),
            model: r.model,
            usage: { uncachedInput: 40, cachedRead: 60, cacheWrite: 0, output: 7 },
            ms: answers.length === 1 ? GEN_MS : GEN_MS * 2,
          };
    const record = (await workRow(probe, seam, spec('to_navi'))) as ToNaviRecord;
    expect(record.result).toMatchObject({ status: 'validated' });
    expect(record.repair).toMatchObject({ outcome: 'used', first: { draft: 'zorkanit' }, ms: GEN_MS * 2 });
    expect(record.model.ms).toBe(GEN_MS);
    expect(record.tokens).toEqual({ prompt: 100, cachedInput: 120, total: 214, calls: 3 });
    expect(repairStats([record])).toEqual({ asked: 1, used: 1, failed: 0, validatedFirst: 0, validated: 1 });
  });

  it('counts a repair that failed, and reads a record saved before repairs existed', async () => {
    const { seam } = fakeSeam(seeYou);
    const { repair: _, ...old } = (await workRow(probe, seam, spec('to_navi'))) as ToNaviRecord;
    const wrong = { ...old.result!, status: 'unvalidated' } as NonNullable<ToNaviRecord['result']>;
    const failed: ToNaviRecord = { ...old, repair: { first: wrong, outcome: 'timeout', ms: null }, result: wrong };
    expect(repairStats([old, failed])).toEqual({ asked: 1, used: 0, failed: 1, validatedFirst: 1, validated: 1 });
    // A validated answer is sent back too, for what it left out.
    const filled: ToNaviRecord = { ...old, repair: { first: old.result!, outcome: 'used', ms: 1 } };
    expect(repairStats([filled])).toEqual({ asked: 1, used: 1, failed: 0, validatedFirst: 1, validated: 1 });
    expect(runReport([old], 'to_navi', 'en').lines.join('\n')).not.toContain('Repair:');
    expect(runReport([old, failed], 'to_navi', 'en').lines.join('\n')).toContain('Repair: 1 first answers sent back, 0 second answers used, 1 not checked or failed');
  });

  it('withholds the verdict when the judge call itself fails', async () => {
    const calls: string[] = [];
    const seam: TimedSeam = async <T,>(r: GenerateRequest<T>): Promise<Answer<T>> => {
      if (r.schemaName === 'keywords') return keywordAnswer(r);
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
      output: r.schema.parse(r.schemaName === 'keywords' ? { keywords: ['see'] } : seeYou),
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
    const evalFile = new URL('../../test/fixtures/reykunyu/eval.json', import.meta.url);
    const recorded = new ReykunyuMorphology(diskCache(evalFile, null).source);
    const row = naviteri("Polpxaya 'itu lu ngar?", 'How many children do you have?');
    const record = (await workRow(row, seam, { ...spec('from_navi', 'ko'), morphology: recorded })) as FromNaviRecord;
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

describe('rescoring a saved run', () => {
  it('judges the saved candidate again with no generation, replacing only the verdict', async () => {
    const saved = (await workRow(naviteri('oel ngati kameie', 'I see you.'), fakeSeam(seeYou, 'partial').seam, spec('to_navi'))) as ToNaviRecord;
    expect(saved.judged).toMatchObject({ verdict: 'partial' });
    const { seam, calls } = fakeSeam(new LlmError('schema', 'no generation may be made'), 'same');
    const again = await rejudge(saved, seam, morphology);
    expect(calls).toEqual(['navi_verdict']);
    expect(again.judged).toEqual({ verdict: 'same', reason: 'stubbed', model: { requested: MODEL, reported: `${MODEL}-judge`, ms: JUDGE_MS } });
    expect({ ...again, judged: null }).toEqual({ ...saved, judged: null });
  });

  it('puts a name written by its sound to the judge as the name it is', async () => {
    const saved = (await workRow(naviteri('oel ngati kameie', 'I see New York.'), fakeSeam(seeYou).seam, spec('to_navi'))) as ToNaviRecord;
    const result = saved.result!;
    const reading = { ...result.breakdown![1]!.reading!, root: 'Nu Yorkì', pos: 'n:pr', gloss: 'New York', status: 'name' as const };
    const breakdown = result.breakdown!.map((c, i) => (i === 1 ? { ...c, surface: 'Nu Yorkìt', reading } : c));
    const named = { ...saved, result: { ...result, sentence: 'oel Nu Yorkìt kameie', breakdown } as typeof result };
    const stranger: Morphology = {
      analyze: async () => {
        const analysis = await morphology.analyze('oel ngati kameie');
        if (!analysis.ok) return analysis;
        const [oel, , kameie] = analysis.units;
        return { ok: true, units: [oel!, ...['Nu', 'Yorkìt'].map((w) => ({ tokens: [w], kind: 'word' as const, respelled: null, parses: [] })), kameie!] };
      },
    };
    let asked = '';
    const seam: TimedSeam = async (r) => {
      asked = r.content;
      return fakeSeam(seeYou).seam(r);
    };
    expect((await rejudge(named, seam, stranger)).judged).toMatchObject({ verdict: 'same' });
    expect(asked).toContain('2. Nu Yorkì (n:pr) "New York"; role: patientive');
  });

  it('leaves a probe as it was and withholds a failed candidate without asking the judge', async () => {
    const { seam, calls } = fakeSeam(seeYou);
    const p = (await workRow(probe, seam, spec('to_navi'))) as ToNaviRecord;
    expect(await rejudge(p, seam, morphology)).toBe(p);
    const failed = (await workRow(naviteri('oel ngati kameie', 'I see you.'), fakeSeam(timeout()).seam, spec('to_navi'))) as ToNaviRecord;
    calls.length = 0;
    expect((await rejudge(failed, seam, morphology)).judged).toMatchObject({ verdict: 'withheld', model: null });
    expect(calls).toEqual([]);
  });
});
