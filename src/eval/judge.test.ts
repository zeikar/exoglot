// Analyses replay from recorded fixtures and the model is a fake: nothing reaches the network.
import { describe, expect, it } from 'vitest';
import type { GenerateRequest, Generation } from '../core/llm.ts';
import { diskCache } from '../morphology/cache.ts';
import { ReykunyuMorphology } from '../morphology/reykunyu.ts';
import { validate } from '../validate/index.ts';
import type { Seam } from './budget.ts';
import { JUDGE_MODEL, judgeKorean, judgeNavi, NAVI_PREFIX } from './judge.ts';

const casesFile = new URL('../../test/fixtures/reykunyu/cases.json', import.meta.url);
const replay = new ReykunyuMorphology(diskCache(casesFile, null).source);

async function parsed(sentence: string) {
  const result = await validate(replay, sentence);
  if (!result.ok) throw new Error(result.failure.detail);
  return result;
}

function fakeJudge(verdict: string) {
  const calls: GenerateRequest<unknown>[] = [];
  const seam: Seam = async <T,>(r: GenerateRequest<T>): Promise<Generation<T>> => {
    calls.push(r);
    return {
      output: r.schema.parse({ verdict, reason: 'stubbed' }),
      model: `${r.model}-2026-11-01`,
      usage: { uncachedInput: 0, cachedRead: 0, cacheWrite: 0, output: 0 },
    };
  };
  return { seam, calls };
}

describe('the Na\'vi judge', () => {
  it('is shown the parse of each word unit, without the punctuation unit', async () => {
    const { seam, calls } = fakeJudge('same');
    const verdict = await judgeNavi('I see you.', await parsed('oel ngati kameie !'), seam);
    expect(verdict).toEqual({
      verdict: 'same',
      reason: 'stubbed',
      model: { requested: JUDGE_MODEL, reported: `${JUDGE_MODEL}-2026-11-01` },
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ model: JUDGE_MODEL, prefix: NAVI_PREFIX });
    const content = calls[0]!.content;
    expect(content).toContain('Reference (English):\nI see you.');
    const words = content.split('word by word:\n')[1]!.split('\n');
    expect(words).toEqual([
      expect.stringMatching(/^1\. oe \(pn\) "I, me"; role: agentive, the doer.*; number: singular; affixes: -l /),
      expect.stringMatching(/^2\. nga \(pn\) "you"; role: patientive, the thing acted on; number: singular; affixes: -t /),
      expect.stringMatching(/^3\. kame \(v:tr\) .*; affixes: ‹ei› \(positive affect\)$/),
    ]);
    expect(content).not.toContain('!');
    // The judge reads the analysis, not the Na'vi.
    expect(content).not.toContain('oel');
  });

  it('lists every reading of an ambiguous unit', async () => {
    const { seam, calls } = fakeJudge('unresolved');
    const verdict = await judgeNavi('He hangs.', await parsed('Po kur.'), seam);
    expect(verdict.verdict).toBe('unresolved');
    expect(calls[0]!.content).toMatch(/2\. 2 readings:\n {3}a\) kur \(v:in\) "hang"\n {3}b\) kxu \(n\) "harm"; role: dative/);
  });

  it('limits unresolved to readings that fit the sentence', () => {
    expect(NAVI_PREFIX).toMatch(/fits? the sentence's grammar/);
    expect(NAVI_PREFIX).toMatch(/rules out/);
  });

  it('is told that a doubled negation is one negation', () => {
    expect(NAVI_PREFIX).toMatch(/kawtu "no one".* goes with ke "not".*one negation, never a positive/);
  });

  it('calls a candidate with an unparsed word unresolved without asking the judge', async () => {
    const { seam, calls } = fakeJudge('same');
    const verdict = await judgeNavi('Something.', await parsed('zorkanit'), seam);
    expect(verdict).toEqual({ verdict: 'unresolved', reason: '"zorkanit" has no exact parse', model: null });
    expect(calls).toEqual([]);
  });

  it('calls a correction-only form unresolved too', async () => {
    const { seam, calls } = fakeJudge('same');
    expect((await judgeNavi('I see.', await parsed('kaeiyme'), seam)).verdict).toBe('unresolved');
    expect(calls).toEqual([]);
  });
});

describe('the Korean judge', () => {
  it('compares the Korean with the English reference and reports the model', async () => {
    const { seam, calls } = fakeJudge('partial');
    const verdict = await judgeKorean('I see you.', '당신이 보여요.', seam);
    expect(verdict).toEqual({ verdict: 'partial', reason: 'stubbed', model: { requested: JUDGE_MODEL, reported: `${JUDGE_MODEL}-2026-11-01` } });
    expect(calls[0]!.content).toBe('English reference:\nI see you.\n\nKorean translation:\n당신이 보여요.');
  });
});
