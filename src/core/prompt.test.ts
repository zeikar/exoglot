import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { getLanguage } from '../lang/index.ts';
import type { LexiconEntry } from '../lexicon/format.ts';
import { foldNavi } from '../lexicon/format.ts';
import { diskCache } from '../morphology/cache.ts';
import { ReykunyuMorphology } from '../morphology/reykunyu.ts';
import type { Generate, GenerateRequest } from './llm.ts';
import { translate } from './pipeline.ts';
import { englishKeywords } from '../lang/en.ts';
import { KEYWORD_PREFIX } from '../lang/keywords.ts';
import { retrieve } from '../lexicon/retrieve.ts';
import { RULE_ENGLISH, RULE_NAVI } from '../lang/covered.ts';
import { rulesBlock, toNaviContent } from './prompt.ts';

const lexicon = JSON.parse(readFileSync(new URL('../../data/lexicon.json', import.meta.url), 'utf8')) as LexiconEntry[];
const replay = new ReykunyuMorphology(diskCache(new URL('../../test/fixtures/reykunyu/cases.json', import.meta.url), null).source);

const block = rulesBlock();
const hasWord = (text: string, word: string) =>
  new RegExp(`(^|[^\\p{L}'])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}'])`, 'iu').test(text);

describe('the rules block', () => {
  it('is byte-for-byte the same for requests that differ in direction, language and input', async () => {
    const prefixes: string[] = [];
    const generate: Generate = async <T,>(request: GenerateRequest<T>) => {
      prefixes.push(request.prefix);
      const output = request.schemaName === 'keywords' ? { keywords: ['see'] } : { sentence: 'oel ngati kameie', tokens: [], untranslatable: [] };
      return { output: request.schema.parse(output), model: request.model, usage: { uncachedInput: 0, cachedRead: 0, cacheWrite: 0, output: 0 } };
    };
    const deps = { generate, morphology: replay, model: 'test-model' };
    await translate({ text: 'I see you.', direction: 'to_navi' }, deps);
    await translate({ text: 'Oel ngati kameie, ma tsmukan.', direction: 'from_navi', language: getLanguage('ko')! }, deps);
    // The keyword call has its own prefix; the empty token list fails the first answer's check, so it is sent back once.
    expect(prefixes).toEqual([KEYWORD_PREFIX, block, block, block]);
  });

  it('names every English word the keywords leave out', () => {
    expect(RULE_ENGLISH.filter((w) => !hasWord(block, w))).toEqual([]);
  });

  it('names only real headwords, each of which it shows', () => {
    const heads = new Set(lexicon.map((e) => foldNavi(e.word)));
    expect(RULE_NAVI.filter((w) => !heads.has(w))).toEqual([]);
    expect(RULE_NAVI.filter((w) => !hasWord(block, w))).toEqual([]);
  });

  it('shows retrieved entries without ù', () => {
    const text = 'Lava came out.';
    const content = toNaviContent(text, retrieve(englishKeywords(text), text).entries, []);
    expect(content).toMatch(/^txekxumpay\|n\|\|/m);
    expect(content).not.toMatch(/ù/i);
  });

  it('writes no ù, which the Forest check rejects', () => {
    expect(block.replace('never ù', '')).not.toMatch(/ù/i);
  });

  it('marks as leniting exactly the adpositions the lexicon types adp:len', () => {
    const line = block.split('\n').find((l) => l.startsWith('- mì+'))!;
    const listed = line.slice(2).split(';').map((item) => item.trim().split(' ')[0]!);
    for (const item of listed) {
      const word = item.replace(/\+$/, '');
      const types = lexicon.filter((e) => foldNavi(e.word) === foldNavi(word) && e.type.startsWith('adp')).map((e) => e.type);
      expect(types, word).toEqual([item.endsWith('+') ? 'adp:len' : 'adp']);
    }
  });
});

describe('the negation rule', () => {
  it('gives the verb of a clause with a negative word its ke', () => {
    // Without the rule the model wrote "Kea 'eveng hahaw fìtseng" for "No child sleeps here", and it validated.
    const line = block.split('\n').find((l) => l.startsWith('- Negation is doubled.'))!;
    for (const word of ['kea', 'kawtu', "ke'u", 'kawkrr', 'kawtseng', "kaw'it"]) expect(hasWord(line, word), word).toBe(true);
    expect(line).toMatch(/its verb takes ke as well/);
  });

  it('puts ke and rä\'ä between the noun and si of a si-verb', () => {
    expect(block).toMatch(/srung ke si/);
    expect(block).toMatch(/srung rä'ä si/);
  });
});

describe('the affix claim rule', () => {
  it('tells the model to list an unspoken ay- on a short plural', () => {
    expect(block).toMatch(/sute[^.]*ay-/);
  });

  it('tells the model to copy each surface as written, not as the lemma spells it', () => {
    // A live "ma eylan" failed the structure check, its tokens not spelling the sentence; the likely
    // claim is `'eylan`, the lemma's spelling, since Reykunyu reads `eylan` only as the short plural.
    expect(block).toMatch(/`surface` the word copied letter for letter[^.]*`eylan`, not `tute`, `'eylan`/);
  });
});
