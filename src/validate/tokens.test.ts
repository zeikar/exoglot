import { describe, expect, it } from 'vitest';
import { diskCache } from '../morphology/cache.ts';
import { ReykunyuMorphology } from '../morphology/reykunyu.ts';
import type { Unit } from '../morphology/types.ts';
import { validate } from './index.ts';
import { checkTokens } from './tokens.ts';
import type { Claim } from './types.ts';

const casesFile = new URL('../../test/fixtures/reykunyu/cases.json', import.meta.url);
const replay = new ReykunyuMorphology(diskCache(casesFile, null).source);

async function units(sentence: string): Promise<Unit[]> {
  const analysis = await replay.analyze(sentence);
  if (!analysis.ok) throw new Error(`${sentence}: ${analysis.failure.detail}`);
  return analysis.units;
}

const check = async (sentence: string, claims?: Claim[]) => checkTokens(await units(sentence), claims);
const codes = (issues: { code: string }[]) => issues.map((i) => i.code);
const claim = (surface: string, lemma: string, affixes: string[] = []): Claim => ({ surface, lemma, affixes });

describe('token rules, replayed from cases.json', () => {
  it.each([
    'Oel ngati kameie, ma tsmukan.',
    'oel ngati kameie !',
    'kaltxì soli',
    'mì hilvan',
    'tìtusaron',
    'sute',
  ])('passes %s cleanly', async (sentence) => {
    const result = await check(sentence);
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([]);
    expect(result.allExact).toBe(true);
  });

  it('admits the bare match ma with no steps', async () => {
    const result = await check('Oel ngati kameie, ma tsmukan.');
    expect(result.admissible[3]!.map((p) => p.lemma)).toEqual(['ma']);
  });

  it('admits every exact parse when no claims are given', async () => {
    const result = await check('mì hilvan');
    expect(result.admissible[1]!.map((p) => `${p.lemma}:${p.pos}`)).toEqual(['kilvan:n', 'kan:v:tr', 'kan:v:m', 'han:v:tr']);
  });

  it('raises no_words for a text of punctuation only', async () => {
    const bang = (await units('oel ngati kameie !'))[3]!;
    const result = checkTokens([bang]);
    expect(codes(result.errors)).toEqual(['no_words']);
    expect(result.errors[0]).toMatchObject({ unit: null, message: 'no translatable words' });
    expect(result.allExact).toBe(false);
    expect(checkTokens([]).allExact).toBe(false);
  });

  it('raises unknown_word for 42 and zorkanit', async () => {
    const result = await check('oel 42 kameie');
    expect(result.errors).toMatchObject([{ code: 'unknown_word', unit: 1 }]);
    expect(result.admissible[1]).toEqual([]);
    expect(result.allExact).toBe(false);
    expect(codes((await check('zorkanit')).errors)).toEqual(['unknown_word']);
  });

  it('raises corrected_form for ka.meie, with hints and no replacement when no claims are given', async () => {
    const result = await check('ka.meie');
    expect(result.errors).toEqual([
      { code: 'corrected_form', unit: 0, message: expect.any(String), hint: 'kameie (kame)' },
    ]);
    expect(result.admissible[0]).toEqual([]);
    expect(result.allExact).toBe(false);
  });

  it('sets the replacement when the claim matches the corrected parse', async () => {
    const result = await check('kaeiyme', [claim('kaeiyme', 'kame', ['ei'])]);
    expect(result.errors).toEqual([
      { code: 'corrected_form', unit: 0, message: expect.any(String), hint: 'kameie (kame)', replacement: 'kameie' },
    ]);
  });

  it('gives hints only when the claim names a different lemma than every corrected parse', async () => {
    const result = await check('kaeiyme', [claim('kaeiyme', 'tìran', ['ei'])]);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toMatchObject({ code: 'corrected_form', hint: 'kameie (kame)' });
    expect(result.errors[0]!.replacement).toBeUndefined();
  });

  it('raises dialect for bay with the Forest form as hint, as a replacement only when the claim matches', async () => {
    const bare = await check('bay');
    expect(bare.errors).toEqual([{ code: 'dialect', unit: 0, message: expect.any(String), hint: 'pxay' }]);
    expect(bare.allExact).toBe(false);
    const claimed = await check('bay', [claim('bay', 'pxay')]);
    expect(claimed.errors).toEqual([
      { code: 'dialect', unit: 0, message: expect.any(String), hint: 'pxay', replacement: 'pxay' },
    ]);
    const other = await check('bay', [claim('bay', 'pay')]);
    expect(other.errors[0]!.replacement).toBeUndefined();
  });

  it('accepts claims that match an exact parse, and admits only that parse', async () => {
    const result = await check('Oel ngati kameie, ma tsmukan.', [
      claim('Oel', 'oe', ['-l']),
      claim('ngati', 'nga', ['-t']),
      claim('kameie,', 'kame', ['‹ei›']),
      claim('ma', 'ma'),
      claim('tsmukan', 'tsmukan'),
      claim('.', '.'),
    ]);
    expect(result.errors).toEqual([]);
    expect(result.allExact).toBe(true);
    const hilvan = await check('mì hilvan', [claim('mì', 'mì'), claim('hilvan', 'kilvan')]);
    expect(hilvan.errors).toEqual([]);
    expect(hilvan.admissible[1]!.map((p) => p.lemma)).toEqual(['kilvan']);
  });

  it('takes a si-verb claimed as one token or as two', async () => {
    for (const claims of [
      [claim('kaltxì soli', 'kaltxì si', ['ol'])],
      [claim('kaltxì', 'kaltxì'), claim('soli', 'si', ['ol'])],
    ]) {
      const result = await check('kaltxì soli', claims);
      expect(result.errors).toEqual([]);
      expect(result.admissible[0]).toHaveLength(1);
    }
  });

  it('takes a phrase entry claimed whole or word by word, whatever lemmas the words claim, but not one claim of another lemma', async () => {
    const phrase = "zola'u nìprrte'";
    for (const claims of [
      [claim(phrase, phrase)],
      [claim("zola'u", "za'u", ['ol']), claim("nìprrte'", "nìprrte'")],
      [claim("zola'u", 'kaltxì'), claim("nìprrte'", 'kaltxì')],
    ]) {
      const result = await check(phrase, claims);
      expect(result.errors).toEqual([]);
      expect(result.admissible[0]!.map((p) => p.lemma)).toEqual([phrase]);
    }
    expect(codes((await check(phrase, [claim(phrase, 'kaltxì')])).errors)).toEqual(['claim_mismatch']);
  });

  it('matches a combined infix claimed whole or by its parts', async () => {
    for (const affixes of [['alm'], ['am', 'ol']]) {
      expect((await check('kalmame', [claim('kalmame', 'kame', affixes)])).errors).toEqual([]);
    }
  });

  it('raises claim_mismatch when no exact parse has the claimed affixes, listing the exact parses', async () => {
    const result = await check('oel ngati kameie', [claim('oel', 'oe', ['l']), claim('ngati', 'nga', ['t']), claim('kameie', 'kame')]);
    expect(result.errors).toEqual([
      { code: 'claim_mismatch', unit: 2, message: expect.any(String), hint: 'kame ‹ei›' },
    ]);
    expect(result.admissible[2]).toEqual([]);
    expect(result.allExact).toBe(true);
  });

  it('raises claim_mismatch for a unit no claim lines up with', async () => {
    const result = await check('oel ngati kameie', [claim('oel ngati', 'oe', ['l']), claim('kameie', 'kame', ['ei'])]);
    expect(result.errors).toMatchObject([
      { code: 'claim_mismatch', unit: 0 },
      { code: 'claim_mismatch', unit: 1 },
    ]);
  });

  it('raises structure when the token surfaces do not spell the sentence, and then reads no claims', async () => {
    const result = await check('oel ngati kameie', [claim('oel', 'oe', ['l']), claim('kameie', 'kame', ['ei'])]);
    expect(result.errors).toEqual([{ code: 'structure', unit: null, message: expect.any(String) }]);
    expect(result.admissible.map((ps) => ps.length)).toEqual([1, 1, 1]);
  });

  it.each([
    ['malmok', 'unconfirmed'],
    ['toktor', 'loan'],
    ['Tsumongwi', 'unofficial'],
  ])('passes %s with an %s warning', async (sentence, code) => {
    const result = await check(sentence);
    expect(result.errors).toEqual([]);
    expect(result.warnings).toMatchObject([{ code, unit: 0 }]);
    expect(result.allExact).toBe(true);
  });

  it('warns only for a status on an admissible parse', async () => {
    const result = await check('malmok', [claim('malmok', 'mok', ['alm'])]);
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([]);
  });
});

describe('validate', () => {
  it('passes an upstream failure through as its own outcome', async () => {
    const failure = { reason: 'timeout', detail: 'slow' } as const;
    const down = { analyze: async () => ({ ok: false, failure }) as const };
    expect(await validate(down, 'oel ngati kameie')).toEqual({ ok: false, failure });
  });

  it('normalizes the text, then joins both rule sets', async () => {
    const result = await validate(replay, `Oe lu ${String.fromCodePoint(0x2019)}ewan.`);
    expect(result).toMatchObject({ ok: true, errors: [], caseCheck: 'passed', allExact: true });
    expect(await validate(replay, 'Pol hahaw.')).toMatchObject({
      ok: true,
      errors: [{ code: 'case_agreement', unit: 0 }],
      caseCheck: 'failed',
      allExact: true,
    });
  });

  it('reads who with a case ending as the word it is, and holds it to the case rule', async () => {
    const claims = [claim('Tupel', 'tupe', ['-l']), claim('tspolang', 'tspang', ['‹ol›']), claim('ioangit', 'ioang', ['-it'])];
    expect(await validate(replay, 'Tupel tspolang ioangit?', claims)).toMatchObject({ errors: [], caseCheck: 'passed', allExact: true });
    // The one who sees has no -l.
    expect(await validate(replay, "Tupeti nga tse'a?")).toMatchObject({ errors: [{ code: 'case_agreement' }], allExact: true });
  });

  it('raises no_words for an empty text', async () => {
    expect(await validate(replay, '  ')).toMatchObject({ ok: true, errors: [{ code: 'no_words' }], allExact: false });
  });
});
