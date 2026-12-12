import { describe, expect, it } from 'vitest';
import { loadNaviteri } from '../eval/dataset.ts';
import { englishKeywords } from '../lang/en.ts';
import { EXAMPLE_COUNT, examplePool, examplesForKeywords, examplesForNavi } from './examples.ts';

const rows = loadNaviteri();
const forms = (en: string) => englishKeywords(en).flatMap((k) => k.forms);

describe('example picking', () => {
  it('draws on the train split only', () => {
    const scored = new Set(rows.filter((r) => r.split !== 'train').flatMap((r) => [r.id, r.navi, r.en]));
    const pool = examplePool();
    expect(pool).toHaveLength(rows.filter((r) => r.split === 'train').length);
    for (const e of pool) {
      expect(scored.has(e.id) || scored.has(e.navi) || scored.has(e.en)).toBe(false);
    }
  });

  it('ranks a train row first when the input is its English', () => {
    for (const row of rows.filter((r) => r.split === 'train')) {
      expect(examplesForKeywords(forms(row.en))[0]!.id).toBe(row.id);
    }
  });

  it('ranks a train row first when the input is its Na\'vi', () => {
    for (const row of rows.filter((r) => r.split === 'train')) {
      expect(examplesForNavi(row.navi)[0]!.id).toBe(row.id);
    }
  });

  it('picks five', () => {
    expect(examplesForKeywords(['smartphone'])).toHaveLength(EXAMPLE_COUNT);
    expect(EXAMPLE_COUNT).toBe(5);
  });
});
