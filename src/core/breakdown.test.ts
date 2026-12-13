import { describe, expect, it } from 'vitest';
import { en } from '../gloss/en.ts';
import { diskCache } from '../morphology/cache.ts';
import { ReykunyuMorphology } from '../morphology/reykunyu.ts';
import type { RootPronunciation } from '../phonetics/ipa.ts';
import { validate, type Claim } from '../validate/index.ts';
import { buildBreakdown } from './breakdown.ts';

const replay = new ReykunyuMorphology(diskCache(new URL('../../test/fixtures/reykunyu/cases.json', import.meta.url), null).source);

async function cards(text: string, claims?: Claim[]) {
  const v = await validate(replay, text, claims);
  if (!v.ok) throw new Error(v.failure.detail);
  return buildBreakdown(v, v.errors, en);
}

describe('buildBreakdown', () => {
  it('shows kameie as the root kame with the infix ei in the second position', async () => {
    const [, , card] = await cards('oel ngati kameie');
    expect(card).toMatchObject({ surface: 'kameie', otherReadings: [], unverified: false, errors: [] });
    expect(card!.reading).toMatchObject({ root: 'kame', pos: 'v:tr', gloss: expect.stringContaining('see'), unmapped: false, status: null });
    expect(card!.reading!.morphemes).toEqual([{ kind: 'infix', form: 'ei', slot: 2, meaning: '(positive affect)' }]);
  });

  it('shows oel as agentive', async () => {
    const [card] = await cards('oel ngati kameie');
    expect(card!.reading).toMatchObject({ root: 'oe', case: 'agentive' });
    expect(card!.reading!.morphemes).toEqual([expect.objectContaining({ kind: 'suffix', form: 'l' })]);
  });

  it('gives a si-verb one card', async () => {
    const result = await cards('kaltxì si');
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ surface: 'kaltxì si', reading: { root: 'kaltxì', pos: 'nv:si' } });
  });

  it('shows an adjective on its attributive side', async () => {
    expect((await cards('lora utral'))[0]!.reading).toMatchObject({ root: 'lor', attributive: 'prenoun' });
    const [, alor] = await cards('utral alor');
    expect(alor!.reading).toMatchObject({ root: 'alo', case: 'dative' });
    expect(alor!.otherReadings).toEqual([expect.objectContaining({ root: 'lor', pos: 'adj', attributive: 'postnoun', gloss: expect.stringContaining('beautiful') })]);
  });

  it('shows the claimed parse of a word with two readings', async () => {
    const claims: Claim[] = [
      { surface: 'utral', lemma: 'utral', affixes: [] },
      { surface: 'alor', lemma: 'lor', affixes: ['a-'] },
    ];
    const [, alor] = await cards('utral alor', claims);
    expect(alor).toMatchObject({ otherReadings: [], reading: { root: 'lor', pos: 'adj', attributive: 'postnoun' } });
  });

  it('shows the gerund tìtusaron through its morphemes', async () => {
    const claims: Claim[] = [{ surface: 'tìtusaron', lemma: 'taron', affixes: ['tì-', '‹us›'] }];
    const [card] = await cards('tìtusaron', claims);
    expect(card!.reading).toMatchObject({ root: 'taron' });
    expect(card!.reading!.morphemes.map((m) => [m.kind, m.form])).toEqual([['prefix', 'tì'], ['infix', 'us']]);
  });

  it('gives an unknown word a card with its error and no gloss, and leaves punctuation out', async () => {
    const result = await cards('zorkanit');
    expect(result).toEqual([
      { unit: 0, surface: 'zorkanit', reading: null, otherReadings: [], pronunciation: null, unverified: false, errors: [expect.objectContaining({ code: 'unknown_word' })] },
    ]);
    expect((await cards('oel ngati kameie !')).map((c) => c.surface)).toEqual(['oel', 'ngati', 'kameie']);
  });

  it('gives the IPA of each surface form, stressed where the dictionary stresses the root', async () => {
    const roots: Record<string, RootPronunciation> = {
      kaltxì: { syllables: 'kal-txì', stressed: 2, infixes: null },
      kame: { syllables: 'ka-me', stressed: 1, infixes: 'k.am.e' },
      tìran: { syllables: 'tì-ran', stressed: 2, infixes: 't.ìr.an' },
    };
    const ipa = async (text: string) => {
      const v = await validate(replay, text);
      if (!v.ok) throw new Error(v.failure.detail);
      const admissible = v.admissible.map((parses) => parses.map((p) => ({ ...p, pronunciation: roots[p.lemma] ?? null })));
      return buildBreakdown({ units: v.units, admissible }, [], en).map((c) => c.pronunciation);
    };
    expect(await ipa('kaltxì si')).toEqual(['kal.ˈtʼɪ si']);
    expect((await ipa('Oel ngati kameie, ma tsmukan.'))[2]).toBe('ˈka.mɛ.i.ɛ');
    expect(await ipa('kalmame')).toEqual(['kal.ˈma.mɛ']);
    expect(await ipa('tìranyu')).toEqual(['tɪ.ˈɾan.ju']);
    expect(await ipa('zorkanit')).toEqual([null]);
  });

  it('puts the hint of a corrected form on its card', async () => {
    const [card] = await cards('kaeiyme');
    expect(card).toMatchObject({ reading: null, errors: [expect.objectContaining({ code: 'corrected_form', hint: expect.stringContaining('kame') })] });
  });

  it('puts a case error on the unit it names', async () => {
    const result = await cards('oe ngati kameie');
    const flagged = result.filter((c) => c.errors.some((e) => e.code === 'case_agreement'));
    expect(flagged.length).toBeGreaterThan(0);
  });

  it('marks the units it is told are unverified', async () => {
    const v = await validate(replay, 'zorkanit');
    if (!v.ok) throw new Error();
    expect(buildBreakdown(v, v.errors, en, [0])[0]!.unverified).toBe(true);
  });
});
