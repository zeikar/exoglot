// Calibration: Frommer's own train sentences must validate with zero errors. Held-out and
// recent rows are never run here; their false rejections are measured by the eval, not tuned on.
import { describe, expect, it } from 'vitest';
import { loadNaviteri } from '../eval/dataset.ts';
import { diskCache } from '../morphology/cache.ts';
import { ReykunyuMorphology } from '../morphology/reykunyu.ts';
import { validate } from './index.ts';

const evalFile = new URL('../../test/fixtures/reykunyu/eval.json', import.meta.url);
const replay = new ReykunyuMorphology(diskCache(evalFile, null).source);
const train = loadNaviteri().filter((r) => r.split === 'train');

describe("Frommer's train sentences, replayed from eval.json", () => {
  it('has train rows', () => {
    expect(train.length).toBeGreaterThan(0);
  });

  it.each(train.map((r) => [r.id, r.navi]))('%s validates with no errors: %s', async (_id, navi) => {
    const result = await validate(replay, navi);
    if (!result.ok) throw new Error(result.failure.detail);
    expect(result.errors).toEqual([]);
    expect(result.allExact).toBe(true);
    expect(['passed', 'unchecked']).toContain(result.caseCheck);
  });
});
