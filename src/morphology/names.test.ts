import { describe, expect, it } from 'vitest';
import { caseForms, withNames } from './names.ts';
import type { Morphology, Parse, Unit } from './types.ts';

const adposition = { lemma: 'mì', pos: 'adp:len' } as Parse;

// An analyzer that knows `mì`, which lenites, and no other word.
const none: Morphology = {
  analyze: async (sentence) => ({
    ok: true,
    units: sentence.split(' ').map((t): Unit => ({ tokens: [t], kind: 'word', respelled: 'x', parses: t === 'mì' ? [adposition] : [] })),
  }),
};

async function read(sentence: string, navi: string, meant = [{ surface: sentence, name: true }]) {
  const analysis = await withNames(none, [{ name: 'someone', navi }], meant).analyze(sentence);
  if (!analysis.ok) throw new Error('not analyzed');
  const [parse] = analysis.units.at(-1)!.parses;
  return parse ? [parse.lemma, parse.case, parse.morphemes.map((m) => m.form).join()] : null;
}

describe('withNames', () => {
  it.each([
    ['Minsu', 'Minsu', 'subjective', ''],
    ['minsul,', 'Minsu', 'agentive', 'l'],
    ['Minsuti', 'Minsu', 'patientive', 't'],
    ['Minsuru', 'Minsu', 'dative', 'r'],
    ['Minsuä', 'Minsu', 'genitive', 'ä'],
    ['Pariyä.', 'Pari', 'genitive', 'ä'],
    ['Minsuri', 'Minsu', 'topical', 'ri'],
    ["Se'ulìl", "Se'ul", 'agentive', 'l'],
    ["Se'ulit", "Se'ul", 'patientive', 't'],
    ["Se'ulur", "Se'ul", 'dative', 'r'],
    ["Se'ulä", "Se'ul", 'genitive', 'ä'],
    ['mì Sokìyo', 'Tokìyo', 'subjective', ''],
    ['mì Tokìyo', 'Tokìyo', 'subjective', ''],
    ['mì Inkuk', "'Inkuk", 'subjective', ''],
  ])('reads %s as %s in the %s', async (word, navi, kase, form) => {
    expect(await read(word, navi)).toEqual([navi, kase, form]);
  });

  it.each([['Minsi', 'Minsu'], ['Minsuìl', 'Minsu'], ['Minsuyä', 'Minsu'], ["Se'ull", "Se'ul"], ['ayMinsu', 'Minsu'], ['Sokìyo', 'Tokìyo'], ['ta Sokìyo', 'Tokìyo']])('leaves %s unknown', async (word, navi) => {
    expect(await read(word, navi)).toBeNull();
  });

  it('leaves a word that was not meant as the name', async () => {
    expect(await read('Lu lu', 'Lu', [{ surface: 'Lu', name: true }, { surface: 'lu', name: false }])).toBeNull();
    expect(await read('lu Lu', 'Lu', [{ surface: 'lu', name: false }, { surface: 'Lu', name: true }])).toEqual(['Lu', 'subjective', '']);
  });

  it('reads a longer name whole, in its order, and leaves every other word as it was', async () => {
    const units = async (sentence: string) => {
      const analysis = await withNames(none, [{ name: 'New York', navi: 'Tu Yorkì' }], [{ surface: sentence, name: true }]).analyze(sentence);
      if (!analysis.ok) throw new Error('not analyzed');
      return analysis.units.map((u) => [u.tokens.join(' '), ...u.parses.map((p) => `${p.lemma} ${p.case}`)]);
    };
    expect(await units('Tu Yorkìl zorkanit')).toEqual([['Tu Yorkìl', 'Tu Yorkì agentive'], ['zorkanit']]);
    expect(await units('mì Su Yorkì')).toEqual([['mì', 'mì undefined'], ['Su Yorkì', 'Tu Yorkì subjective']]);
    expect(await units('Yorkì Tu')).toEqual([['Yorkì'], ['Tu']]);
    expect(await units('Tu')).toEqual([['Tu']]);
  });
});

describe('caseForms', () => {
  it.each(['KIA', 'Minsu', "Se'ul", 'Nu Yorkì', 'Tsyeyk'])('gives forms of %s that are all read back as it', async (navi) => {
    const forms = caseForms(navi).split(', ').map((f) => f.split(' ').slice(1).join(' '));
    expect(forms).toHaveLength(5);
    for (const form of forms) expect((await read(form, navi))?.[0]).toBe(navi);
  });
});
