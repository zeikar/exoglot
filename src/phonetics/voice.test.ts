import { beforeAll, describe, expect, it } from 'vitest';
import { toIpa } from './ipa.ts';

// The built voice, loaded the way the worker loads it. It is plain JavaScript with no types.
const at = (file: string) => new URL(`../../web/public/speech/${file}`, import.meta.url).href;

let toPhonemes: (ipa: string) => string[];
let speak: (ipa: string) => Int16Array;

beforeAll(async () => {
  ({ toPhonemes } = await import(/* @vite-ignore */ at('phonemes.js')));
  const { default: createEspeak } = await import(/* @vite-ignore */ at('espeak.js'));
  // A new engine each time: eSpeak carries some state from one sentence into the next.
  const engines = await Promise.all(Array.from({ length: 8 }, () => createEspeak()));
  speak = (ipa) => {
    const espeak = engines.pop();
    expect(espeak.ccall('navi_init', 'number', [], [])).toBe(22050);
    const count = espeak.ccall('navi_speak', 'number', ['string', 'number'], [toPhonemes(ipa)[0], 135]);
    const start = espeak.ccall('navi_samples', 'number', [], []) / 2;
    return espeak.HEAP16.slice(start, start + count);
  };
});

describe('the voice', () => {
  it('has a phoneme for every sound', () => {
    const onsets = ["'", 'p', 't', 'k', 'px', 'tx', 'kx', 'ts', 'f', 's', 'h', 'v', 'z', 'm', 'n', 'ng', 'l', 'r', 'w', 'y', 'fng', 'tskx', 'spx'];
    const nuclei = ['a', 'ä', 'e', 'i', 'ì', 'o', 'u', 'aw', 'ew', 'ay', 'ey', 'll', 'rr'];
    for (const word of onsets.flatMap((o) => nuclei.map((n) => `${o}${n}`))) {
      expect(toPhonemes(toIpa(word, null)!)[0], word).toMatch(/^\[\[[^ ]*'[^ ]+\]\]$/);
    }
    expect(toPhonemes('fŋap̚')).toEqual(["[[fN'ap]]"]);
    expect(() => toPhonemes('xa')).toThrow(/no phoneme/);
  });

  it('stresses the marked syllable, or the only one, and pauses at a bar', () => {
    expect(toPhonemes('kal.ˈtʼɪ | lu')).toEqual(["[[kalt`'I _: l'u]]"]);
    expect(toPhonemes('ka.mɛ')).toEqual(['[[kamE]]']);
  });

  it('splits a text too long for eSpeak between words', () => {
    const words = Array.from({ length: 150 }, () => 'ˈt͡swi.va.jon');
    const parts = toPhonemes(words.join(' '));
    expect(Math.max(...parts.map((p) => p.length))).toBeLessThanOrEqual(404);
    expect(parts.flatMap((p) => p.slice(2, -2).split(' '))).toHaveLength(150);
    expect(speak(words.slice(0, 40).join(' ')).length).toBeGreaterThan(22050);
  });

  it('makes sound, and different sound for an ejective, a tìftang and a trill', () => {
    const loud = (samples: Int16Array) => samples.reduce((top, s) => Math.max(top, Math.abs(s)), 0);
    const pairs = [
      ['kal.ˈtʼɪ', 'kal.ˈtɪ'],
      ['ˈʔɛj.lan', 'ˈɛj.lan'],
      ['tr̩ː', 'tl̩ː'],
    ] as const;
    for (const [a, b] of pairs) {
      const [x, y] = [speak(a), speak(b)];
      expect(loud(x), a).toBeGreaterThan(3000);
      expect(loud(y), b).toBeGreaterThan(3000);
      expect(Buffer.from(x.buffer).equals(Buffer.from(y.buffer)), `${a} and ${b}`).toBe(false);
    }
  });
});
