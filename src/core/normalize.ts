// Rule (a): one spelling of the tìftang, NFC, single spaces. Reykunyu splits on whitespace the
// same way, so a normalized sentence's tokens line up with its units by position.

// U+2019 and U+2018 quotes, the modifier letter apostrophe U+02BC, the grave and acute accents,
// and the prime U+2032 are all typed for the tìftang.
const APOSTROPHES = new RegExp(
  `[${[0x2019, 0x2018, 0x02bc, 0x0060, 0x00b4, 0x2032].map((c) => String.fromCodePoint(c)).join('')}]`,
  'g',
);

export function normalize(text: string): string {
  return text.normalize('NFC').replace(APOSTROPHES, "'").replace(/\s+/g, ' ').trim();
}
