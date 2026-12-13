import { describe, expect, it } from 'vitest';
import { getLanguage } from '../lang/index.ts';
import { diskCache } from '../morphology/cache.ts';
import { ReykunyuMorphology } from '../morphology/reykunyu.ts';
import type { Morphology } from '../morphology/types.ts';
import { KEYWORD_TIMEOUT_MS } from '../config.ts';
import type { Generate, GenerateRequest } from './llm.ts';
import { translate, type Grounding } from './pipeline.ts';
import { rulesBlock } from './prompt.ts';
import type { Translation } from './schema.ts';

const casesFile = new URL('../../test/fixtures/reykunyu/cases.json', import.meta.url);
const replay = new ReykunyuMorphology(diskCache(casesFile, null).source);

// cases.json has no record of a lone `!`; its unit is the one that ends `oel ngati kameie !`.
const withBang: Morphology = {
  async analyze(sentence) {
    if (sentence !== '!') return replay.analyze(sentence);
    const analysis = await replay.analyze('oel ngati kameie !');
    if (!analysis.ok) throw new Error(analysis.failure.detail);
    return { ok: true, units: [analysis.units[3]!] };
  },
};
// A recorded sentence whose first word Reykunyu does not know, beside words it does.
const evalFile = new URL('../../test/fixtures/reykunyu/eval.json', import.meta.url);
const MIXED = "Polpxaya 'itu lu ngar?";
const mixed = new ReykunyuMorphology(diskCache(evalFile, null).source);

const down: Morphology = { analyze: async () => ({ ok: false, failure: { reason: 'timeout', detail: 'stubbed' } }) };

const english = getLanguage('en')!;
const MODEL = 'test-model';

type Token = Translation['tokens'][number];
const token = (surface: string, lemma: string, affixes: string[] = [], pos = 'n'): Token => ({ surface, lemma, pos, intended_affixes: affixes });

const usage = { uncachedInput: 0, cachedRead: 0, cacheWrite: 0, output: 0 };

// Answers a keyword call with `keywords` and the translation call with the rest.
function fake(sentence: string, tokens: Token[] = [], untranslatable: Translation['untranslatable'] = [], keywords: string[] = []) {
  const calls: GenerateRequest<unknown>[] = [];
  const generate: Generate = async (request) => {
    calls.push(request);
    const output = request.schemaName === 'keywords' ? { keywords } : { sentence, tokens, untranslatable };
    return { output: request.schema.parse(output), model: request.model, usage };
  };
  return { generate, calls };
}

const toNavi = (generate: Generate, morphology: Morphology = replay) =>
  translate({ text: 'I see you.', direction: 'to_navi', language: english }, { generate, morphology, model: MODEL });
const fromNavi = (text: string, generate: Generate, morphology: Morphology = withBang) =>
  translate({ text, direction: 'from_navi', language: english }, { generate, morphology, model: MODEL });

const seeYou = [token('oel', 'oe', ['-l'], 'pn'), token('ngati', 'nga', ['-ti'], 'pn'), token('kameie', 'kame', ['‹ei›'], 'v:tr')];

describe('human to Na\'vi', () => {
  it('returns a clean output as a validated sentence, asking the model it was given', async () => {
    const { generate, calls } = fake('oel ngati kameie', seeYou);
    const result = await toNavi(generate);
    expect(result).toEqual({
      direction: 'to_navi',
      status: 'validated',
      caseCheck: 'passed',
      sentence: 'oel ngati kameie',
      errors: [],
      warnings: [],
      untranslatable: [],
      breakdown: expect.any(Array),
      glossLanguage: 'en',
    });
    // Built from the claimed parses: the surface, the root and the infix's slot.
    expect(result.breakdown?.map((c) => [c.surface, c.reading?.root])).toEqual([['oel', 'oe'], ['ngati', 'nga'], ['kameie', 'kame']]);
    expect(result.breakdown?.[2]?.reading?.morphemes).toEqual([expect.objectContaining({ form: 'ei', slot: 2 })]);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ model: MODEL, prefix: rulesBlock(), schemaName: 'translation' });
    expect(calls[0]!.content).toContain("Translate from English into Na'vi.");
    expect(calls[0]!.content).toContain('I see you.');
  });

  it('grounds an English input with retrieved entries and train examples, with no keyword call', async () => {
    const { generate, calls } = fake('oel ngati kameie', seeYou);
    const seen: Grounding[] = [];
    await translate({ text: 'I see you.', direction: 'to_navi', language: english }, { generate, morphology: replay, model: MODEL, onGrounding: (g) => seen.push(g) });
    expect(calls.map((c) => c.schemaName)).toEqual(['translation']);
    const content = calls[0]!.content;
    expect(content).toMatch(/^Dictionary entries:\n/m);
    expect(content).toMatch(/^kame\|v:tr\|k\.am\.e\|/m);
    expect(content).toMatch(/^tse'a\|v:tr\|/m);
    expect(content.match(/^English: /gm)).toHaveLength(5);
    // `I` and `you` are pronouns the rules block carries: no keyword, no entry.
    expect(seen).toEqual([{ keywords: ['see'], retrieval: expect.objectContaining({ unmatched: [] }) }]);
    expect(content).not.toMatch(/^oe\|/m);
  });

  it('asks the Korean adapter for keywords through the same seam, with its own deadline', async () => {
    const { generate, calls } = fake('oel ngati kameie', seeYou, [], ['see']);
    await translate({ text: '당신이 보여요.', direction: 'to_navi', language: getLanguage('ko')! }, { generate, morphology: replay, model: MODEL });
    expect(calls.map((c) => c.schemaName)).toEqual(['keywords', 'translation']);
    expect(calls[0]).toMatchObject({ model: MODEL, timeoutMs: KEYWORD_TIMEOUT_MS });
    expect(calls[0]!.content).toContain('당신이 보여요.');
    expect(calls[1]!.content).toContain("Translate from Korean into Na'vi.");
    expect(calls[1]!.content).toMatch(/^kame\|v:tr\|/m);
  });

  it("does not read a Spanish word as the Na'vi headword it is spelled like, but finds a Na'vi word the keywords name", async () => {
    const { generate, calls } = fake('oel ngati kameie', seeYou, [], ['see', 'kame']);
    await translate({ text: 'Te veo (kame), mi hermana.', direction: 'to_navi', language: getLanguage('es')! }, { generate, morphology: replay, model: MODEL });
    expect(calls[1]!.content).toContain("Translate from Spanish into Na'vi.");
    expect(calls[1]!.content).toMatch(/^kame\|v:tr\|/m);
    expect(calls[1]!.content).not.toMatch(/^(mi|te)\|/m);
  });

  it("does not read an English keyword as Na'vi unless it stands in the input as a word", async () => {
    const entries = async (code: string, text: string, keywords: string[]) => {
      const { generate, calls } = fake('oel ngati kameie', seeYou, [], keywords);
      await translate({ text, direction: 'to_navi', language: getLanguage(code)! }, { generate, morphology: replay, model: MODEL });
      return calls[1]!.content;
    };
    // Na'vi `pay` is "water" and `run` is "find".
    expect(await entries('es', 'Tengo que pagar el pescado.', ['pay', 'fish'])).not.toMatch(/^pay\|/m);
    expect(await entries('fr', 'Je dois payer.', ['pay'])).not.toMatch(/^pay\|/m);
    expect(await entries('de', 'Er ist weggelaufen.', ['run away'])).not.toMatch(/^run\|/m);
    expect(await entries('fr', "J'ai vu l'olo'eyktan.", ["olo'eyktan", 'see'])).toMatch(/^olo'eyktan\|/m);
    expect(await entries('ja', '私はkameが好きです。', ['kame', 'like'])).toMatch(/^kame\|/m);
  });

  it('keeps validated with caseCheck unchecked when the case rule cannot judge the shape', async () => {
    const { generate } = fake('ngati kameie', seeYou.slice(1));
    const result = await toNavi(generate);
    expect(result).toMatchObject({ status: 'validated', caseCheck: 'unchecked', sentence: 'ngati kameie', errors: [] });
  });

  it('shows a case error on verified words as an unvalidated sentence with the error', async () => {
    const { generate } = fake('oe ngati kameie', [token('oe', 'oe', [], 'pn'), ...seeYou.slice(1)]);
    const result = await toNavi(generate);
    expect(result).toMatchObject({ status: 'unvalidated', caseCheck: 'failed', sentence: 'oe ngati kameie' });
    expect(result.errors.map((e) => e.code)).toEqual(['case_agreement']);
    expect(result).not.toHaveProperty('draft');
  });

  it.each([
    ['zorkanit', token('zorkanit', 'zorkanit'), 'unknown_word'],
    ['kaeiyme', token('kaeiyme', 'kame', ['‹ei›'], 'v:tr'), 'corrected_form'],
    ['bay', token('bay', 'pxay', [], 'adj'), 'dialect'],
  ])('returns %s as an unvalidated draft, never a sentence', async (sentence, claimed, code) => {
    const { generate } = fake(sentence, [claimed]);
    const result = await toNavi(generate);
    expect(result).toMatchObject({ status: 'unvalidated', draft: sentence });
    expect(result).not.toHaveProperty('sentence');
    expect(result.errors.map((e) => e.code)).toContain(code);
    expect(result.breakdown?.[0]).toMatchObject({ surface: sentence, reading: null, errors: [expect.objectContaining({ code })] });
  });

  it('returns punctuation alone as an unvalidated draft with no_words', async () => {
    const { generate } = fake('!');
    const result = await toNavi(generate, withBang);
    expect(result).toMatchObject({ status: 'unvalidated', draft: '!' });
    expect(result).not.toHaveProperty('sentence');
    expect(result.errors.map((e) => e.code)).toEqual(['no_words']);
    expect(result.breakdown).toEqual([]);
  });

  it('keeps the gap flags of a blank sentence as a no_words draft', async () => {
    const flag = { concept: 'Bitcoin', reason: 'no word' };
    const { generate } = fake('', [], [flag]);
    const result = await toNavi(generate);
    expect(result).toMatchObject({ status: 'unvalidated', draft: '', untranslatable: [flag] });
    expect(result.errors.map((e) => e.code)).toEqual(['no_words']);
  });

  it('returns a draft with validation_unavailable when Reykunyu fails', async () => {
    const { generate } = fake('oel ngati kameie', seeYou);
    const result = await toNavi(generate, down);
    expect(result).toEqual({
      direction: 'to_navi',
      status: 'validation_unavailable',
      caseCheck: 'unchecked',
      draft: 'oel ngati kameie',
      errors: [{ code: 'upstream', unit: null, reason: 'timeout', message: 'the dictionary could not check this: stubbed' }],
      warnings: [],
      untranslatable: [],
    });
    expect(result).not.toHaveProperty('breakdown');
    expect(result).not.toHaveProperty('glossLanguage');
  });

  it('passes the model\'s untranslatable concepts through', async () => {
    const gap = [{ concept: 'smartphone', reason: 'no Na\'vi word' }];
    const { generate } = fake('oel ngati kameie', seeYou, gap);
    expect((await toNavi(generate)).untranslatable).toEqual(gap);
  });
});

describe('Na\'vi to human', () => {
  it('sends the input with its analysis and returns the translation', async () => {
    const { generate, calls } = fake('I see you, Brother.');
    const result = await fromNavi('Oel ngati kameie, ma tsmukan.', generate);
    expect(result).toEqual({
      direction: 'from_navi',
      status: 'validated',
      caseCheck: 'unchecked',
      translation: 'I see you, Brother.',
      errors: [],
      warnings: [],
      untranslatable: [],
      unverifiedInput: [],
      breakdown: expect.any(Array),
      glossLanguage: 'en',
    });
    expect(result.breakdown?.map((c) => c.surface)).toEqual(['Oel', 'ngati', 'kameie,', 'ma', 'tsmukan.']);
    const content = calls[0]!.content;
    expect(calls[0]!.prefix).toBe(rulesBlock());
    expect(content).toContain("Translate from Na'vi into English.");
    expect(content).toContain('Input:\nOel ngati kameie, ma tsmukan.');
    expect(content).not.toContain('Dictionary entries');
    expect(content.match(/^Na'vi: /gm)).toHaveLength(5);
    expect(content).toMatch(/^Oel: oe \[pn\] -l "/m);
    expect(content).toMatch(/^kameie,: kame \[v:tr\] ‹ei› "/m);
    expect(content).toMatch(/^tsmukan\.: tsmukan \[n\] "/m);
  });

  it('keeps a standalone ! in the text with no placeholder', async () => {
    const { generate, calls } = fake('I see you!');
    const result = await fromNavi('oel ngati kameie !', generate);
    expect(result).toMatchObject({ status: 'validated', translation: 'I see you!', unverifiedInput: [] });
    expect(calls[0]!.content).toContain('Input:\noel ngati kameie !');
    expect(calls[0]!.content).not.toContain('⟦');
    expect(calls[0]!.content).not.toContain('Placeholders:');
  });

  it('stops at no_words for an input that is only !, without calling the model', async () => {
    const { generate, calls } = fake('anything');
    const result = await fromNavi('!', generate);
    expect(result).toMatchObject({ status: 'unvalidated', unverifiedInput: [] });
    expect(result.errors.map((e) => e.code)).toEqual(['no_words']);
    expect(result).not.toHaveProperty('translation');
    expect(result.breakdown).toEqual([]);
    expect(calls).toHaveLength(0);
  });

  it('returns validation_unavailable without calling the model when Reykunyu fails', async () => {
    const { generate, calls } = fake('anything');
    const result = await fromNavi('oel ngati kameie', generate, down);
    expect(result).toMatchObject({ status: 'validation_unavailable', unverifiedInput: [] });
    expect(result.errors).toEqual([expect.objectContaining({ code: 'upstream', reason: 'timeout' })]);
    expect(result).not.toHaveProperty('translation');
    expect(result).not.toHaveProperty('breakdown');
    expect(calls).toHaveLength(0);
  });

  it('hides an unknown word behind a placeholder and restores it in place', async () => {
    const { generate, calls } = fake('You have ⟦1⟧ children?');
    const result = await fromNavi(MIXED, generate, mixed);
    const content = calls[0]!.content;
    expect(content).toContain("Input:\n⟦1⟧ 'itu lu ngar?\n\nPlaceholders: ⟦1⟧\n");
    expect(content).toContain('⟦1⟧: not in the dictionary');
    expect(content).not.toContain('Polpxaya');
    expect(result).toMatchObject({
      status: 'unvalidated',
      translation: 'You have Polpxaya children?',
      unverifiedInput: [{ unit: 0, text: 'Polpxaya', at: 9 }],
    });
    expect(result.errors.map((e) => e.code)).toEqual(['unknown_word']);
    expect(result.breakdown?.[0]).toMatchObject({ surface: 'Polpxaya', reading: null, unverified: true, errors: [{ code: 'unknown_word' }] });
    expect(result.breakdown?.slice(1).map((c) => c.unverified)).toEqual([false, false, false]);
  });

  it('returns an input of only unknown words as written, with no model call', async () => {
    const { generate, calls } = fake('never used');
    const result = await fromNavi('zorkanit', generate);
    expect(calls).toHaveLength(0);
    expect(result).toMatchObject({
      status: 'unvalidated',
      translation: 'zorkanit',
      errors: [expect.objectContaining({ code: 'unknown_word', unit: 0 })],
      untranslatable: [],
      unverifiedInput: [{ unit: 0, text: 'zorkanit', at: 0 }],
      breakdown: [{ surface: 'zorkanit', reading: null, unverified: true }],
    });
  });

  it('does the same for a misspelt word alone, and keeps its hint', async () => {
    const { generate, calls } = fake('never used');
    const result = await fromNavi('kaeiyme', generate);
    expect(calls).toHaveLength(0);
    expect(result).toMatchObject({ translation: 'kaeiyme', errors: [{ code: 'corrected_form', hint: expect.stringContaining('kameie') }] });
  });

  it('marks the card of a withheld span unverified too', async () => {
    const { generate } = fake('The thing is here.');
    const result = await fromNavi(MIXED, generate, mixed);
    expect(result.breakdown?.[0]).toMatchObject({ surface: 'Polpxaya', unverified: true });
  });

  it.each([
    ['drops the placeholder', 'The thing is here.', 'lost'],
    ['repeats it', 'The ⟦1⟧ is ⟦1⟧.', 'repeated'],
    ['writes the word itself', 'The Polpxaya is here.', 'lost'],
    ['writes a guess', 'The sword is here.', 'lost'],
  ])('withholds the translation when the model %s', async (_, sentence, said) => {
    const { generate } = fake(sentence);
    const result = await fromNavi(MIXED, generate, mixed);
    expect(result).not.toHaveProperty('translation');
    expect(result).toMatchObject({ status: 'unvalidated', unverifiedInput: [{ unit: 0, text: 'Polpxaya', at: null }] });
    const placeholder = result.errors.filter((e) => e.code === 'placeholder');
    expect(placeholder).toHaveLength(1);
    expect(placeholder[0]).toMatchObject({ unit: 0, message: expect.stringContaining(said) });
    expect(result.breakdown?.[0]?.errors.map((e) => e.code)).toEqual(['placeholder', 'unknown_word']);
  });

  it('withholds the translation when the model invents a placeholder', async () => {
    const { generate } = fake('The ⟦1⟧ and the ⟦2⟧.');
    const result = await fromNavi(MIXED, generate, mixed);
    expect(result).not.toHaveProperty('translation');
    expect(result.errors).toContainEqual({ code: 'placeholder', unit: null, message: expect.stringContaining('⟦2⟧') });
  });
});

describe('a blank translation from Na\'vi', () => {
  it.each(['', '  '])('is a schema error, not a validated translation (%j)', async (blank) => {
    const { generate } = fake(blank);
    await expect(fromNavi('oel ngati kameie', generate)).rejects.toMatchObject({ kind: 'schema' });
  });
});
