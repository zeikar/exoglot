// Na'vi input words without an exact Forest parse never reach the model: each is swapped for a
// numbered placeholder before generation and put back afterwards.
import type { Morpheme, Parse } from '../morphology/types.ts';
import type { Validation } from '../validate/types.ts';
import type { PlaceholderIssue } from './types.ts';

export interface MaskedSpan {
  unit: number;
  text: string;
  placeholder: string;
}

export interface Masked {
  // The input with each unverified word span replaced by its placeholder.
  text: string;
  // One line per word unit, the placeholders' included.
  analysis: string[];
  spans: MaskedSpan[];
  open: string;
  close: string;
}

const affixLabel = (m: Morpheme) => (m.kind === 'prefix' ? `${m.form}-` : m.kind === 'suffix' ? `-${m.form}` : `‹${m.form}›`);
const parseLine = (p: Parse) => [`${p.lemma} [${p.pos}]`, ...p.morphemes.map(affixLabel), `"${p.gloss}"`].join(' ');

// The shortest run of brackets the input does not contain, so a placeholder can't be mistaken for
// anything the user typed.
function brackets(text: string): [string, string] {
  let n = 1;
  while (text.includes('⟦'.repeat(n)) || text.includes('⟧'.repeat(n))) n++;
  return ['⟦'.repeat(n), '⟧'.repeat(n)];
}

// Takes a validation run without claims, where a word unit's admissible parses are its exact
// Forest parses: an empty list is a word that is unknown, reachable only by correction, or respelled.
export function maskUnknownWords({ units, admissible }: Pick<Validation, 'units' | 'admissible'>): Masked {
  const [open, close] = brackets(units.flatMap((u) => u.tokens).join(' '));
  const spans: MaskedSpan[] = [];
  const pieces: string[] = [];
  const analysis: string[] = [];
  units.forEach((u, i) => {
    const own = u.tokens.join(' ');
    if (u.kind === 'word' && admissible[i]!.length === 0) {
      const placeholder = `${open}${spans.length + 1}${close}`;
      spans.push({ unit: i, text: own, placeholder });
      pieces.push(placeholder);
      analysis.push(`${placeholder}: not in the dictionary`);
      return;
    }
    pieces.push(own);
    if (u.kind === 'word') analysis.push(`${own}: ${admissible[i]!.map(parseLine).join(' | ')}`);
  });
  return { text: pieces.join(' '), analysis, spans, open, close };
}

export type Restored =
  | { ok: true; translation: string; at: number[] }
  | { ok: false; errors: [PlaceholderIssue, ...PlaceholderIssue[]] };

// Every placeholder must come back exactly once and no other may appear; then each original span
// goes back where its placeholder stood, and `at` gives its offset, in the order of `spans`.
export function restoreSpans(sentence: string, { spans, open, close }: Pick<Masked, 'spans' | 'open' | 'close'>): Restored {
  const matches = [...sentence.matchAll(new RegExp(`${open}\\d+${close}`, 'g'))];
  const found = matches.map((m) => m[0]);
  const errors: PlaceholderIssue[] = [];
  for (const span of spans) {
    const count = found.filter((f) => f === span.placeholder).length;
    if (count === 1) continue;
    errors.push({
      code: 'placeholder',
      unit: span.unit,
      message: `the translation ${count === 0 ? 'lost' : `repeated (${count} times)`} the placeholder for "${span.text}"`,
    });
  }
  for (const extra of new Set(found.filter((f) => !spans.some((s) => s.placeholder === f)))) {
    errors.push({ code: 'placeholder', unit: null, message: `the translation has a placeholder ${extra} that the input did not` });
  }
  if (errors.length > 0) return { ok: false, errors: [errors[0]!, ...errors.slice(1)] };

  let translation = '';
  let last = 0;
  const offsets = new Map<string, number>();
  for (const m of matches) {
    translation += sentence.slice(last, m.index);
    offsets.set(m[0], translation.length);
    translation += spans.find((s) => s.placeholder === m[0])!.text;
    last = m.index + m[0].length;
  }
  translation += sentence.slice(last);
  return { ok: true, translation, at: spans.map((s) => offsets.get(s.placeholder)!) };
}
