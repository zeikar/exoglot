import { describe, expect, it } from 'vitest';
import { chrf } from './chrf.ts';

describe('chrF', () => {
  it('scores identical strings 100', () => {
    expect(chrf('The person you are looking for does not exist.', 'The person you are looking for does not exist.')).toBe(100);
  });

  it('scores disjoint strings 0', () => {
    expect(chrf('abc', 'xyz')).toBe(0);
    expect(chrf('', 'xyz')).toBe(0);
  });

  it('ignores whitespace and the apostrophe form', () => {
    expect(chrf('you’re  here', "you'rehere")).toBe(100);
  });

  // "thecat" against "thehat": 1-grams match 5 of 6, 2-grams 3 of 5, 3-grams 1 of 4, longer
  // ones none, the same on both sides, so P = R = (5/6 + 3/5 + 1/4) / 6 = 101/360.
  it('matches a hand-computed pair', () => {
    expect(chrf('the cat', 'the hat')).toBeCloseTo((100 * 101) / 360, 10);
  });

  // "ab" against "abc": only orders 1 and 2 are on both sides. P = 1, R = (2/3 + 1/2) / 2 = 7/12,
  // F2 = 5PR / (4P + R) = 7/11. The other way round P and R swap: 35/40.
  it('weights recall over precision', () => {
    expect(chrf('ab', 'abc')).toBeCloseTo((100 * 7) / 11, 10);
    expect(chrf('abc', 'ab')).toBeCloseTo(87.5, 10);
  });
});
