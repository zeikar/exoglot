// Describing a thing left out, with a fake model and a small fake analyzer: nothing reaches the network.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DESCRIBE_BUDGET_MS, PIPELINE_DEADLINE_MS } from '../config.ts';
import { GAP_PREFIX } from '../lang/keywords.ts';
import { bareWord } from './normalize.ts';
import type { Morphology, Parse, Unit } from '../morphology/types.ts';
import { firstSense, GUESS_PREFIX, PLAN_PREFIX } from './describe.ts';
import { LlmError, type Generate, type GenerateRequest } from './llm.ts';
import { translate } from './pipeline.ts';
import type { Translation } from './schema.ts';

// The words these tests use, each with one reading.
const WORDS: Record<string, [pos: string, gloss: string]> = {
  kxamakx: ['v:in', 'break, fail'],
  txawnulsrung: ['n', 'machine'],
  a: ['part', 'that (subclause marker)'],
  "'ärìp": ['v:tr', 'move'],
  yat: ['n', 'air'],
  tsmukan: ['n', 'brother'],
  lu: ['v:cp', 'be'],
  zoplo: ['n:pr', 'Zoplo'],
  tsmukanä: ['n', 'brother'],
};
// A word with two readings, of which a claim picks one.
const TWO: Record<string, Parse[]> = { kxe: [{ ...parseOf('kxe', 'n', 'apple') }, { ...parseOf('kxeb', 'n', 'pear') }] };
function parseOf(lemma: string, pos: string, gloss: string, surface = lemma): Parse {
  const noun = pos === 'n';
  const genitive = surface.endsWith('ä');
  return {
    lemma: genitive ? lemma.slice(0, -1) : lemma,
    pos,
    status: null,
    case: noun ? (genitive ? 'genitive' : 'subjective') : null,
    number: noun ? 'singular' : null,
    attributive: null,
    morphemes: genitive ? [{ kind: 'suffix', form: 'ä', slot: null, en: '(genitive case: possessive)', parts: [] }] : [],
    steps: [],
    unmapped: false,
    gloss,
    pronunciation: null,
    licenses: [surface],
    exact: true,
    corrected: null,
  } as Parse;
}
const parse = (word: string): Parse => parseOf(word, WORDS[word]![0], WORDS[word]![1], word);
const analyzer: Morphology = {
  analyze: async (sentence) => ({
    ok: true,
    units: sentence.split(' ').map((t): Unit => {
      const word = bareWord(t).toLowerCase();
      return { tokens: [t], kind: 'word', respelled: null, parses: TWO[word] ?? (word in WORDS ? [parse(word)] : []) };
    }),
  }),
};

const tokens = (sentence: string): Translation['tokens'] =>
  sentence
    .replace(/[.!?]$/, '')
    .split(' ')
    .map((w) => ({ surface: w, lemma: w.toLowerCase().replace(/ä$/, ''), pos: WORDS[w.toLowerCase()]?.[0] ?? 'n', intended_affixes: w.endsWith('ä') ? ['-ä'] : [] }));
const answer = (sentence: string, untranslatable: Translation['untranslatable'] = []): Translation => ({ sentence, tokens: tokens(sentence), untranslatable });
const phrase = (part: number, navi: string) => ({ part, navi, tokens: tokens(navi) });

const fan = { concept: 'fan', reason: 'no word' };
const broke = answer('Kxamakx.', [fan]);
const machine = phrase(1, "txawnulsrung a 'ärìp yat");
const fanPlan = [{ part: 1, thing: true, english: ['electric fan', 'fan'], description: 'machine that moves air', words: ['machine', 'move', 'air'] }];
const usage = { uncachedInput: 0, cachedRead: 0, cacheWrite: 0, output: 0 };

// `first` is the translation; `phrases` what the writer gives; `guesses` what a reader takes each
// phrase for, read as "machine that moves air" unless given.
function model(
  first: Translation,
  phrases: ReturnType<typeof phrase>[],
  guesses: (string | { reading: string; thing: string })[],
  opts: { plan?: typeof fanPlan; fail?: Error } = {},
) {
  const calls: GenerateRequest<unknown>[] = [];
  const generate: Generate = async (request) => {
    calls.push(request);
    const reply = (output: unknown) => ({ output: request.schema.parse(output), model: request.model, usage });
    if (request.prefix === GAP_PREFIX) return reply({ keywords: [], names: [] });
    if (request.schemaName === 'keywords') return reply({ keywords: ['break'] });
    if (request.prefix === PLAN_PREFIX) return reply({ parts: opts.plan ?? fanPlan });
    if (request.schemaName === 'phrases') {
      if (opts.fail) throw opts.fail;
      return reply({ phrases });
    }
    if (request.prefix === GUESS_PREFIX) {
      const guess = guesses.shift();
      if (guess === undefined) throw new Error('one guess too many');
      return reply(typeof guess === 'string' ? { reading: 'machine that moves air', thing: guess } : guess);
    }
    // A second look-up may find entries for the gap, and the repair answers as the first did.
    return reply(first);
  };
  const run = (g: Generate = generate) => translate({ text: 'The fan broke.', direction: 'to_navi' }, { generate: g, morphology: analyzer, model: 'test-model' });
  return { run, generate, of: (name: string) => calls.filter((c) => c.schemaName === name) };
}

afterEach(() => vi.restoreAllMocks());

describe('firstSense', () => {
  it.each([
    ['thing (object, fact, abstraction)', 'thing'],
    ['wild, natural (something in its original state)', 'wild'],
    ['home; house', 'home'],
  ])('reads %s as %s', (gloss, sense) => {
    expect(firstSense(gloss)).toBe(sense);
  });
});

describe("a thing with no Na'vi word", () => {
  it('is read from every exact reading of a word, not only the one the writer claimed, with a genitive told as the possessor', async () => {
    const { run, of } = model(broke, [phrase(1, 'tsmukanä kxe')], ['fan']);
    await run();
    expect(of('guess')[0]!.content).toBe('Words:\n1. brother; genitive, the possessor; -ä (genitive case: possessive)\n2. apple / pear');
  });

  it('is shown with the meanings of its words in order, the genitive as "of", whatever the reader made of them', async () => {
    const { run } = model(broke, [phrase(1, 'tsmukanä kxe')], [{ reading: "apple's brother", thing: 'fan' }]);
    expect((await run()).untranslatable[0]!.described).toEqual({ navi: 'tsmukanä kxe', literal: 'of brother · apple' });
  });

  it('is shown without the quotation marks its writer put around it', async () => {
    const { run } = model(broke, [{ part: 1, navi: '"tsmukanä kxe"', tokens: tokens('tsmukanä kxe') }], [{ reading: "apple's brother", thing: 'fan' }]);
    expect((await run()).untranslatable[0]!.described!.navi).toBe('tsmukanä kxe');
    const inside = model(broke, [{ part: 1, navi: 'tsmukanä (kxe)', tokens: tokens('tsmukanä kxe') }], [{ reading: "apple's brother", thing: 'fan' }]);
    expect((await inside.run()).untranslatable[0]!.described!.navi).toBe('tsmukanä kxe');
  });

  it('is not read when the phrase fails the check, as when its tokens do not match its words', async () => {
    const m = model(broke, [{ part: 1, navi: "txawnulsrung a 'ärìp yat", tokens: [] }], []);
    expect((await m.run()).untranslatable).toEqual([fan]);
    expect(m.of('guess')).toHaveLength(0);
  });

  it('keeps one description when the reader of another times out', async () => {
    const two = [fan, { concept: 'radio', reason: 'no word' }];
    const plan = [fanPlan[0]!, { part: 2, thing: true, english: ['radio'], description: 'machine that talks', words: [] }];
    const m = model(answer('Kxamakx.', two), [machine, phrase(2, 'txawnulsrung')], [], { plan });
    let n = 0;
    const one: Generate = async (request) => {
      if (request.prefix !== GUESS_PREFIX) return m.generate(request);
      if (n++ === 1) throw new LlmError('timeout', 'slow');
      return { output: request.schema.parse({ reading: 'machine that moves air', thing: 'fan' }), model: request.model, usage };
    };
    expect((await m.run(one)).untranslatable).toMatchObject([{ concept: 'fan', described: { navi: "txawnulsrung a 'ärìp yat" } }, { concept: 'radio' }]);
  });

  it('is described beside the answer, which stays as it was, when a reader who sees only the meanings of its words names it', async () => {
    const { run, of } = model(broke, [machine], [{ reading: 'a machine that moves the air', thing: 'fan' }]);
    expect(await run()).toMatchObject({
      status: 'validated',
      sentence: 'Kxamakx.',
      untranslatable: [{ ...fan, described: { navi: "txawnulsrung a 'ärìp yat", literal: 'machine · that · move · air' } }],
    });
    // The reader gets the dictionary's meanings, not what the writer meant.
    expect(of('guess')[0]!.content).toBe('Words:\n1. machine\n2. that (subclause marker)\n3. move\n4. air');
    // The writer sees the text and the description, not the first prompt.
    expect(of('phrases')[0]!.content).toContain('Text:\nThe fan broke.');
    expect(of('phrases')[0]!.content).toContain('1. fan: machine that moves air');
    expect(of('plan')[0]!.content).toContain('Parts:\n1. fan');
    expect(of('phrases')[0]!.content).toMatch(/^txawnulsrung\|n\|/m);
    // Each call has only what is left of the step's time.
    for (const c of [...of('plan'), ...of('phrases'), ...of('guess')]) expect(c.timeoutMs).toBeLessThanOrEqual(DESCRIBE_BUDGET_MS);
  });

  it('is left out when the reader names something else, a broader thing, a word sharing its stem, or gives no reading', async () => {
    for (const guess of ['hair dryer', 'machine', 'fa', { reading: ' ', thing: 'fan' }]) {
      expect((await model(broke, [machine], [guess]).run()).untranslatable).toEqual([fan]);
    }
    expect((await model(broke, [machine], ['Fans']).run()).untranslatable[0]!.described).toBeDefined();
  });

  it('is matched to its gap by number, whatever language the gap is named in', async () => {
    const gap = { concept: '선풍기', reason: 'no word' };
    const { run } = model(answer('Kxamakx.', [gap]), [machine], ['fan']);
    expect((await run()).untranslatable).toMatchObject([{ concept: '선풍기', described: { navi: "txawnulsrung a 'ärìp yat" } }]);
    // A number with no gap, or given twice, is not taken.
    const odd = model(broke, [], [], { plan: [{ ...fanPlan[0]!, part: 2 }] });
    await odd.run();
    expect(odd.of('phrases')).toHaveLength(0);
  });

  it('is not tried for an action, a state or a clause', async () => {
    const { run, of } = model(broke, [], [], { plan: [{ ...fanPlan[0]!, thing: false }] });
    expect((await run()).untranslatable).toEqual([fan]);
    expect(of('phrases')).toHaveLength(0);
  });

  it('is not read with a word the dictionary does not know exactly, or a proper noun', async () => {
    for (const navi of ['txawnulsrung lefngap', 'txawnulsrung zoplo']) {
      const m = model(broke, [phrase(1, navi)], []);
      expect((await m.run()).untranslatable).toEqual([fan]);
      expect(m.of('guess')).toHaveLength(0);
    }
  });

  it('is tried for three things at most', async () => {
    const gaps = ['fan', 'radio', 'lamp', 'clock'].map((concept) => ({ concept, reason: 'no word' }));
    const plan = gaps.map(({ concept }, i) => ({ part: i + 1, thing: true, english: [concept], description: 'a machine', words: [] }));
    const { run, of } = model(answer('Kxamakx.', gaps), [], [], { plan });
    await run();
    expect(of('phrases')[0]!.content).toContain('3. lamp: a machine');
    expect(of('phrases')[0]!.content).not.toContain('clock:');
  });

  it('does not count a reader that answers after the time is up', async () => {
    const m = model(broke, [machine], ['fan']);
    let now = Date.now();
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    const slow: Generate = async (request) => {
      const reply = await m.generate(request);
      if (request.prefix === GUESS_PREFIX) now += DESCRIBE_BUDGET_MS;
      return reply;
    };
    const result = await m.run(slow);
    expect(result).toMatchObject({ sentence: 'Kxamakx.' });
    expect(result.untranslatable).toEqual([fan]);
  });

  it('is not described in a draft, or when the request has not the time for it', async () => {
    const drafted = model(answer('Kxamakx tsawke.', [fan]), [], []);
    expect(await drafted.run()).toMatchObject({ draft: 'Kxamakx tsawke.' });
    expect(drafted.of('plan')).toHaveLength(0);
    const late = model(broke, [], []);
    const start = Date.now();
    vi.spyOn(Date, 'now').mockReturnValueOnce(start).mockReturnValue(start + PIPELINE_DEADLINE_MS - DESCRIBE_BUDGET_MS + 1);
    expect((await late.run()).untranslatable).toEqual([fan]);
    expect(late.of('plan')).toHaveLength(0);
  });

  it('gives the answer as it was when a call fails, and lets a refused key through', async () => {
    expect(await model(broke, [], [], { fail: new LlmError('timeout', 'no response') }).run()).toMatchObject({ sentence: 'Kxamakx.', untranslatable: [fan] });
    await expect(model(broke, [], [], { fail: new LlmError('auth', 'bad key') }).run()).rejects.toMatchObject({ kind: 'auth' });
  });

  it('throws a failure the answer cannot stand through even when a reader before it timed out', async () => {
    const two = [fan, { concept: 'radio', reason: 'no word' }];
    const plan = [fanPlan[0]!, { part: 2, thing: true, english: ['radio'], description: 'machine that talks', words: [] }];
    const stop = new Error('budget spent');
    for (const failures of [[new LlmError('timeout', 'slow'), stop], [stop, new LlmError('timeout', 'slow')]]) {
      const m = model(answer('Kxamakx.', two), [machine, phrase(2, 'txawnulsrung')], [], { plan });
      const reject = [...failures];
      const failing: Generate = async (request) => {
        if (request.prefix === GUESS_PREFIX) throw reject.shift();
        return m.generate(request);
      };
      await expect(m.run(failing)).rejects.toBe(stop);
    }
  });
});
