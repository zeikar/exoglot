import { describe, expect, it } from 'vitest';
import { promptLine, trimEntry, type RawEntry } from './format.ts';

const raw = (over: Partial<RawEntry>): RawEntry => ({
  "na'vi": 'x',
  type: 'n',
  translations: [{ en: 'thing' }],
  ...over,
});

describe('trimEntry and promptLine', () => {
  it('formats a transitive verb with infix dots and drops stress marks', () => {
    const e = trimEntry(
      raw({ "na'vi": '[ka]/me', type: 'v:tr', infixes: 'k.am.e', translations: [{ en: 'see, understand' }] }),
    );
    expect(e).not.toBeNull();
    expect(promptLine(e!)).toBe('kame|v:tr|k.am.e|see, understand');
  });

  it("writes ù as u, the Forest spelling the validator accepts", () => {
    const e = trimEntry(raw({ "na'vi": '[tsùn]', type: 'v:m', infixes: 'ts..ùn', translations: [{ en: 'can, be able' }] }));
    expect(promptLine(e!)).toBe('tsun|v:m|ts..un|can, be able');
  });

  it('leaves the infix field empty for a noun', () => {
    expect(promptLine(trimEntry(raw({ "na'vi": '[kel]/ku', translations: [{ en: 'home, house' }] }))!)).toBe(
      'kelku|n||home, house',
    );
  });

  it('keeps a si-verb as its own entry', () => {
    const e = trimEntry(raw({ "na'vi": 'kal/[txì]', type: 'n:si', translations: [{ en: 'say hello, greet' }] }));
    expect(promptLine(e!)).toBe('kaltxì|n:si||say hello, greet');
  });

  it('keeps an affix entry', () => {
    const e = trimEntry(raw({ "na'vi": 'ìl', type: 'aff:suf', translations: [{ en: '(ergative case)' }] }));
    expect(promptLine(e!)).toBe('ìl|aff:suf||(ergative case)');
  });

  it('joins several English translations', () => {
    const e = trimEntry(raw({ translations: [{ en: 'first' }, { en: 'second' }] }));
    expect(promptLine(e!)).toBe('x|n||first; second');
  });

  it('escapes pipes and newlines in a gloss', () => {
    const e = trimEntry(raw({ translations: [{ en: 'a|b\nc' }] }));
    expect(promptLine(e!)).toBe('x|n||a\\|b\\nc');
  });

  it('skips an entry with no English translation', () => {
    expect(trimEntry(raw({ translations: [{}] }))).toBeNull();
  });

  it('skips an unofficial entry', () => {
    expect(trimEntry(raw({ status: 'unofficial' }))).toBeNull();
  });

  it('carries the status of a loan', () => {
    expect(trimEntry(raw({ status: 'loan' }))!.status).toBe('loan');
  });
});
