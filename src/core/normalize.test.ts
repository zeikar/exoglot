import { describe, expect, it } from 'vitest';
import { normalize } from './normalize.ts';

describe('normalize', () => {
  it('turns curly and look-alike apostrophes into the ASCII one', () => {
    const quotes = [0x2019, 0x2018, 0x02bc, 0x0060, 0x00b4, 0x2032].map((c) => String.fromCodePoint(c));
    for (const q of quotes) expect(normalize(`${q}ewan`), q).toBe("'ewan");
  });

  it('composes to NFC', () => {
    expect(normalize('ti\u0300ran')).toBe('t\u00ecran');
  });

  it('trims and collapses whitespace', () => {
    expect(normalize('  oel \t ngati\n\nkameie  ')).toBe('oel ngati kameie');
  });
});
