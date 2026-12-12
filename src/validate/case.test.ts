import { describe, expect, it } from 'vitest';
import { diskCache } from '../morphology/cache.ts';
import { ReykunyuMorphology } from '../morphology/reykunyu.ts';
import type { Morpheme } from '../morphology/types.ts';
import { checkCase } from './case.ts';
import { checkTokens } from './tokens.ts';
import type { Claim } from './types.ts';

const casesFile = new URL('../../test/fixtures/reykunyu/cases.json', import.meta.url);
const replay = new ReykunyuMorphology(diskCache(casesFile, null).source);

async function judge(sentence: string, claims?: Claim[]) {
  const analysis = await replay.analyze(sentence);
  if (!analysis.ok) throw new Error(`${sentence}: ${analysis.failure.detail}`);
  const tokens = checkTokens(analysis.units, claims);
  return checkCase(analysis.units, tokens.admissible, tokens.errors);
}

const claim = (surface: string, lemma: string, affixes: string[] = []): Claim => ({ surface, lemma, affixes });

describe('case rule, replayed from cases.json', () => {
  it.each(['oel ngati kameie', 'Ngati kameie oel.', 'Oe lu tute.', 'Po hahaw.'])('passes %s', async (sentence) => {
    expect(await judge(sentence)).toEqual({ outcome: 'passed' });
  });

  it.each([
    ['oe ngati kameie', 2],
    ['oe nga kameie', 2],
    ['Pol hahaw.', 0],
  ])('fails %s, pointing at unit %i', async (sentence, unit) => {
    const { outcome, error } = await judge(sentence);
    expect(outcome).toBe('failed');
    expect(error).toMatchObject({ code: 'case_agreement', unit });
  });

  it.each([
    ['ngati kameie', 'a dropped subject'],
    ['Oel ngati kameie ulte po hahaw.', 'two verbs'],
    ['Oel ngati teykìran.', 'a causative'],
    ['Oe käpame.', 'a reflexive'],
    ['Oel ngati kameie, ma tsmukan.', 'vocative ma'],
    ['Po kur.', 'a verb with a second exact parse as a noun'],
    ['mì hilvan', 'a noun with a second exact parse as a verb'],
    ['oel 42 kameie', 'a unit with no admissible parse'],
    ['Oel ngati kameie tsmukanne.', 'a transitive verb with an adposition'],
    ['Ulte oel ngati kameie.', 'a transitive verb with a conjunction'],
    ['Ma, oel ngati kameie.', 'a transitive verb with vocative ma and two core arguments'],
    ['Oel ngati kameie tusìran.', 'a participle'],
    ['Po ftang.', 'a modal verb'],
    ['Hahaw.', 'an intransitive verb with no noun or pronoun'],
    ['Kameie.', 'a transitive verb with no core argument'],
    ['Oel ngati kameie tsmukan.', 'a transitive verb with three core arguments'],
  ])('leaves %s unchecked (%s)', async (sentence) => {
    expect(await judge(sentence)).toEqual({ outcome: 'unchecked' });
  });

  it('judges the claimed parse', async () => {
    expect(await judge('Po kur.', [claim('Po', 'po'), claim('kur', 'kur')])).toEqual({ outcome: 'passed' });
    expect(await judge('Po kur.', [claim('Po', 'po'), claim('kur', 'kxu', ['ay', 'r'])])).toEqual({
      outcome: 'unchecked',
    });
  });

  it('reads a claimed -ti as the patientive t', async () => {
    const analysis = await replay.analyze('oel ngati kameie');
    if (!analysis.ok) throw new Error(analysis.failure.detail);
    const claims = [claim('oel', 'oe', ['-l']), claim('ngati', 'nga', ['-ti']), claim('kameie', 'kame', ['ei'])];
    const tokens = checkTokens(analysis.units, claims);
    expect(tokens.errors).toEqual([]);
    expect(checkCase(analysis.units, tokens.admissible, tokens.errors)).toEqual({ outcome: 'passed' });
  });

  it('leaves a sentence unchecked when the claims do not spell it', async () => {
    const claims = [claim('oel', 'oe', ['l']), claim('kameie', 'kame', ['ei'])];
    expect(await judge('oel ngati kameie', claims)).toEqual({ outcome: 'unchecked' });
  });

  it('leaves a sentence with a claim_mismatch unchecked', async () => {
    const claims = [claim('oe', 'oe'), claim('ngati', 'nga', ['t']), claim('kameie', 'kame')];
    expect(await judge('oe ngati kameie', claims)).toEqual({ outcome: 'unchecked' });
  });

  // No recorded sentence has these shapes, so they are built from the parses of `Po hahaw.`.
  async function poHahaw() {
    const analysis = await replay.analyze('Po hahaw.');
    if (!analysis.ok) throw new Error(analysis.failure.detail);
    const units = analysis.units;
    return { units, admissible: units.map((u) => u.parses.filter((p) => p.exact)) };
  }

  it('leaves a verb of unknown type unchecked', async () => {
    const { units, admissible } = await poHahaw();
    admissible[1] = [{ ...admissible[1]![0]!, pos: 'v:?' }];
    expect(checkCase(units, admissible, [])).toEqual({ outcome: 'unchecked' });
  });

  it('leaves a verb unchecked when its readings disagree on a causative or reflexive infix', async () => {
    const { units, admissible } = await poHahaw();
    expect(checkCase(units, admissible, [])).toEqual({ outcome: 'passed' });
    const plain = admissible[1]![0]!;
    const eyk: Morpheme = { kind: 'infix', form: 'eyk', slot: 0, en: '(causative)', parts: [] };
    admissible[1] = [plain, { ...plain, morphemes: [eyk] }];
    expect(checkCase(units, admissible, [])).toEqual({ outcome: 'unchecked' });
  });
});
