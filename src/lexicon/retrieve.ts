// Keyword retrieval over the lexicon snapshot: the entries a prompt carries for one input.
import { readFileSync } from 'node:fs';
import { RETRIEVAL_CAP } from '../config.ts';
import { RULE_NAVI } from '../lang/covered.ts';
import type { Keyword } from '../lang/index.ts';
import { foldNavi, type LexiconEntry } from './format.ts';

// The most entries one keyword brings, so a word with many glosses can't crowd out the rest.
export const PER_KEYWORD = 6;

export interface Retrieval {
  // Ranked: the input's own Na'vi words first (unless read as English), then keywords' entries in rounds, best first.
  entries: LexiconEntry[];
  // Keywords (as given) that no gloss matched in any form.
  unmatched: string[];
}


// Folded, so the block's `tsun` also stands for the entry spelled `tsùn`.
const RULE_WORDS = new Set(RULE_NAVI.map(foldNavi));

interface Indexed {
  entry: LexiconEntry;
  order: number;
  // Senses as plain phrases: split at , and ;, parentheses dropped, a leading "to " removed.
  senses: string[];
  // All glosses joined, lowercased, for whole-word matching.
  text: string;
}

const wordsOf = (text: string) => text.toLowerCase().split(/[^\p{L}\p{N}']+/u).filter(Boolean);

function sensesOf(en: string[]): string[] {
  return en
    .flatMap((g) => g.toLowerCase().replace(/\([^)]*\)/g, ' ').split(/[,;]/))
    .map((s) => s.replace(/\s+/g, ' ').trim().replace(/^to /, ''))
    .filter(Boolean);
}

let index: { byGloss: Map<string, Indexed[]>; byHeadword: Map<string, LexiconEntry[]> } | null = null;

// Loaded once. Affixes are left out: the rules block teaches them, and they are not words.
function load() {
  if (index) return index;
  const entries = JSON.parse(readFileSync(new URL('../../data/lexicon.json', import.meta.url), 'utf8')) as LexiconEntry[];
  const byGloss = new Map<string, Indexed[]>();
  const byHeadword = new Map<string, LexiconEntry[]>();
  entries.forEach((entry, order) => {
    if (entry.type.startsWith('aff:')) return;
    const item: Indexed = { entry, order, senses: sensesOf(entry.en), text: entry.en.join('; ').toLowerCase() };
    for (const w of new Set(wordsOf(item.text))) byGloss.set(w, [...(byGloss.get(w) ?? []), item]);
    const head = foldNavi(entry.word);
    byHeadword.set(head, [...(byHeadword.get(head) ?? []), entry]);
  });
  index = { byGloss, byHeadword };
  return index;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// A gloss whose sense is the form ranks first (an earlier sense before a later one), then a gloss
// that has it as a whole word (a shorter sense before a longer one).
function ranked(form: string): { item: Indexed; key: [number, number] }[] {
  const words = wordsOf(form);
  if (words.length === 0) return [];
  const phrase = words.join(' ');
  const whole = new RegExp(`(^|[^\\p{L}\\p{N}'])${escape(phrase)}($|[^\\p{L}\\p{N}'])`, 'u');
  const hits: { item: Indexed; key: [number, number] }[] = [];
  for (const item of load().byGloss.get(words[0]!) ?? []) {
    const exact = item.senses.indexOf(phrase);
    if (exact >= 0) hits.push({ item, key: [0, exact] });
    else if (whole.test(item.text)) {
      const shortest = Math.min(...item.senses.filter((s) => whole.test(s)).map((s) => wordsOf(s).length), 99);
      hits.push({ item, key: [1, shortest] });
    }
  }
  return hits.sort((a, b) => a.key[0] - b.key[0] || a.key[1] - b.key[1] || a.item.order - b.item.order);
}

// A keyword's entries over all its forms: every form's first tier before any form's second.
function forKeyword(keyword: Keyword): LexiconEntry[] {
  const all = keyword.forms.flatMap((f) => ranked(f));
  const tiers = [0, 1].flatMap((t) => all.filter((h) => h.key[0] === t));
  return [...new Set(tiers.map((h) => h.item.entry))];
}

// The keyword forms that are a sense of some gloss (`way`, a sense of `fya'o`), folded like headwords.
function englishSenses(keywords: Keyword[]): Set<string> {
  const senses = new Set<string>();
  for (const f of keywords.flatMap((k) => k.forms)) if (ranked(f).some((h) => h.key[0] === 0)) senses.add(foldNavi(f));
  return senses;
}

// The dictionary's own entry for a name, found by one of its senses or by its headword.
export function properNouns(english: string[], navi: string): LexiconEntry[] {
  const senses = english.flatMap((e) => ranked(e.toLowerCase()).filter((h) => h.key[0] === 0).map((h) => h.item.entry));
  return [...new Set([...senses, ...(load().byHeadword.get(foldNavi(navi)) ?? [])])].filter((e) => e.type === 'n:pr');
}

// `input` is the text to look for Na'vi words in: the pipeline passes the keywords that stand in
// the request's input (`typedKeywords`). Its words are matched against Na'vi headwords, so a
// Na'vi word typed in it brings its entry. A word that is also a keyword whose form is a gloss's sense is read as English and
// skips that match, so English `way` brings `fya'o`, not the Na'vi `way` ("song") ahead of it;
// `kame` or `torùk`, which no gloss has as a sense, still match, and `ikran`, whose own entry is
// glossed "ikran", comes in through its keyword. Entries the rules block already names are never
// returned, but a keyword they match counts as matched.
export function retrieve(keywords: Keyword[], input: string, cap = RETRIEVAL_CAP): Retrieval {
  const { byHeadword } = load();
  const out = new Set<LexiconEntry>();
  const keep = (e: LexiconEntry) => !RULE_WORDS.has(foldNavi(e.word));
  const english = englishSenses(keywords);

  for (const w of wordsOf(foldNavi(input))) {
    if (english.has(w)) continue;
    for (const e of byHeadword.get(w) ?? []) if (keep(e) && out.size < cap) out.add(e);
  }

  const unmatched: string[] = [];
  const lists: LexiconEntry[][] = [];
  for (const k of keywords) {
    const found = forKeyword(k);
    if (found.length === 0) unmatched.push(k.word);
    lists.push(found.filter(keep).slice(0, PER_KEYWORD));
  }
  // In rounds: each keyword's best entry, then each one's second, so every keyword with a match
  // keeps one before any keyword gets two.
  for (let round = 0; round < PER_KEYWORD && out.size < cap; round++) {
    for (const list of lists) {
      const e = list[round];
      if (e && out.size < cap) out.add(e);
    }
  }
  return { entries: [...out], unmatched };
}
