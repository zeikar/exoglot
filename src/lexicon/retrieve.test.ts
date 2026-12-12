// On the real snapshot, data/lexicon.json.
import { describe, expect, it } from 'vitest';
import { RETRIEVAL_CAP } from '../config.ts';
import type { Keyword } from '../lang/index.ts';
import { englishKeywords } from '../lang/en.ts';
import { retrieve } from './retrieve.ts';

const kw = (...words: string[]): Keyword[] => words.map((word) => ({ word, forms: [word] }));
const words = (r: ReturnType<typeof retrieve>) => r.entries.map((e) => e.word);

describe('retrieve', () => {
  it('returns kame and tse\'a for see', () => {
    expect(words(retrieve(kw('see'), 'see'))).toEqual(expect.arrayContaining(['kame', "tse'a"]));
  });

  it('ranks a gloss that is the keyword above one that only contains it', () => {
    const r = words(retrieve(kw('see'), ''));
    expect(r.indexOf('kame')).toBeLessThan(2);
    expect(r.indexOf("tse'a")).toBeLessThan(2);
  });

  it('returns the entry of a Na\'vi headword typed in the input', () => {
    expect(words(retrieve([], 'I saw an ikran today'))).toContain('ikran');
    expect(words(retrieve([], 'Kame!'))).toContain('kame');
  });

  it('reads an English word that is also a Na\'vi headword as English when a gloss has it as a sense', () => {
    const input = 'Which way is the river?';
    const r = words(retrieve(englishKeywords(input), input));
    expect(r).toContain("fya'o");
    // The Na'vi `way` ("song") is not matched at all, so it can't rank above fya'o.
    expect(r).not.toContain('way');
  });

  it('still matches a Na\'vi word typed into English text', () => {
    for (const [input, word] of [['I saw an ikran today', 'ikran'], ['Kame!', 'kame'], ['Toruk!', 'torùk']]) {
      expect(words(retrieve(englishKeywords(input!), input!)), input).toContain(word);
    }
  });

  it('reaches a dictionary form through the English mapping', () => {
    expect(words(retrieve(englishKeywords('They were hunting.'), 'They were hunting.'))).toContain('taron');
  });

  it('stays within the cap with 40 keywords, and every keyword with a match keeps an entry', () => {
    const many = kw(
      'see', 'hunt', 'tree', 'river', 'mother', 'brother', 'sister', 'fire', 'water', 'eat',
      'drink', 'sleep', 'run', 'fly', 'bow', 'arrow', 'forest', 'mountain', 'sky', 'sun',
      'moon', 'star', 'friend', 'home', 'song', 'speak', 'teach', 'learn', 'give', 'take',
      'good', 'bad', 'big', 'small', 'fast', 'slow', 'happy', 'sad', 'old', 'new',
    );
    const r = retrieve(many, many.map((k) => k.word).join(' '));
    expect(r.entries.length).toBeLessThanOrEqual(RETRIEVAL_CAP);
    for (const k of many) {
      if (r.unmatched.includes(k.word)) continue;
      const alone = retrieve([k], '').entries;
      // A keyword whose matches the rules block names alone keeps none, and needs none.
      if (alone.length === 0) continue;
      expect(alone.some((e) => r.entries.includes(e)), k.word).toBe(true);
    }
  });

  it('reports a keyword with no match', () => {
    expect(retrieve(kw('see', 'smartphone'), '').unmatched).toEqual(['smartphone']);
  });

  it('never returns an unofficial entry, an affix or a word the rules block names', () => {
    const r = retrieve(kw('see', 'you', 'not', 'in', 'plural', 'this', 'thing', 'be', 'with', 'want'), 'oe nga ke ay- lu');
    expect(r.entries.length).toBeGreaterThan(0);
    for (const e of r.entries) {
      expect(e.status).not.toBe('unofficial');
      expect(e.type.startsWith('aff:')).toBe(false);
    }
    expect(words(r)).not.toEqual(expect.arrayContaining(['oe']));
    expect(words(r)).not.toContain('nga');
    expect(words(r)).not.toContain('ke');
    expect(words(r)).not.toContain('lu');
  });
});
