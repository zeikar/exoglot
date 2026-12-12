import { describe, expect, it } from 'vitest';
import { diskCache } from '../morphology/cache.ts';
import { ReykunyuMorphology } from '../morphology/reykunyu.ts';
import type { Unit } from '../morphology/types.ts';
import { checkTokens } from '../validate/tokens.ts';
import { maskUnknownWords, restoreSpans } from './placeholders.ts';

const casesFile = new URL('../../test/fixtures/reykunyu/cases.json', import.meta.url);
const replay = new ReykunyuMorphology(diskCache(casesFile, null).source);

async function units(sentence: string): Promise<Unit[]> {
  const analysis = await replay.analyze(sentence);
  if (!analysis.ok) throw new Error(analysis.failure.detail);
  return analysis.units;
}

// `oel 42 kameie zorkanit`: two unknown words among known ones, built from recorded units.
async function twoUnknown(): Promise<Unit[]> {
  const [oel, n42, kameie] = await units('oel 42 kameie');
  const [zorkanit] = await units('zorkanit');
  return [oel!, n42!, kameie!, zorkanit!];
}
const mask = (us: Unit[]) => maskUnknownWords({ units: us, admissible: checkTokens(us).admissible });
const openBracket: Unit = { tokens: ['⟦'], kind: 'punctuation', respelled: null, parses: [] };

describe('maskUnknownWords', () => {
  it('numbers each unknown word in order and keeps it out of the text and the analysis', async () => {
    const masked = mask(await twoUnknown());
    expect(masked.text).toBe('oel ⟦1⟧ kameie ⟦2⟧');
    expect(masked.spans).toEqual([
      { unit: 1, text: '42', placeholder: '⟦1⟧' },
      { unit: 3, text: 'zorkanit', placeholder: '⟦2⟧' },
    ]);
    expect(masked.analysis).toHaveLength(4);
    expect(masked.analysis[0]).toMatch(/^oel: oe \[pn\] -l "/);
    expect(masked.analysis[1]).toBe('⟦1⟧: not in the dictionary');
    expect(masked.analysis[3]).toBe('⟦2⟧: not in the dictionary');
    expect(masked.analysis.join('\n')).not.toMatch(/42|zorkanit/);
  });

  it('masks nothing in a sentence of known words, and leaves punctuation in place', async () => {
    const masked = mask(await units('oel ngati kameie !'));
    expect(masked).toMatchObject({ text: 'oel ngati kameie !', spans: [], open: '⟦', close: '⟧' });
    expect(masked.analysis).toHaveLength(3);
  });

  it('lengthens the brackets when the input already holds one', async () => {
    const [oel, , kameie] = await units('oel 42 kameie');
    const [zorkanit] = await units('zorkanit');
    const masked = mask([oel!, openBracket, zorkanit!, kameie!]);
    expect(masked).toMatchObject({ open: '⟦⟦', close: '⟧⟧', text: 'oel ⟦ ⟦⟦1⟧⟧ kameie' });
    expect(masked.spans).toEqual([{ unit: 2, text: 'zorkanit', placeholder: '⟦⟦1⟧⟧' }]);
  });
});

describe('restoreSpans', () => {
  it('restores two words answered in reverse order, each at its own offset', async () => {
    const masked = mask(await twoUnknown());
    const restored = restoreSpans('I see ⟦2⟧ and ⟦1⟧.', masked);
    expect(restored).toEqual({ ok: true, translation: 'I see zorkanit and 42.', at: [19, 6] });
  });

  it('returns the text unchanged when nothing was masked', () => {
    expect(restoreSpans('I see you!', { spans: [], open: '⟦', close: '⟧' })).toEqual({ ok: true, translation: 'I see you!', at: [] });
  });

  it('matches only the lengthened form, keeping a lone bracket from the input', async () => {
    const [oel, , kameie] = await units('oel 42 kameie');
    const [zorkanit] = await units('zorkanit');
    const masked = mask([oel!, openBracket, zorkanit!, kameie!]);
    expect(restoreSpans('I ⟦ see ⟦⟦1⟧⟧.', masked)).toEqual({ ok: true, translation: 'I ⟦ see zorkanit.', at: [8] });
    expect(restoreSpans('I see ⟦1⟧.', masked)).toMatchObject({ ok: false, errors: [{ code: 'placeholder', unit: 2 }] });
  });

  it('reports a lost, a repeated and an invented placeholder together', async () => {
    const masked = mask(await twoUnknown());
    const restored = restoreSpans('⟦2⟧ ⟦2⟧ ⟦3⟧', masked);
    expect(restored).toEqual({
      ok: false,
      errors: [
        { code: 'placeholder', unit: 1, message: 'the translation lost the placeholder for "42"' },
        { code: 'placeholder', unit: 3, message: 'the translation repeated (2 times) the placeholder for "zorkanit"' },
        { code: 'placeholder', unit: null, message: 'the translation has a placeholder ⟦3⟧ that the input did not' },
      ],
    });
  });
});
