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

// Quotation marks, brackets and the ellipsis. Reykunyu takes one for a part of the word it touches.
const MARKS = '"\u201c\u201d\u201e\u00ab\u00bb()\\[\\]\u2026';
const EDGE = new RegExp(`^[.,!?:;${MARKS}]+|[.,!?:;${MARKS}]+$`, 'g');
const MARK = new RegExp(`[${MARKS}]`, 'g');

// A word without the punctuation around it.
export const bareWord = (token: string) => token.replace(EDGE, '');

// The sentence with the marks around its words left out, one token for each it had: a mark standing
// alone stays, and so do .,!?:; which Reykunyu drops itself.
export const withoutMarks = (sentence: string) =>
  sentence
    .split(' ')
    .map((token) => token.replace(EDGE, (edge) => edge.replace(MARK, '')) || token)
    .join(' ');
