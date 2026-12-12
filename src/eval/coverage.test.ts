import { describe, expect, it } from 'vitest';
import { diskCache } from '../morphology/cache.ts';
import { ReykunyuMorphology } from '../morphology/reykunyu.ts';
import { validate } from '../validate/index.ts';
import { coverage } from './coverage.ts';

const replay = new ReykunyuMorphology(diskCache(new URL('../../test/fixtures/reykunyu/cases.json', import.meta.url), null).source);
const analyze = async (navi: string) => {
  const v = await validate(replay, navi);
  if (!v.ok) throw new Error(v.failure.detail);
  return v;
};

describe('reference coverage', () => {
  it('counts pronouns as the rules block\'s and content lemmas as retrieved or missing', async () => {
    const v = await analyze('oel ngati kameie');
    expect(coverage(v, [{ word: 'kame' }])).toEqual({ rules: 2, content: 1, retrieved: 1, missing: [] });
    expect(coverage(v, [{ word: 'tsmukan' }])).toEqual({ rules: 2, content: 1, retrieved: 0, missing: ['kame'] });
  });

  it('leaves out a word with no exact parse', async () => {
    expect(coverage(await analyze('zorkanit'), [])).toEqual({ rules: 0, content: 0, retrieved: 0, missing: [] });
  });
});
