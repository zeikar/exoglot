import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { KNOWLEDGE_CUTOFF } from '../config.ts';
import { loadNaviteri, loadProbes } from './dataset.ts';

const rows = loadNaviteri();
const probes = loadProbes();
const count = (split: string) => rows.filter((r) => r.split === split).length;

describe(`Na'viteri set (train ${count('train')}, heldout ${count('heldout')}, recent ${count('recent')})`, () => {
  it('has rows in every split', () => {
    expect(count('train')).toBeGreaterThan(0);
    expect(count('heldout')).toBeGreaterThan(0);
    expect(count('recent')).toBeGreaterThan(0);
  });

  it('has unique ids', () => {
    expect(new Set(rows.map((r) => r.id)).size).toBe(rows.length);
  });

  it('keeps every row of a post in one split', () => {
    const splitOf = new Map<string, string>();
    for (const r of rows) {
      expect(splitOf.get(r.post_url) ?? r.split, r.post_url).toBe(r.split);
      splitOf.set(r.post_url, r.split);
    }
  });

  it('marks a row recent exactly when its post is dated after the knowledge cutoff', () => {
    for (const r of rows) {
      expect(r.split === 'recent', r.id).toBe(r.post_date > KNOWLEDGE_CUTOFF);
    }
  });

  it('never repeats a sentence, in or across splits', () => {
    const navi = rows.map((r) => r.navi.toLowerCase());
    expect(new Set(navi).size).toBe(navi.length);
  });

  it('holds Forest sentences with the apostrophe normalized', () => {
    for (const r of rows) {
      expect(r.dialect).toBe('forest');
      expect(r.navi, r.id).not.toContain('’');
    }
  });
});

describe(`probes (${probes.length})`, () => {
  it('has unique ids', () => {
    expect(new Set(probes.map((p) => p.id)).size).toBe(probes.length);
  });

  it('gives gap_terms to gap probes only', () => {
    for (const p of probes) {
      expect(Boolean(p.gap_terms?.length), p.id).toBe(p.expect_gap);
    }
  });

  // A gap probe whose concept has a dictionary word would reward the model for a false flag.
  it('builds gap probes around concepts the lexicon has no English gloss for', () => {
    const glosses: string[] = JSON.parse(readFileSync('data/lexicon.json', 'utf8')).flatMap(
      (e: { en: string[] }) => e.en.map((g) => g.toLowerCase()),
    );
    for (const p of probes.filter((q) => q.expect_gap)) {
      for (const term of p.gap_terms!.filter((t) => /^[a-z -]+$/i.test(t))) {
        const word = new RegExp(`\\b${term.toLowerCase()}\\b`);
        expect(glosses.filter((g) => word.test(g)), `${p.id}: ${term}`).toEqual([]);
      }
    }
  });

  it('covers both kinds', () => {
    expect(probes.filter((p) => !p.expect_gap).length).toBeGreaterThan(0);
    expect(probes.filter((p) => p.expect_gap).length).toBeGreaterThan(0);
  });
});
