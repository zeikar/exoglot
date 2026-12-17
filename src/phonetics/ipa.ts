// Forest Na'vi spelling to IPA, in the notation Reykunyu uses. The dictionary gives a root's
// syllables and stress; an inflected form has neither, so it is divided by rule and the stress is
// carried over from its root.

// A root as Reykunyu's `pronunciation` gives it: `ka-me`, and which syllable is stressed, from 1.
export interface RootPronunciation {
  syllables: string;
  stressed: number;
  // Where a verb takes its infixes, as the dictionary writes it (`k.am.e`); null for other words.
  infixes: string | null;
}

// An affix of the inflected form, as a parse lists it: prefixes from the root outwards.
export interface Affix {
  kind: 'prefix' | 'infix' | 'suffix';
  form: string;
  // A verb's infix slot: 0 and 1 are at the first position, 2 at the second.
  slot: number | null;
}

const VOWELS: Record<string, string> = {
  a: 'a', ä: 'æ', e: 'ɛ', i: 'i', ì: 'ɪ', o: 'o', u: 'u', aw: 'aw', ew: 'ɛw', ay: 'aj', ey: 'ɛj',
};
const SYLLABIC: Record<string, string> = { ll: 'l̩ː', rr: 'r̩ː' };
const CONSONANTS: Record<string, string> = {
  "'": 'ʔ', p: 'p', t: 't', k: 'k', px: 'pʼ', tx: 'tʼ', kx: 'kʼ', ts: 't͡s', f: 'f', s: 's', h: 'h', v: 'v',
  z: 'z', m: 'm', n: 'n', ng: 'ŋ', l: 'l', r: 'ɾ', w: 'w', y: 'j',
};
const has = (table: Record<string, string>, key: string) => Object.hasOwn(table, key);
const isNucleus = (letter: string) => has(VOWELS, letter) || has(SYLLABIC, letter);

// `é` only marks stress, and `ù` is how Reykunyu writes the lax u, which Forest spelling doesn't show.
const plain = (text: string) => text.toLowerCase().replaceAll('é', 'e').replaceAll('ù', 'u');

// Splits a word into Na'vi letters (`ng`, `tx` and `aw` are one each), or null when it has another letter.
function letters(word: string): string[] | null {
  const text = plain(word);
  const out: string[] = [];
  for (let at = 0; at < text.length; ) {
    const two = text.slice(at, at + 2);
    const after = text[at + 2];
    const pair =
      // Before a nucleus the glide belongs to the next syllable: `tawng`, but `ta-wa` and `'e-wll`.
      has(VOWELS, two) ? !(after !== undefined && has(VOWELS, after)) && !has(SYLLABIC, text.slice(at + 2, at + 4)) : has(SYLLABIC, two) || has(CONSONANTS, two);
    const letter = pair ? two : text[at]!;
    if (!isNucleus(letter) && !has(CONSONANTS, letter)) return null;
    out.push(letter);
    at += letter.length;
  }
  return out;
}

const CLUSTER_FIRST = new Set(['f', 's', 'ts']);
const CLUSTER_SECOND = new Set(['p', 't', 'k', 'px', 'tx', 'kx', 'm', 'n', 'ng', 'r', 'l', 'w', 'y']);

// One consonant, or a whole onset cluster, between two nuclei opens the second one's syllable.
function divide(word: string[]): string[][] {
  const nuclei = word.flatMap((l, i) => (isNucleus(l) ? [i] : []));
  const cuts = nuclei.slice(1).map((nucleus, i) => {
    const between = nucleus - nuclei[i]! - 1;
    const cluster = between >= 2 && CLUSTER_FIRST.has(word[nucleus - 2]!) && CLUSTER_SECOND.has(word[nucleus - 1]!);
    return nucleus - (cluster ? 2 : Math.min(between, 1));
  });
  return [0, ...cuts].map((start, i) => word.slice(start, cuts[i]));
}

const CODAS = new Set(['p', 't', 'k', 'px', 'tx', 'kx', 'm', 'n', 'ng', 'l', 'r', "'"]);

// Whether Na'vi could have a word that sounds like this: Forest letters, in syllables it allows.
export function isPronounceable(word: string): boolean {
  const split = letters(word);
  if (!split?.some(isNucleus)) return false;
  return divide(split).every((syllable) => {
    const at = syllable.findIndex(isNucleus);
    const onset = syllable.slice(0, at);
    const coda = syllable.slice(at + 1);
    const opens = onset.length <= 1 || (onset.length === 2 && CLUSTER_FIRST.has(onset[0]!) && CLUSTER_SECOND.has(onset[1]!));
    if (has(SYLLABIC, syllable[at]!)) return opens && onset.length > 0 && coda.length === 0;
    return opens && coda.every((l) => CODAS.has(l)) && coda.length <= 1;
  });
}

const LENITED: Record<string, string> = { px: 'p', tx: 't', kx: 'k', p: 'f', t: 's', ts: 's', k: 'h' };
// `ay` turns into `a` and `y` once an infix moves the syllable break (`tsway-on`, `tswi-va-yon`).
const related = (root: string, surface: string) => LENITED[root] === surface || (has(VOWELS, root) && root[0] === surface);

// The root with its affixes in place, before any sound change, and where its stressed vowel is in it.
function assemble(root: RootPronunciation, syllables: string[][], affixes: Affix[]): { text: string; at: number } | null {
  const stressed = syllables[root.stressed - 1];
  const nucleus = stressed?.findIndex(isNucleus) ?? -1;
  if (!stressed || nucleus < 0) return null;
  let text = syllables.flat().join('');
  let at = [...syllables.slice(0, root.stressed - 1).flat(), ...stressed.slice(0, nucleus)].join('').length;
  const insert = (position: number, added: string) => {
    text = text.slice(0, position) + added + text.slice(position);
    if (position <= at) at += added.length;
  };
  const forms = (kind: Affix['kind']) => affixes.filter((a) => a.kind === kind).map((a) => ({ form: plain(a.form).replace(/[^\p{L}']/gu, ''), slot: a.slot ?? 1 }));
  const join = (list: { form: string }[]) => list.map((a) => a.form).join('');

  const [before, between, after] = plain(root.infixes ?? '').replace(/[()]/g, '').split('.');
  if (after !== undefined && before! + between! + after === text) {
    const infixes = forms('infix').sort((a, b) => a.slot - b.slot);
    // The second position first, so the first one's index still holds.
    insert(before!.length + between!.length, join(infixes.filter((i) => i.slot === 2)));
    insert(before!.length, join(infixes.filter((i) => i.slot < 2)));
  }
  insert(0, join(forms('prefix').reverse()));
  return { text: text + join(forms('suffix')), at };
}

// Where the letter `target` of the assembled form is in the real one: the cheapest alignment, where
// letters may change (`nga`, `ngeyä`) or drop, and each run of added letters costs once.
function locate(root: string[], target: number, surface: string[]): number | null {
  type Best = { score: number; at: number | null };
  const memo = new Map<number, Best>();
  const best = (r: number, s: number, adding: boolean): Best => {
    if (r === root.length && s === surface.length) return { score: 0, at: null };
    const key = (r * (surface.length + 1) + s) * 2 + Number(adding);
    const known = memo.get(key);
    if (known) return known;
    let top: Best = { score: -Infinity, at: null };
    const consider = (score: number, next: Best, at: number | null = null) => {
      if (score + next.score > top.score) top = { score: score + next.score, at: at ?? next.at };
    };
    if (r < root.length && s < surface.length && isNucleus(root[r]!) === isNucleus(surface[s]!)) {
      const score = root[r] === surface[s] ? 2 : related(root[r]!, surface[s]!) ? 1 : -1;
      consider(score, best(r + 1, s + 1, false), r === target ? s : null);
    }
    if (s < surface.length) consider(adding ? 0 : -1, best(r, s + 1, true));
    if (r < root.length) consider(-2, best(r + 1, s, false));
    memo.set(key, top);
    return top;
  };
  return best(0, 0, false).at;
}

function write(syllables: string[][], stressed: number | null): string {
  return syllables
    .map((syllable, i) => {
      const sounds = syllable.map((l, at) => {
        const final = at > 0 && at === syllable.length - 1 && (l === 'p' || l === 't' || l === 'k');
        return (VOWELS[l] ?? SYLLABIC[l] ?? CONSONANTS[l]!) + (final ? '̚' : '');
      });
      return (i === stressed && syllables.length > 1 ? 'ˈ' : '') + sounds.join('');
    })
    .join('.');
}

// The pronouns made from `oe` (I). It is said `we` once it has an ending (`oeru` is ˈwɛ.ɾu) and in `ayoeng`,
// but not after `me-` or `pxe-`, since no Na'vi word starts with mw or pxw. Before a case
// ending the inclusive ones get the whole `nga` back, and the stress with it (`oengaru`); otherwise
// `pxoeng` is stressed on its first syllable. (Horen 3.2.1; en.wikibooks.org/wiki/Na'vi/Phonology.)
function pronoun(word: string, { syllables }: RootPronunciation): { word: string; root: RootPronunciation } | null {
  const parts = (syllables === 'o-e' ? /^(ay|)oe()(.+)$/i : syllables === 'o-eng' ? /^(ay|px|)oe(ng)(.*)$/i : null)?.exec(word);
  if (!parts) return null;
  const [prefix, ng, ending] = parts.slice(1) as [string, string, string];
  // The dictionary gives `oeng` itself as o-eng.
  if (!prefix && !ending) return null;
  const oe = prefix.toLowerCase() === 'px' ? 'o-e' : 'we';
  const nga = ng !== '' && /^[aeä]/i.test(ending);
  const said = nga ? `${oe}-ng${ending[0]}` : `${oe}${ng}`;
  return {
    word: `${prefix}${oe.replace('-', '')}${ng}${ending}`,
    root: { syllables: said, stressed: nga ? said.split('-').length : 1, infixes: null },
  };
}

// The word respelled as its entry is said, for the entries whose pronunciation isn't their spelling:
// `zenke` is zeng-ke and `oetsyìp` we-tsyìp. An infix or a changed first letter may have split off the
// start of the entry (`zivenke`), so the longest end of it that is still whole is looked for,
// down to the letter before the first difference (`zenuyeke` has no n before its k).
function asSaid(word: string, root: RootPronunciation, lemma: string): string {
  const written = plain(lemma);
  const said = plain(root.syllables).replaceAll('-', '');
  if (written === said) return word;
  const text = plain(word);
  for (let at = 0; at === 0 || written.slice(0, at + 1) === said.slice(0, at + 1); at += 1) {
    if (text.includes(written.slice(at))) return text.replace(written.slice(at), said.slice(at));
  }
  return word;
}

// One word's IPA, or null when it is not spelled in Forest Na'vi letters. Without a root, or when
// the root can't be found in the word, the stress is left unmarked. `lemma` is the root's spelling.
export function toIpa(word: string, root: RootPronunciation | null, affixes: Affix[] = [], lemma?: string): string | null {
  const said = root && lemma ? asSaid(word, root, lemma) : word;
  const reduced = root && pronoun(said, root);
  return reduced ? transcribe(reduced.word, reduced.root, affixes) : transcribe(said, root, affixes);
}

function transcribe(word: string, root: RootPronunciation | null, affixes: Affix[]): string | null {
  const surface = letters(word);
  if (surface === null || !surface.some(isNucleus)) return null;
  const known = root?.syllables.split('-').flatMap((s) => {
    const split = letters(s);
    return split ? [split] : [];
  });
  if (!root || !known || known.length !== root.syllables.split('-').length) return write(divide(surface), null);
  // The dictionary form itself: the dictionary's own syllables, which the rule gets wrong at some compounds.
  if (known.flat().join('') === surface.join('')) return write(known, root.stressed - 1);

  const syllables = divide(surface);
  const assembled = assemble(root, known, affixes);
  const expected = assembled && letters(assembled.text);
  if (!assembled || !expected) return write(syllables, null);
  let length = 0;
  const target = expected.findIndex((l) => assembled.at < (length += l.length));
  const at = locate(expected, target, surface);
  if (at === null) return write(syllables, null);
  let end = 0;
  return write(syllables, syllables.findIndex((syllable) => at < (end += syllable.length)));
}
