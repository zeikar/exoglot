import { describe, expect, it } from 'vitest';
import { diskCache } from '../morphology/cache.ts';
import { ReykunyuMorphology } from '../morphology/reykunyu.ts';
import { checkAttributive } from './attributive.ts';
import { checkTokens } from './tokens.ts';
import type { Claim } from './types.ts';

const claim = (surface: string, lemma: string, affixes: string[] = []): Claim => ({ surface, lemma, affixes });

const casesFile = new URL('../../test/fixtures/reykunyu/cases.json', import.meta.url);
const replay = new ReykunyuMorphology(diskCache(casesFile, null).source);

async function judge(sentence: string, claims?: Claim[]) {
  const analysis = await replay.analyze(sentence);
  if (!analysis.ok) throw new Error(`${sentence}: ${analysis.failure.detail}`);
  const tokens = checkTokens(analysis.units, claims);
  return checkAttributive(analysis.units, tokens.admissible, tokens.errors);
}

describe('attributive a, replayed from cases.json', () => {
  it.each([
    // lu has a noun on each side, so the adjective can only be on lì'fya.
    ["Na'vi lu zäfi lì'fya, slä ke lu hapxìtu lì'fyayä ayrr soaiä.", 2, 'zäfi', "lì'fya"],
    // No lu to make it a predicate.
    ["Oel tse'a lor utral.", 2, 'lor', 'utral'],
  ])('flags %s', async (sentence, unit, adjective, noun) => {
    const issues = await judge(sentence);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ code: 'attributive', unit });
    expect(issues[0]!.message).toContain(`"${adjective}" stands beside the noun "${noun}"`);
  });

  it('takes a quoted word for a clause of its own, not for an adjective on the noun before it', async () => {
    expect(await judge('Poltxe oeyä tsmukan "Txantsan!"')).toEqual([]);
    expect(await judge('Poltxe oeyä tsmukan txantsan.')).toHaveLength(1);
    // Nor is an a before the quotation the adjective's own.
    expect(await judge('Oel tse\'a lor a "utralit".')).toEqual([]);
    expect(await judge("Oel tse'a lor a utralit.")).toHaveLength(1);
  });

  it('flags an a written apart from its adjective, naming the noun after it', async () => {
    const issues = await judge("Oel tse'a lor a utralit.");
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ code: 'attributive', unit: 2 });
    expect(issues[0]!.message).toContain('between the adjective "lor" and the noun "utralit" stands apart');
    expect(issues[0]!.message).toContain('(lora utralit, or utralit alor)');
  });

  it("flags an a standing apart even after a le- adjective", async () => {
    const issues = await judge("Oel leNa'vi a lì'fyat plltxe.");
    expect(issues).toHaveLength(1);
    expect(issues[0]!.message).toContain("(leNa'via lì'fyat, or lì'fyat aleNa'vi)");
  });

  it.each([
    "Na'vi lu lì'fya azäfi.",
    'lora utral',
    'utral alor',
    // A bare adjective as what lu says, before or after it.
    'Utral lu lor.',
    'Utral lor lu.',
    // le- adjectives may stand bare beside their noun, after it or before it.
    "lì'fya leNa'vi",
    'Oe lu tute lefpom.',
    'Lefpom tute lu oe.',
    // An adjective that starts or ends in a has no a-form the analyzer reads.
    'apxa tute',
    // Two subjects joined by -sì are one, so lor is what lu says of them.
    'Tsmukan tutesì lor lu.',
    // A relative clause on a noun that a le- adjective follows bare.
    "Lì'fya leNa'vi a tutel plltxe lu txantsan.",
    // A relative clause after lu: the person who is beautiful.
    'Lu lor a tute.',
    // kea already has its a.
    "Oel kea tutet ke tse'a.",
    // The quotation is a clause of its own, with one subject for its lu.
    'Po plltxe san utral lor lu sìk.',
  ])('lets %s be', async (sentence) => {
    expect(await judge(sentence)).toEqual([]);
  });

  it('lets an adverb made with nì- be when it is claimed as its adjective', async () => {
    const claims = [claim('Oel', 'oe', ['l']), claim("tse'a", "tse'a"), claim('nìtxan', 'txan', ['nì']), claim('utralit', 'utral', ['t'])];
    expect(await judge("Oel tse'a nìtxan utralit.", claims)).toEqual([]);
  });

  it('checks nothing when the claims do not spell the sentence', async () => {
    expect(await judge("Oel tse'a lor utral.", [{ surface: 'Oel', lemma: 'oe', affixes: ['l'] }])).toEqual([]);
  });
});
