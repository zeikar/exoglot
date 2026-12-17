import { describe, expect, it } from 'vitest';
import { getLanguage } from '../lang/index.ts';
import { GAP_PREFIX, KEYWORD_PREFIX } from '../lang/keywords.ts';
import { diskCache } from '../morphology/cache.ts';
import { ReykunyuMorphology } from '../morphology/reykunyu.ts';
import type { Morphology, Unit } from '../morphology/types.ts';
import { KEYWORD_TIMEOUT_MS, REPAIR_TIMEOUT_MS } from '../config.ts';
import { LlmError, type Generate, type GenerateRequest } from './llm.ts';
import { translate, type Grounding, type Repair } from './pipeline.ts';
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

// Answers the keyword call with `keywords` and the translation call with the rest. `calls` holds
// the translation calls, `keywordCalls` the keyword ones.
function fake(sentence: string, tokens: Token[] = [], untranslatable: Translation['untranslatable'] = [], keywords: string[] = ['see']) {
  const calls: GenerateRequest<unknown>[] = [];
  const keywordCalls: GenerateRequest<unknown>[] = [];
  const generate: Generate = async (request) => {
    if (request.schemaName === 'plan') return { output: request.schema.parse({ parts: [] }), model: request.model, usage };
    (request.schemaName === 'keywords' ? keywordCalls : calls).push(request);
    const output = request.schemaName === 'keywords' ? { keywords, names: [] } : { sentence, tokens, untranslatable };
    return { output: request.schema.parse(output), model: request.model, usage };
  };
  return { generate, calls, keywordCalls };
}

const toNavi = (generate: Generate, morphology: Morphology = replay) =>
  translate({ text: 'I see you.', direction: 'to_navi' }, { generate, morphology, model: MODEL });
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
    expect(calls[0]!.content).toContain("Translate the input into Na'vi. It may be in any language");
    expect(calls[0]!.content).toContain('I see you.');
  });

  it("grounds the input with the model's keywords, retrieved entries and train examples", async () => {
    const { generate, calls, keywordCalls } = fake('oel ngati kameie', seeYou, [], ['see', 'I', 'you']);
    const seen: Grounding[] = [];
    await translate({ text: 'I see you.', direction: 'to_navi' }, { generate, morphology: replay, model: MODEL, onGrounding: (g) => seen.push(g) });
    expect(keywordCalls).toHaveLength(1);
    expect(calls).toHaveLength(1);
    const content = calls[0]!.content;
    expect(content).toMatch(/^Dictionary entries:\n/m);
    expect(content).toMatch(/^kame\|v:tr\|k\.am\.e\|/m);
    expect(content).toMatch(/^tse'a\|v:tr\|/m);
    expect(content.match(/^English: /gm)).toHaveLength(5);
    // `I` and `you` are pronouns the rules block carries: no keyword, no entry.
    expect(seen).toEqual([{ keywords: ['see'], retrieval: expect.objectContaining({ unmatched: [] }) }]);
    expect(content).not.toMatch(/^oe\|/m);
  });

  it('asks for keywords the same way whatever the language, through the same seam with its own deadline', async () => {
    for (const text of ['I see you.', '당신이 보여요.']) {
      const { generate, calls, keywordCalls } = fake('oel ngati kameie', seeYou);
      await translate({ text, direction: 'to_navi' }, { generate, morphology: replay, model: MODEL });
      expect(keywordCalls).toEqual([expect.objectContaining({ model: MODEL, prefix: KEYWORD_PREFIX, timeoutMs: KEYWORD_TIMEOUT_MS, content: `Text:\n${text}` })]);
      expect(calls[0]!.content).not.toMatch(/Translate from|Korean/);
      expect(calls[0]!.content).toMatch(/^kame\|v:tr\|/m);
    }
  });

  it("does not read a Spanish word as the Na'vi headword it is spelled like, but finds a Na'vi word the keywords name", async () => {
    const { generate, calls } = fake('oel ngati kameie', seeYou, [], ['see', 'kame']);
    await translate({ text: 'Te veo (kame), mi hermana.', direction: 'to_navi' }, { generate, morphology: replay, model: MODEL });
    expect(calls[0]!.content).toMatch(/^kame\|v:tr\|/m);
    expect(calls[0]!.content).not.toMatch(/^(mi|te)\|/m);
  });

  it("does not read an English keyword as Na'vi unless it stands in the input as a word", async () => {
    const entries = async (text: string, keywords: string[]) => {
      const { generate, calls } = fake('oel ngati kameie', seeYou, [], keywords);
      await translate({ text, direction: 'to_navi' }, { generate, morphology: replay, model: MODEL });
      return calls[0]!.content;
    };
    // Na'vi `pay` is "water", `run` is "find" and `way` is "song".
    expect(await entries('Tengo que pagar el pescado.', ['pay', 'fish'])).not.toMatch(/^pay\|/m);
    expect(await entries('Je dois payer.', ['pay'])).not.toMatch(/^pay\|/m);
    expect(await entries('Er ist weggelaufen.', ['run away'])).not.toMatch(/^run\|/m);
    expect(await entries("J'ai vu l'olo'eyktan.", ["olo'eyktan", 'see'])).toMatch(/^olo'eyktan\|/m);
    expect(await entries('私はkameが好きです。', ['kame', 'like'])).toMatch(/^kame\|/m);
    // An English word that is also a Na'vi headword stands in English input, and is read as English.
    expect(await entries('Which way is the river?', ['way', 'river'])).not.toMatch(/^way\|/m);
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

describe('sending a failed answer back', () => {
  type Answer = Translation | Error;
  const answer = (sentence: string, tokens: Token[] = [], untranslatable: Translation['untranslatable'] = []): Translation => ({ sentence, tokens, untranslatable });
  const caseError = answer('oe ngati kameie', [token('oe', 'oe', [], 'pn'), ...seeYou.slice(1)]);
  const right = answer('oel ngati kameie', seeYou);

  // Gives the answers in order, and fails on a call past the last.
  async function run(answers: Answer[], morphology: Morphology = replay, gapWords: string[] | Error = [], text = 'I see you.', names: { part: string; english: string; navi: string }[] = []) {
    const calls: GenerateRequest<unknown>[] = [];
    const repairs: Repair[] = [];
    const generate: Generate = async (request) => {
      if (request.prefix === GAP_PREFIX) {
        if (gapWords instanceof Error) throw gapWords;
        return { output: request.schema.parse({ keywords: gapWords, names }), model: request.model, usage };
      }
      if (request.schemaName === 'keywords') return { output: request.schema.parse({ keywords: ['see'] }), model: request.model, usage };
      if (request.schemaName === 'plan') return { output: request.schema.parse({ parts: [] }), model: request.model, usage };
      calls.push(request);
      const next = answers[calls.length - 1];
      if (!next) throw new Error('one call too many');
      if (next instanceof Error) throw next;
      return { output: request.schema.parse(next), model: request.model, usage };
    };
    const result = await translate(
      { text, direction: 'to_navi' },
      { generate, morphology, model: MODEL, onRepair: (r) => repairs.push(r) },
    );
    return { result, calls, repairs };
  }

  it('returns the second answer when it checks out, and reports the first', async () => {
    const { result, calls, repairs } = await run([caseError, right]);
    expect(result).toMatchObject({ status: 'validated', sentence: 'oel ngati kameie', errors: [] });
    expect(repairs).toMatchObject([{ outcome: 'used', first: { status: 'unvalidated', sentence: 'oe ngati kameie' } }]);
    // The same request, with the answer and the finding after it.
    expect(calls[1]).toMatchObject({ prefix: calls[0]!.prefix, schemaName: 'translation', timeoutMs: REPAIR_TIMEOUT_MS });
    expect(calls[1]!.content.startsWith(calls[0]!.content)).toBe(true);
    expect(calls[1]!.content).toContain(JSON.stringify(caseError));
    expect(calls[1]!.content).toMatch(/^- In "kameie": with a transitive verb/m);
  });

  it('tells the model what the readings of a misdescribed or misspelled word mean', async () => {
    const misdescribed = answer('oel ngati kameie', [...seeYou.slice(0, 2), token('kameie', 'kame', [], 'v:tr')]);
    expect((await run([misdescribed, right])).calls[1]!.content).toMatch(/Readings: kameie = kame ‹ei› \(v:tr, see,/);
    const misspelled = answer('kaeiyme', [token('kaeiyme', 'kame', ['‹ei›'], 'v:tr')]);
    expect((await run([misspelled, right])).calls[1]!.content).toMatch(/Readings: kameie = kame ‹ei› \(v:tr, see,/);
    expect((await run([answer('bay', [token('bay', 'pxay', [], 'adj')]), right])).calls[1]!.content).toContain('Forest spelling: pxay');
  });

  it('keeps the first answer when the second is no better, and never asks a third time', async () => {
    const { result, calls, repairs } = await run([caseError, answer('zorkanit', [token('zorkanit', 'zorkanit')])]);
    expect(result).toMatchObject({ sentence: 'oe ngati kameie' });
    expect(calls).toHaveLength(2);
    expect(repairs).toMatchObject([{ outcome: 'kept' }]);
  });

  it('takes a second answer that is still wrong when it got further, or is as far with fewer errors', async () => {
    const draft = answer('zorkanit', [token('zorkanit', 'zorkanit')]);
    expect((await run([draft, caseError])).result).toMatchObject({ status: 'unvalidated', sentence: 'oe ngati kameie' });
    const twice = answer('oel ngati kameie', [token('oel', 'nga'), token('ngati', 'oe'), seeYou[2]!]);
    const once = answer('oel ngati kameie', [token('oel', 'nga'), ...seeYou.slice(1)]);
    const fewer = await run([twice, once]);
    expect(fewer.result.errors).toHaveLength(1);
    expect(fewer.repairs).toMatchObject([{ outcome: 'used' }]);
    // As many errors as before is no better.
    expect((await run([once, once])).repairs).toMatchObject([{ outcome: 'kept' }]);
  });

  it('keeps the checked first answer when Reykunyu cannot check the second', async () => {
    let asked = 0;
    const flaky: Morphology = { analyze: (s) => (asked++ === 0 ? replay.analyze(s) : down.analyze(s)) };
    const { result, repairs } = await run([caseError, right], flaky);
    expect(result).toMatchObject({ status: 'unvalidated', sentence: 'oe ngati kameie' });
    expect(repairs).toMatchObject([{ outcome: 'unchecked' }]);
  });

  it('passes on an error about the whole sentence, and no readings for a case error', async () => {
    const unspelled = answer('oel ngati kameie', seeYou.slice(1));
    expect((await run([unspelled, right])).calls[1]!.content).toMatch(/^- the claimed tokens do not spell the sentence/m);
    expect((await run([caseError, right])).calls[1]!.content).not.toContain('Readings:');
  });

  it('does not take an empty answer for a better one', async () => {
    const { result } = await run([answer('zorkanit', [token('zorkanit', 'zorkanit')]), answer('', [], [{ concept: 'all of it', reason: 'no word' }])]);
    expect(result).toMatchObject({ draft: 'zorkanit' });
  });

  it('keeps the first answer when the second call fails, but lets any other error through', async () => {
    const { result, repairs } = await run([caseError, new LlmError('timeout', 'too slow')]);
    expect(result).toMatchObject({ status: 'unvalidated', sentence: 'oe ngati kameie' });
    expect(repairs).toMatchObject([{ outcome: 'timeout' }]);
    await expect(run([caseError, new Error('a bug')])).rejects.toThrow('a bug');
    // A refused key fails every call alike, so it is not hidden behind the first answer.
    await expect(run([caseError, new LlmError('auth', 'bad key')])).rejects.toThrow('bad key');
  });

  describe('a concept left out', () => {
    const gap = (concept: string) => [{ concept, reason: 'no word' }];
    const partial = answer('oel ngati kameie', seeYou, gap('brother'));
    const filled = answer('Oel ngati kameie, ma tsmukan.', [token('Oel', 'oe', ['-l'], 'pn'), ...seeYou.slice(1), token('ma', 'ma', [], 'part'), token('tsmukan', 'tsmukan')]);

    it('is looked up again, and what is found goes back with the answer, even a validated one', async () => {
      const { result, calls, repairs } = await run([partial, filled]);
      expect(calls).toHaveLength(2);
      expect(calls[1]!.content).toMatch(/^tsmukan\|/m);
      expect(calls[1]!.content).not.toContain('analyzer checked it');
      expect(result).toMatchObject({ status: 'validated', sentence: filled.sentence, untranslatable: [] });
      expect(repairs).toMatchObject([{ outcome: 'used', first: { status: 'validated', untranslatable: gap('brother') } }]);
    });

    it('goes back in the same call as an error', async () => {
      const { calls } = await run([{ ...caseError, untranslatable: gap('goggles') }, right]);
      expect(calls).toHaveLength(2);
      expect(calls[1]!.content).toContain('analyzer checked it');
      expect(calls[1]!.content).toMatch(/^renten\|/m);
      expect(calls[1]!.content.match(/Write the whole answer again/g)).toHaveLength(1);
    });

    it('is asked about again when its entry was there and overlooked, in whatever language it is named', async () => {
      const { calls } = await run([{ ...right, untranslatable: gap('보다') }, right], replay, ['see']);
      expect(calls[0]!.content).toMatch(/^kame\|/m);
      expect(calls[1]!.content.split('searched again')[1]).toMatch(/^kame\|/m);
    });

    it('is looked up among the Na\'vi words too when the input has it', async () => {
      const { calls } = await run([{ ...right, untranslatable: gap('renten') }, right], replay, [], 'I see renten.');
      expect(calls[1]!.content).toMatch(/^renten\|/m);
    });

    it('keeps its warning unless a word found for it is in the new answer', async () => {
      const goggles = { ...right, untranslatable: gap('goggles') };
      const bang = answer('oel ngati kameie !', [...seeYou, token('!', '!', [], 'punct')]);
      for (const second of [right, bang]) expect((await run([goggles, second])).result.untranslatable).toEqual(gap('goggles'));
      // An answer taken for its corrected error too.
      const corrected = await run([{ ...caseError, untranslatable: gap('goggles') }, right]);
      expect(corrected.result).toMatchObject({ status: 'validated', untranslatable: gap('goggles') });
    });

    it('keeps its warning when the word found was for another gap, beside a gap named since', async () => {
      const both = { ...partial, untranslatable: [...gap('brother'), ...gap('smartphone')] };
      expect((await run([both, filled])).result).toMatchObject({ sentence: filled.sentence, untranslatable: gap('smartphone') });
      const one = { ...partial, untranslatable: [...gap('goggles'), ...gap('smartphone')] };
      const corrected = await run([{ ...caseError, untranslatable: one.untranslatable }, { ...right, untranslatable: gap('tonight') }]);
      expect(corrected.result.untranslatable).toEqual([...gap('tonight'), ...one.untranslatable]);
      // Another name for a gap still listed is not a second one.
      expect((await run([both, { ...filled, untranslatable: gap('phone') }])).result.untranslatable).toEqual(gap('phone'));
    });

    it('is filled by a word found under another name', async () => {
      const { result } = await run([{ ...partial, untranslatable: gap('동생') }, filled], replay, ['brother']);
      expect(result.untranslatable).toEqual([]);
    });

    it('is not filled by a reading the answer did not mean, or a word inside a phrase', async () => {
      const harm = { ...answer('Po ftang.', [token('Po', 'po', [], 'pn'), token('ftang', 'ftang', [], 'v:in')]), untranslatable: gap('harm') };
      const hangs = answer('Po kur.', [token('Po', 'po', [], 'pn'), token('kur', 'kur', [], 'v:in')]);
      expect((await run([harm, hangs])).result.untranslatable).toEqual(gap('harm'));
      const gladly = { ...partial, untranslatable: gap('gladly') };
      const welcome = answer("zola'u nìprrte'", [token("zola'u", "za'u", ['‹ol›'], 'v:in'), token("nìprrte'", "nìprrte'", [], 'adv')]);
      const { result, calls } = await run([gladly, welcome]);
      expect(calls[1]!.content).toMatch(/^nìprrte'\|/m);
      expect(result.untranslatable).toEqual(gap('gladly'));
    });

    it('is not filled by an answer with no words or an unchecked one', async () => {
      const empty = answer('', [], gap('goggles'));
      expect((await run([empty, answer('')])).result.untranslatable).toEqual(gap('goggles'));
      const flaky: Morphology = { analyze: (s) => (s.trim() === '' ? replay.analyze(s) : down.analyze(s)) };
      const { result, repairs } = await run([empty, right], flaky);
      expect(result).toMatchObject({ untranslatable: gap('goggles') });
      expect(result.status).not.toBe('validation_unavailable');
      expect(repairs).toMatchObject([{ outcome: 'unchecked' }]);
    });

    it('stays left out when the dictionary has nothing new, the look-up fails, or the new answer is worse', async () => {
      const unknown = answer('oel ngati kameie', seeYou, gap('smartphone'));
      expect((await run([unknown])).result.untranslatable).toEqual(gap('smartphone'));
      expect((await run([{ ...right, untranslatable: gap('goggles') }], replay, new LlmError('timeout', 'too slow'))).result.untranslatable).toEqual(gap('goggles'));
      expect((await run([{ ...right, untranslatable: gap('goggles') }, caseError])).result).toMatchObject({ status: 'validated', untranslatable: gap('goggles') });
      await expect(run([{ ...right, untranslatable: gap('goggles') }], replay, new LlmError('auth', 'bad key'))).rejects.toThrow('bad key');
    });
  });

  describe('a name the dictionary does not have', () => {
    // `oel ngati kameie` with the names, which the dictionary does not know, in place of its pronouns.
    const strangers: Morphology = {
      async analyze(sentence) {
        const analysis = await replay.analyze('oel ngati kameie');
        if (!analysis.ok) throw new Error(analysis.failure.detail);
        const known = (w: string) => analysis.units.find((u) => u.tokens[0] === w);
        return { ok: true, units: sentence.split(' ').map((w): Unit => known(w) ?? { tokens: [w], kind: 'word', respelled: null, parses: [] }) };
      },
    };
    const name = (surface: string, lemma: string, affixes: string[]) => token(surface, lemma, affixes, 'n:pr');
    const minsu = { part: 'Minsu', english: 'Minsu', navi: 'Minsu' };
    const gap = [{ concept: 'Minsu', reason: 'no form' }];
    const named = answer('oel Minsuti kameie', [seeYou[0]!, name('Minsuti', 'Minsu', ['-ti']), seeYou[2]!]);

    it('is written by its sound when the first answer left it out, and is marked as a name', async () => {
      const { result, calls, repairs } = await run([{ ...right, untranslatable: gap }, named], strangers, [], 'I see Minsu.', [minsu]);
      expect(calls[1]!.content).toContain('- Minsu: Minsu');
      expect(calls[1]!.content).not.toMatch(/analyzer checked it|searched again/);
      expect(result).toMatchObject({ status: 'validated', caseCheck: 'passed', sentence: 'oel Minsuti kameie', untranslatable: [], warnings: [{ code: 'name', unit: 1 }] });
      expect(result.breakdown![1]).toMatchObject({ surface: 'Minsuti', reading: { root: 'Minsu', pos: 'n:pr', case: 'patientive', status: 'name', gloss: 'Minsu' }, pronunciation: 'min.su.ti' });
      expect(repairs).toMatchObject([{ outcome: 'used' }]);
    });

    it('takes off the list a gap that is the name with words around it, and not one that says more', async () => {
      for (const [concept, left] of [['at Minsu', []], ['Minsu stock', ['Minsu stock']], ['a minsu', ['a minsu']]] as const) {
        const { result } = await run([{ ...named, untranslatable: [{ concept, reason: 'no form' }] }], strangers, [], 'I see Minsu.', [minsu]);
        expect(result.untranslatable.map((g) => g.concept)).toEqual(left);
      }
    });

    it('needs no second answer when the first wrote it right, even if its list still has it', async () => {
      for (const untranslatable of [[], gap]) {
        const { result, calls } = await run([{ ...named, untranslatable }], strangers, [], 'I see Minsu.', [minsu]);
        expect(calls).toHaveLength(1);
        expect(result).toMatchObject({ status: 'validated', untranslatable: [], warnings: [{ code: 'name' }] });
      }
    });

    it('is corrected when the first answer spelled it as Na\'vi can not', async () => {
      const copied = answer('oel David kameie', [seeYou[0]!, name('David', 'David', []), seeYou[2]!]);
      const spelled = answer('oel Teyvitìti kameie', [seeYou[0]!, name('Teyvitìti', 'Teyvitì', ['-ti']), seeYou[2]!]);
      const { result, calls } = await run([copied, spelled], strangers, [], 'I see David.', [{ part: 'David', english: 'David', navi: 'Teyvitì' }]);
      expect(calls[1]!.content).toContain('- David: Teyvitì (agentive Teyvitìl, patientive Teyvitìt, dative Teyvitìr, genitive Teyvitìyä, topical Teyvitìri)');
      expect(result).toMatchObject({ status: 'validated', sentence: 'oel Teyvitìti kameie' });
    });

    it('is not lost to a correction, and is listed when no answer has it', async () => {
      const wrongCase = answer('oe Minsuti kameie', [token('oe', 'oe', [], 'pn'), name('Minsuti', 'Minsu', ['-ti']), seeYou[2]!]);
      const known: Morphology = { analyze: async (s) => (s.startsWith('oe ') ? { ok: true, units: [((await replay.analyze('oe ngati kameie')) as { units: Unit[] }).units[0]!, { tokens: ['Minsuti'], kind: 'word', respelled: null, parses: [] }, ((await replay.analyze('oe ngati kameie')) as { units: Unit[] }).units[2]!] } : strangers.analyze(s)) };
      expect((await run([wrongCase, right], known, [], 'I see Minsu.', [minsu])).result).toMatchObject({ sentence: 'oe Minsuti kameie', status: 'unvalidated' });
      const copied = answer('oel David kameie', [seeYou[0]!, name('David', 'David', []), seeYou[2]!]);
      const { result } = await run([copied, right], strangers, [], 'I see David.', [{ part: 'David', english: 'David', navi: 'Teyvitì' }]);
      expect(result).toMatchObject({ sentence: 'oel ngati kameie', untranslatable: [{ concept: 'David' }] });
      // A gap that only has the name among other words is something else (a david, not David).
      const other = { ...right, untranslatable: [{ concept: 'a david', reason: 'no word' }] };
      const both = await run([copied, other], strangers, [], 'I see David.', [{ part: 'David', english: 'David', navi: 'Teyvitì' }]);
      expect(both.result.untranslatable.map((g) => g.concept)).toEqual(['a david', 'David']);
    });

    it('is the whole name in order, whatever capitals the list gives it', async () => {
      const ny = { part: 'New York', english: 'New York', navi: 'Nu Yorkì' };
      const listed = { ...right, untranslatable: [{ concept: 'New York', reason: 'no form' }] };
      const two = (a: string, b: string, affixes: string[], lemmas: [string, string], pos: string) => ({
        ...answer(`oel ${a} ${b} kameie`, [seeYou[0]!, token(a, lemmas[0], [], pos), token(b, lemmas[1], affixes, pos), seeYou[2]!]),
        untranslatable: [{ concept: 'new york', reason: 'no form' }],
      });
      // One noun, so the case rule has its two arguments, however the model describes its words.
      for (const [lemmas, pos] of [[['Nu Yorkì', 'Nu Yorkì'], 'phr'], [['New York', 'New York'], 'n:pr'], [['Nu', 'Yorkì'], 'n:pr']] as [[string, string], string][]) {
        const { result } = await run([listed, two('Nu', 'Yorkìt', ['-t'], lemmas, pos)], strangers, [], 'I see New York.', [ny]);
        expect(result).toMatchObject({ status: 'validated', caseCheck: 'passed', untranslatable: [], warnings: [{ code: 'name', unit: 1 }] });
        expect(result.breakdown![1]).toMatchObject({ surface: 'Nu Yorkìt', reading: { root: 'Nu Yorkì', case: 'patientive' }, pronunciation: 'nu joɾ.kɪt̚' });
      }
      expect((await run([listed, two('Yorkì', 'Nut', ['-t'], ['Yorkì', 'Nu'], 'n:pr')], strangers, [], 'I see New York.', [ny])).result).toMatchObject({ sentence: 'oel ngati kameie', untranslatable: [{ concept: 'New York' }] });
    });

    it('is asked about whole when the first answer spells one of two words', async () => {
      const copied = answer('oel York Siti kameie', [seeYou[0]!, token('York', 'York Siti', [], 'phr'), token('Siti', 'York Siti', [], 'phr'), seeYou[2]!]);
      const { calls } = await run([copied, right], strangers, [], 'I see York City.', [{ part: 'York Siti', english: 'York City', navi: 'Yorkì Sìti' }]);
      expect(calls[1]!.content).toContain('- York Siti: Yorkì Sìti');
    });

    it('is asked about when the analyzer takes it for another word\'s spelling', async () => {
      const bay = answer('bay', [token('bay', 'Bay', [], 'n:pr')]);
      const { result, calls } = await run([bay, answer('Pey', [name('Pey', 'Pey', [])])], { analyze: async (s) => (s === 'bay' ? replay.analyze(s) : strangers.analyze(s)) }, [], 'Bay.', [{ part: 'Bay', english: 'Bay', navi: 'Pey' }]);
      expect(calls[1]!.content).toContain('- Bay: Pey');
      expect(result).toMatchObject({ sentence: 'Pey', warnings: [{ code: 'name', unit: 0 }] });
    });

    it('is spelled whole when it is two tokens, one of them spelled like another word', async () => {
      const heungmin = { part: 'Son Heung-min', english: 'Son Heung-min', navi: 'Son Hìng-min' };
      const sentence = (given: string, lemmas: [string, string]) => answer(`oel Son ${given}ti kameie`, [seeYou[0]!, name('Son', lemmas[0], []), name(`${given}ti`, lemmas[1], ['-ti']), seeYou[2]!]);
      const duties: Morphology = {
        async analyze(text) {
          const analysis = await strangers.analyze(text);
          const [noun] = ((await replay.analyze('Oe lu tute.')) as { units: Unit[] }).units.filter((u) => u.tokens[0] === 'tute.' || u.tokens[0] === 'tute');
          return analysis.ok ? { ok: true, units: analysis.units.map((u) => (u.tokens[0] === 'Son' ? { ...noun!, tokens: ['Son'] } : u)) } : analysis;
        },
      };
      for (const lemmas of [['Son', 'Hìngmin'], ['Son Hìngmin', 'Son Hìngmin'], ['Son Hìngmin', 'Hìngmin']] as [string, string][]) {
        const { result, calls } = await run([sentence('Heungmin', ['Son', 'Heung-min']), sentence('Hìngmin', lemmas)], duties, [], 'I see Son Heung-min.', [heungmin]);
        expect(calls[1]!.content).toContain('- Son Heung-min: Son Hìngmin');
        expect(result).toMatchObject({ status: 'validated', caseCheck: 'passed', warnings: [{ code: 'name', unit: 1 }] });
      }
    });

    it('fills no other gap, though a word of the dictionary is spelled like it', async () => {
      const gaps = [{ concept: 'Ran', reason: 'no form' }, { concept: 'password', reason: 'no form' }];
      const ran = answer('oel Ranit kameie', [seeYou[0]!, name('Ranit', 'Ran', ['-it']), seeYou[2]!]);
      const { result } = await run([{ ...right, untranslatable: gaps }, ran], strangers, ['ran'], 'I see Ran, password.', [{ part: 'Ran', english: 'Ran', navi: 'Ran' }]);
      expect(result).toMatchObject({ sentence: 'oel Ranit kameie', untranslatable: [{ concept: 'password' }] });
    });

    it('leaves a word of the dictionary that is spelled like it', async () => {
      const is = { ...answer('Oe lu tute.', [token('Oe', 'oe', [], 'pn'), token('lu', 'lu', [], 'v:cp'), token('tute', 'tute')]), untranslatable: [{ concept: 'Lu', reason: 'no form' }] };
      const { result } = await run([is, is], replay, [], 'Lu, I am a person.', [{ part: 'Lu', english: 'Lu', navi: 'Lu' }]);
      expect(result).toMatchObject({ caseCheck: 'passed', warnings: [], untranslatable: [{ concept: 'Lu' }] });
    });

    it('does not excuse another unknown word, nor a word not meant as a name', async () => {
      const typo = answer('oel Minzuti kameie', [seeYou[0]!, name('Minzuti', 'Minsu', ['-ti']), seeYou[2]!]);
      expect((await run([{ ...right, untranslatable: gap }, typo], strangers, [], 'I see Minsu.', [minsu])).result).toMatchObject({ sentence: 'oel ngati kameie', untranslatable: gap });
      const noun = answer('oel minsuti kameie', [seeYou[0]!, token('minsuti', 'minsu', ['-ti']), seeYou[2]!]);
      expect((await run([noun, noun], strangers, [], 'I see it.', [minsu])).result.status).toBe('unvalidated');
    });
  });

  it('does not ask again for a validated answer, one with no word, or one the dictionary could not check', async () => {
    expect((await run([right])).calls).toHaveLength(1);
    expect((await run([answer('')])).calls).toHaveLength(1);
    expect((await run([right], down)).calls).toHaveLength(1);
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
