// Na'vi IPA, as src/phonetics/ipa.ts writes it, to the phoneme codes of speech/ph_navi.
// Copyright (C) 2026 zeikar. GPL-3.0-or-later, see COPYING.txt.

const NUCLEI = [
  ['aw', 'aU'],
  ['ɛw', 'EU'],
  ['aj', 'aI'],
  ['ɛj', 'EI'],
  ['r̩ː', 'r:R#R#R#'],
  ['l̩ː', 'l:'],
  ['a', 'a'],
  ['æ', '&'],
  ['ɛ', 'E'],
  ['i', 'i'],
  ['ɪ', 'I'],
  ['o', 'o'],
  ['u', 'u'],
];
const CONSONANTS = [
  ['t͡s', 'ts'],
  ['pʼ', 'p`'],
  ['tʼ', 't`'],
  ['kʼ', 'k`'],
  ['ʔ', '?'],
  ['ŋ', 'N'],
  ['ɾ', '*'],
  ...[...'ptkfshvzmnlwj'].map((c) => [c, c]),
];
// Only written: syllable breaks and the unreleased mark on a final stop.
const SILENT = /[.̚]/gu;

function word(ipa) {
  const text = ipa.replace(SILENT, '');
  const nuclei = [];
  let out = '';
  let stressed = false;
  for (let at = 0; at < text.length; ) {
    if (text[at] === 'ˈ') {
      stressed = true;
      at += 1;
      continue;
    }
    const nucleus = NUCLEI.find(([symbol]) => text.startsWith(symbol, at));
    const [symbol, code] = nucleus ?? CONSONANTS.find(([s]) => text.startsWith(s, at)) ?? [];
    if (symbol === undefined) throw new Error(`no phoneme for "${text.slice(at)}" in "${ipa}"`);
    // IPA marks stress before the syllable, eSpeak before the vowel.
    if (nucleus) {
      nuclei.push(out.length);
      if (stressed) out += "'";
      stressed = false;
    }
    out += code;
    at += symbol.length;
  }
  // IPA leaves a one-syllable word unmarked; unstressed, eSpeak would swallow it.
  return nuclei.length === 1 && !out.includes("'") ? `${out.slice(0, nuclei[0])}'${out.slice(nuclei[0])}` : out;
}

// eSpeak runs out of bounds on one clause of about 740 characters; a long text goes to it in parts.
const PART = 400;

// Words are separated by spaces, and `|` is a pause.
export function toPhonemes(ipa) {
  const parts = [];
  let part = '';
  for (const w of ipa.split(' ').filter(Boolean)) {
    const code = w === '|' ? '_:' : word(w);
    if (part && part.length + code.length >= PART) {
      parts.push(part);
      part = '';
    }
    part += part ? ` ${code}` : code;
  }
  if (part) parts.push(part);
  return parts.map((p) => `[[${p}]]`);
}
