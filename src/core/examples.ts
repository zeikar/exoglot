// Example translations for the prompt, from the eval's train split only: held-out and recent rows
// are scored, so they never enter a prompt.
import { loadNaviteri } from '../eval/dataset.ts';
import { englishKeywords } from '../lang/en.ts';
import { foldNavi } from '../lexicon/format.ts';

export interface Example {
  id: string;
  navi: string;
  en: string;
}

export const EXAMPLE_COUNT = 5;

interface Pooled extends Example {
  forms: Set<string>;
  grams: Set<string>;
}

// Character trigrams of each word, padded so a word's start and end count.
function trigrams(text: string): Set<string> {
  const grams = new Set<string>();
  for (const word of foldNavi(text).split(/[^\p{L}']+/u).filter(Boolean)) {
    const padded = ` ${word} `;
    for (let i = 0; i + 3 <= padded.length; i++) grams.add(padded.slice(i, i + 3));
  }
  return grams;
}

let pool: Pooled[] | null = null;

function pooled(): Pooled[] {
  pool ??= loadNaviteri()
    .filter((r) => r.split === 'train')
    .map((r) => ({
      id: r.id,
      navi: r.navi,
      en: r.en,
      forms: new Set(englishKeywords(r.en).flatMap((k) => k.forms)),
      grams: trigrams(r.navi),
    }));
  return pool;
}

export const examplePool = (): readonly Example[] => pooled();

const jaccard = (a: Set<string>, b: Set<string>) => {
  let shared = 0;
  for (const x of a) if (b.has(x)) shared++;
  const union = a.size + b.size - shared;
  return union === 0 ? 0 : shared / union;
};

function nearest(score: (row: Pooled) => number): Example[] {
  return pooled()
    .map((row, i) => ({ row, i, s: score(row) }))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .slice(0, EXAMPLE_COUNT)
    .map(({ row: { id, navi, en } }) => ({ id, navi, en }));
}

// For a human-language input: overlap of its English keyword forms with each row's English.
export const examplesForKeywords = (forms: string[]): Example[] => {
  const mine = new Set(forms);
  return nearest((row) => jaccard(mine, row.forms));
};

// For a Na'vi input: overlap of character trigrams with each row's Na'vi.
export const examplesForNavi = (text: string): Example[] => {
  const mine = trigrams(text);
  return nearest((row) => jaccard(mine, row.grams));
};
