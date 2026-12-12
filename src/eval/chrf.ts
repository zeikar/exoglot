// chrF (Popović 2015): character n-grams up to 6, recall weighted by beta 2. Whitespace is
// removed before counting, and both texts are normalized first so a typographic apostrophe in
// Frommer's English is not a miss against a typed one.
import { normalize } from '../core/normalize.ts';

const ORDER = 6;
const BETA = 2;

function grams(text: string, n: number): Map<string, number> {
  const chars = [...text];
  const counts = new Map<string, number>();
  for (let i = 0; i + n <= chars.length; i++) {
    const gram = chars.slice(i, i + n).join('');
    counts.set(gram, (counts.get(gram) ?? 0) + 1);
  }
  return counts;
}

// 0 to 100. Precision and recall are averaged over the orders both texts are long enough to
// have, then combined; an empty text on either side scores 0.
export function chrf(hypothesis: string, reference: string): number {
  const hyp = normalize(hypothesis).replace(/\s/g, '');
  const ref = normalize(reference).replace(/\s/g, '');
  let precision = 0;
  let recall = 0;
  let orders = 0;
  for (let n = 1; n <= ORDER; n++) {
    const h = grams(hyp, n);
    const r = grams(ref, n);
    const hypTotal = Math.max(0, [...hyp].length - n + 1);
    const refTotal = Math.max(0, [...ref].length - n + 1);
    if (hypTotal === 0 || refTotal === 0) continue;
    let match = 0;
    for (const [gram, count] of h) match += Math.min(count, r.get(gram) ?? 0);
    precision += match / hypTotal;
    recall += match / refTotal;
    orders++;
  }
  if (orders === 0) return 0;
  precision /= orders;
  recall /= orders;
  if (precision + recall === 0) return 0;
  const b2 = BETA * BETA;
  return (100 * (1 + b2) * precision * recall) / (b2 * precision + recall);
}
