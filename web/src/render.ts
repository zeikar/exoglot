// Turns the page's state into the result panel and the word cards. Every rule the plan sets for
// showing a result lives here: only a `sentence` goes in the result slot, a draft goes in the
// diagnostic, a gap is "no verified equivalent found" and never "Na'vi has no word".
import type { CardIssue, CardMorpheme, CardReading, WordCard } from '../../src/core/breakdown.ts';
import type { ResultIssue, TranslateResult, UnverifiedSpan } from '../../src/core/types.ts';
import { BROWSER_TIMEOUT_MS } from '../../src/config.ts';
import { languageNames } from '../../src/lang/names.ts';
import type { Issue } from '../../src/validate/types.ts';
import type { ApiFailure } from './api.ts';

export type View =
  | { kind: 'empty' }
  | { kind: 'loading' }
  // `human` is the language a Na'vi text was translated into and `humanName` how the page names it;
  // both null into Na'vi, where the input's language is not known.
  | { kind: 'result'; result: TranslateResult; human: string | null; humanName: string | null }
  | { kind: 'failure'; failure: ApiFailure };

export const LISTEN = 'Listen';
export const LISTEN_NOTE = 'Approximate synthetic voice';

export interface Targets {
  result: HTMLElement;
  words: HTMLElement;
}

export interface RenderOptions {
  // Cards start open (desktop) or as collapsed rows (narrow screens).
  expanded: boolean;
}

// Na'vi has no language subtag; `art` is the code for constructed languages.
export const NAVI_LANG = 'art-x-navi';

type Child = Node | string | null | undefined | false | Child[];

function append(el: Element, children: Child[]) {
  for (const child of children) {
    if (Array.isArray(child)) append(el, child);
    else if (child) el.append(child);
  }
}

function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | boolean | undefined> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) {
    if (value === undefined || value === false) continue;
    el.setAttribute(name, value === true ? '' : value);
  }
  append(el, children);
  return el;
}

const ICONS = {
  check: 'M3.5 8.5l3 3 6-7',
  cross: 'M4 4l8 8M12 4l-8 8',
  dash: 'M4 8h8',
  alert: 'M8 2.5l6 11H2z M8 6.5v3.5 M8 11.8v.2',
  chevron: 'M4 6l4 4 4-4',
  play: 'M5 3l8 5-8 5z',
  stop: 'M4 4h8v8H4z',
  thumb: 'M5.5 7v6.5H2.5V7z M5.5 7l2.7-5c1 0 1.7.8 1.7 1.7V6.5h2.7c.8 0 1.3.7 1.1 1.5l-1.1 4.4c-.2.7-.7 1.1-1.4 1.1H5.5',
} as const;

function icon(name: keyof typeof ICONS): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('class', `icon icon-${name}`);
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', ICONS[name]);
  svg.append(path);
  return svg;
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
// The analyzer keeps the sentence's punctuation on a unit's text (`kameie,`); a card shows the word.
const bare = (surface: string) => surface.replace(/^[.,!?:;"“”]+|[.,!?:;"“”]+$/g, '');
// Affix meanings come wrapped in parentheses: "(positive affect)".
const unwrap = (s: string) => s.replace(/^\((.*)\)$/, '$1');

const POS: Record<string, string> = {
  n: 'noun',
  pn: 'pronoun',
  'n:pr': 'proper noun',
  'n:si': 'noun used with si',
  'nv:si': 'si-verb',
  phr: 'phrase',
  'aff:pre': 'prefix',
  'aff:pre:len': 'prefix',
  'aff:in': 'infix',
  'aff:suf': 'suffix',
  adj: 'adjective',
  adv: 'adverb',
  adp: 'adposition',
  'adp:len': 'adposition',
  part: 'particle',
  conj: 'conjunction',
  intj: 'interjection',
  inter: 'question word',
  num: 'number',
  ctr: 'contraction',
  v: 'verb',
  'v:in': 'intransitive verb',
  'v:tr': 'transitive verb',
  'v:m': 'modal verb',
  'v:si': 'si-verb',
  'v:cp': 'copula',
  'v:?': 'verb',
};
export const posLabel = (pos: string) => POS[pos] ?? pos;

// What each kind of problem means to a reader; the validator's message adds the specifics.
const ISSUE_LABEL: Record<ResultIssue['code'], string> = {
  unknown_word: 'Not in the dictionary',
  corrected_form: 'Only reachable by a correction',
  dialect: 'Not a Forest spelling',
  claim_mismatch: "Doesn't match the intended word",
  structure: "Words don't line up",
  case_agreement: 'Case marking',
  attributive: 'Adjective without a',
  no_words: 'No words',
  unconfirmed: 'Unconfirmed word',
  loan: 'Loanword',
  unofficial: 'Unofficial word',
  name: 'Name written by sound',
  placeholder: 'Untranslated word misplaced',
  upstream: 'Dictionary unavailable',
};

const HINT_LABEL: Partial<Record<ResultIssue['code'], string>> = {
  corrected_form: 'Corrections offered',
  dialect: 'Forest spelling',
  claim_mismatch: 'Readings found',
};

function hint(issue: { code: ResultIssue['code']; hint?: string }): Child {
  if (!issue.hint) return null;
  return h('span', { class: 'hint' }, `${HINT_LABEL[issue.code] ?? 'Hint'}: `, h('span', { lang: NAVI_LANG }, issue.hint));
}

// Wraps character ranges of `text` in marks; overlapping or out-of-range spans are skipped.
// Each mark carries its note as hidden text too, so a screen reader hears what the mark means.
function marked(text: string, spans: { start: number; end: number; note: string; mark: () => HTMLElement }[]): Node[] {
  const out: Node[] = [];
  let last = 0;
  for (const span of [...spans].sort((a, b) => a.start - b.start)) {
    if (span.start < last || span.end > text.length) continue;
    out.push(document.createTextNode(text.slice(last, span.start)));
    const el = span.mark();
    el.textContent = text.slice(span.start, span.end);
    el.append(h('span', { class: 'sr-only' }, ` (${span.note})`));
    out.push(el);
    last = span.end;
  }
  out.push(document.createTextNode(text.slice(last)));
  return out;
}

// Finds each card's text in the Na'vi sentence, in order, and marks the ones with errors.
function markFailingWords(sentence: string, cards: WordCard[], failing: Set<number>): Node[] {
  const spans: Parameters<typeof marked>[1] = [];
  let cursor = 0;
  for (const card of cards) {
    const at = sentence.indexOf(card.surface, cursor);
    if (at < 0) continue;
    cursor = at + card.surface.length;
    if (!failing.has(card.unit)) continue;
    const word = bare(card.surface);
    const start = at + card.surface.indexOf(word);
    const label = card.errors.map((e) => ISSUE_LABEL[e.code]).join(', ');
    spans.push({ start, end: start + word.length, note: label, mark: () => h('mark', { class: 'flag', title: label, 'data-unit': String(card.unit) }) });
  }
  return marked(sentence, spans);
}

function chip(tone: 'ok' | 'bad' | 'neutral', iconName: keyof typeof ICONS, text: string, extra: Record<string, string> = {}) {
  return h('li', { class: `chip chip-${tone}`, ...extra }, icon(iconName), h('span', {}, text));
}

function caseChip(result: TranslateResult) {
  switch (result.caseCheck) {
    case 'passed':
      return chip('ok', 'check', 'Case marking passed', { 'data-case': 'passed' });
    case 'failed':
      return chip('bad', 'cross', 'Case marking failed', { 'data-case': 'failed' });
    case 'unchecked':
      return chip('neutral', 'dash', 'Case marking not checked for this sentence shape', { 'data-case': 'unchecked' });
  }
}

// Shown only when it fails: most sentences have no adjective beside a noun to check.
const hasAttributiveError = (result: TranslateResult) => result.errors.some((e) => e.code === 'attributive');
const attributiveChip = (result: TranslateResult) =>
  hasAttributiveError(result) ? chip('bad', 'cross', 'Adjective without a', { 'data-attributive': 'failed' }) : null;
const attributiveAnnouncement = (result: TranslateResult) => (hasAttributiveError(result) ? ' Adjective without a.' : '');

// These messages only restate the word and the label, so the word stands in for them.
const SAYS_ONLY_THE_WORD = new Set<ResultIssue['code']>(['unknown_word', 'corrected_form', 'dialect']);

function issueItem(issue: ResultIssue | CardIssue, word: string | null) {
  return h(
    'li',
    { class: 'issue', 'data-code': issue.code },
    h('strong', {}, ISSUE_LABEL[issue.code]),
    word ? h('span', { class: 'issue-word', lang: NAVI_LANG }, word) : null,
    word && SAYS_ONLY_THE_WORD.has(issue.code) ? null : h('span', { class: 'issue-message' }, capitalize(issue.message)),
    hint(issue),
  );
}

// On a card the badge already names the problem: the body adds only the specifics.
function cardIssue(issue: CardIssue) {
  if (SAYS_ONLY_THE_WORD.has(issue.code) && !issue.hint) return null;
  return h(
    'li',
    { class: 'issue', 'data-code': issue.code },
    SAYS_ONLY_THE_WORD.has(issue.code) ? null : h('span', { class: 'issue-message' }, capitalize(issue.message)),
    hint(issue),
  );
}

function issueList(issues: ResultIssue[], cards: WordCard[], heading: string) {
  if (issues.length === 0) return null;
  const surfaceOf = (unit: number | null) => {
    const card = unit === null ? undefined : cards.find((c) => c.unit === unit);
    return card ? bare(card.surface) : null;
  };
  return h(
    'section',
    { class: 'issues', 'aria-label': heading },
    h('h3', {}, heading),
    h('ul', {}, ...issues.map((i) => issueItem(i, surfaceOf(i.unit)))),
  );
}

function warningList(warnings: Issue[], cards: WordCard[]) {
  if (warnings.length === 0) return null;
  return h(
    'ul',
    { class: 'notes', 'aria-label': 'Dictionary notes' },
    ...warnings.map((w) => {
      const card = w.unit === null ? undefined : cards.find((c) => c.unit === w.unit);
      return h(
        'li',
        { class: 'note', 'data-code': w.code },
        icon('alert'),
        h('strong', {}, ISSUE_LABEL[w.code]),
        card ? h('span', { lang: NAVI_LANG }, bare(card.surface)) : null,
        h('span', { class: 'issue-message' }, capitalize(w.message)),
      );
    }),
  );
}

function slot(text: Node[] | string, lang: string) {
  const p = h('p', { class: 'slot', 'data-slot': 'result', lang });
  p.append(...(typeof text === 'string' ? [text] : text));
  return p;
}

const sentenceStatusNote = (direction: TranslateResult['direction'], named = false) =>
  direction === 'to_navi'
    ? named
      ? 'Each word but the names was checked against the dictionary, with its form; the meaning was not.'
      : 'Each word and its form were checked against the dictionary; the meaning was not.'
    : "Each Na'vi word you entered and its form were checked against the dictionary; the meaning of the translation was not.";

function draftBlock(draft: string, cards: WordCard[], caption: string) {
  const failing = new Set(cards.filter((c) => c.errors.length > 0).map((c) => c.unit));
  const p = h('p', { class: 'draft-text', lang: NAVI_LANG });
  p.append(...markFailingWords(draft, cards, failing));
  return h('figure', { class: 'draft' }, h('figcaption', {}, caption), p);
}

function spansBlock(spans: Pick<UnverifiedSpan, 'text'>[], heading: string, note: string) {
  return h(
    'section',
    { class: 'spans', 'aria-label': heading },
    h('h3', {}, heading),
    h('p', {}, note),
    h('ul', {}, ...spans.map((s) => h('li', { lang: NAVI_LANG }, s.text))),
  );
}

interface Rendered {
  panel: Child[];
  announce: string;
}

function renderToNavi(result: Extract<TranslateResult, { direction: 'to_navi' }>): Rendered {
  const cards = result.breakdown ?? [];
  if (result.status === 'validation_unavailable') {
    return {
      panel: [
        h(
          'div',
          { class: 'diagnostic', 'data-diagnostic': 'unavailable' },
          h('h3', {}, 'Words not checked'),
          h('p', {}, "The dictionary couldn't be reached, so none of the words in this draft were checked. Try again in a moment."),
          draftBlock(result.draft, [], 'Unverified draft, not a translation'),
        ),
      ],
      announce: 'The dictionary could not be reached. An unverified draft is shown, not a translation.',
    };
  }
  // The model gave no Na'vi at all (every concept a gap, say): there is no draft to show.
  if (result.draft !== undefined && result.draft.trim() === '') {
    return {
      panel: [
        h(
          'div',
          { class: 'diagnostic', 'data-diagnostic': 'empty-draft' },
          h('h3', {}, 'No translation'),
          h(
            'p',
            {},
            result.untranslatable.length > 0
              ? 'No translation was produced for this text. The flags below say what had no verified equivalent.'
              : 'No translation was produced for this text.',
          ),
          issueList(result.errors.filter((e) => e.code !== 'no_words'), cards, 'What failed'),
        ),
      ],
      announce: 'No translation was produced.',
    };
  }
  if (result.draft !== undefined) {
    return {
      panel: [
        h(
          'div',
          { class: 'diagnostic', 'data-diagnostic': 'draft' },
          h('h3', {}, 'No verified translation'),
          h('p', {}, "Some words in the model's draft are not in the dictionary in this form, so it is not shown as a translation."),
          draftBlock(result.draft, cards, 'Draft, not a translation'),
          issueList(result.errors, cards, 'What failed'),
        ),
        warningList(result.warnings, cards),
      ],
      announce: `No verified translation. ${result.errors.length} problem${result.errors.length === 1 ? '' : 's'} in the draft.`,
    };
  }
  const failing = new Set(result.errors.flatMap((e) => (e.unit === null ? [] : [e.unit])));
  // A sentence means every word has an exact parse; it is still unverified when a word doesn't
  // match the reading the model claimed for it. A case or attributive error alone leaves the words
  // verified.
  const wordsVerified = !result.errors.some((e) => WORD_FAILURES.has(e.code));
  // A name is no dictionary word, so nothing verified it.
  const named = result.warnings.some((w) => w.code === 'name');
  const verified = named ? 'Words verified, except names' : 'Words verified';
  return {
    panel: [
      slot(markFailingWords(result.sentence, cards, failing), NAVI_LANG),
      listen(cards),
      h(
        'ul',
        { class: 'verdict', 'aria-label': 'Checks' },
        wordsVerified
          ? chip('ok', 'check', verified, { 'data-status': result.status })
          : chip('bad', 'cross', 'Not verified', { 'data-status': result.status }),
        caseChip(result),
        attributiveChip(result),
      ),
      h('p', { class: 'verdict-note' }, sentenceStatusNote('to_navi', named)),
      issueList(result.errors, cards, 'What failed'),
      warningList(result.warnings, cards),
    ],
    announce: `${wordsVerified ? verified : 'Not verified'}. ${caseAnnouncement(result.caseCheck)}${attributiveAnnouncement(result)}`,
  };
}

function renderFromNavi(result: Extract<TranslateResult, { direction: 'from_navi' }>, human: string): Rendered {
  const cards = result.breakdown ?? [];
  if (result.status === 'validation_unavailable') {
    return {
      panel: [
        h(
          'div',
          { class: 'diagnostic', 'data-diagnostic': 'unavailable' },
          h('h3', {}, 'Not translated'),
          h('p', {}, "The dictionary couldn't be reached, so the Na'vi you entered couldn't be checked and wasn't translated. Try again in a moment."),
        ),
      ],
      announce: 'The dictionary could not be reached, so nothing was translated.',
    };
  }
  if (result.translation === undefined) {
    // Withheld when a placeholder came back lost, doubled or invented; otherwise there were no Na'vi words.
    const withheld = result.errors.some((e) => e.code === 'placeholder');
    return {
      panel: [
        h(
          'div',
          { class: 'diagnostic', 'data-diagnostic': withheld ? 'withheld' : 'no-translation' },
          h('h3', {}, withheld ? 'Translation withheld' : 'Nothing to translate'),
          h(
            'p',
            {},
            withheld
              ? "Some words are not in the dictionary, and the model's translation did not keep them in place, so it is not shown."
              : "No Na'vi words were found in the text.",
          ),
          withheld ? spansBlock(result.unverifiedInput, 'Not in the dictionary', 'These words were never sent to the model:') : null,
          issueList(result.errors, cards, 'What failed'),
        ),
      ],
      announce: withheld ? 'Translation withheld.' : 'Nothing to translate.',
    };
  }
  const spans = result.unverifiedInput.map((s) => ({
    start: s.at,
    end: s.at + s.text.length,
    note: 'not in the dictionary, left as written',
    mark: () => h('mark', { class: 'as-written', title: 'Not in the dictionary, left as written' }),
  }));
  // Every input word can have an exact parse while the case marking still fails; that result is
  // unvalidated, but its words were verified.
  const wordsVerified = result.unverifiedInput.length === 0 && !result.errors.some((e) => WORD_FAILURES.has(e.code));
  // Unverified input words are listed in their own block; the rest of the errors stay listed.
  const others = result.errors.filter((e) => !(e.code === 'unknown_word' && result.unverifiedInput.some((s) => s.unit === e.unit)));
  return {
    panel: [
      slot(marked(result.translation, spans), human),
      h(
        'ul',
        { class: 'verdict', 'aria-label': 'Checks' },
        wordsVerified
          ? chip('ok', 'check', 'Words verified', { 'data-status': result.status })
          : chip('bad', 'cross', 'Not all words verified', { 'data-status': result.status }),
        caseChip(result),
        attributiveChip(result),
      ),
      h('p', { class: 'verdict-note' }, sentenceStatusNote('from_navi')),
      result.unverifiedInput.length > 0
        ? spansBlock(result.unverifiedInput, 'Not translated', 'Not in the dictionary, so these were left as you wrote them:')
        : null,
      issueList(others, cards, 'What failed'),
      warningList(result.warnings, cards),
    ],
    announce: `${wordsVerified ? 'Words verified' : 'Not all words verified'}. ${caseAnnouncement(result.caseCheck)}${attributiveAnnouncement(result)}`,
  };
}

// A button that speaks `ipa`; the page handles the click (`data-ipa`). Given the word or phrase it
// speaks, it is an icon of its own beside it, with the name read out; without one, it says Listen.
export function listenButton(ipa: string, name?: string) {
  return h(
    'button',
    { type: 'button', class: name === undefined ? 'listen-button' : 'listen-button listen-icon', 'data-ipa': ipa },
    icon('play'),
    icon('stop'),
    h('span', { class: name === undefined ? 'listen-label' : 'listen-label sr-only' }, LISTEN),
    name === undefined ? null : h('span', { class: 'sr-only' }, ': ', h('span', { lang: NAVI_LANG }, name)),
  );
}

// The Na'vi sentence's IPA and a button that speaks it. Left out when any
// word has no pronunciation, so a sentence is never spoken with a word missing.
function listen(cards: WordCard[]) {
  if (cards.length === 0 || cards.some((c) => !c.pronunciation)) return null;
  const shown = cards.map((c) => c.pronunciation).join(' ');
  // `|` is a pause, where the sentence has punctuation.
  const spoken = cards.map((c) => `${c.pronunciation}${/[.,!?:;]$/.test(c.surface) ? ' |' : ''}`).join(' ');
  return h(
    'div',
    { class: 'listen' },
    listenButton(spoken),
    // A line breaks between words only, not at the dots inside one.
    h('p', { class: 'ipa' }, ...shown.split(' ').flatMap((word) => [h('span', {}, word), ' '])),
    h('p', { class: 'listen-note' }, LISTEN_NOTE),
  );
}

// Errors about a word itself, as opposed to the sentence's case marking, an adjective's a or a lost
// placeholder.
const WORD_FAILURES = new Set<ResultIssue['code']>(['unknown_word', 'corrected_form', 'dialect', 'claim_mismatch', 'structure']);

const caseAnnouncement = (c: TranslateResult['caseCheck']) =>
  c === 'unchecked' ? 'Case marking not checked.' : `Case marking ${c}.`;

// A word's parts in reading order, each with what it means. Affix meanings read like
// "agentive case: subject of transitive verb": the part before the colon is the label.
function morphemeChain(reading: CardReading) {
  if (reading.morphemes.length === 0) return null;
  const affix = (m: CardMorpheme) => (m.kind === 'prefix' ? `${m.form}-` : m.kind === 'suffix' ? `-${m.form}` : `\u2039${m.form}\u203a`);
  const node = (label: string, meaning: string, kind: string) => {
    const [short, ...rest] = meaning.split(': ');
    return h(
      'li',
      { class: `morph morph-${kind}` },
      h('span', { class: 'morph-form', lang: NAVI_LANG }, label),
      h('span', { class: 'morph-meaning' }, short, rest.length > 0 ? h('span', { class: 'morph-detail' }, rest.join(': ')) : null),
    );
  };
  const of = (kind: CardMorpheme['kind']) => reading.morphemes.filter((m) => m.kind === kind);
  return h(
    'ol',
    { class: 'chain', 'aria-label': 'Parts of the word' },
    ...of('prefix').map((m) => node(affix(m), unwrap(m.meaning), 'prefix')),
    node(reading.root, 'root', 'root'),
    ...of('infix').map((m) => node(affix(m), unwrap(m.meaning), 'infix')),
    ...of('suffix').map((m) => node(affix(m), unwrap(m.meaning), 'suffix')),
  );
}

function readingFacts(reading: CardReading) {
  const facts: [string, string][] = [];
  // A case its ending already names in the chain isn't repeated.
  if (reading.case && !reading.morphemes.some((m) => m.meaning.includes(reading.case!))) facts.push(['Case', reading.case]);
  if (reading.attributive) facts.push(['Placed', reading.attributive === 'prenoun' ? 'before its noun' : 'after its noun']);
  if (facts.length === 0 && !reading.unmapped) return null;
  return h(
    'div',
    { class: 'facts' },
    facts.length > 0 ? h('dl', {}, ...facts.flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)])) : null,
    reading.unmapped ? h('p', { class: 'unmapped' }, "Part of this word's form could not be broken down.") : null,
  );
}

const STATUS_FLAG: Record<NonNullable<CardReading['status']>, string> = {
  unconfirmed: 'Unconfirmed',
  loan: 'Loanword',
  unofficial: 'Unofficial',
  name: 'By sound',
};

function card(word: WordCard, expanded: boolean) {
  const { reading } = word;
  const flags: Child[] = [];
  if (word.errors.length > 0) flags.push(h('span', { class: 'flag-badge flag-error' }, icon('cross'), ISSUE_LABEL[word.errors[0]!.code]));
  if (word.unverified) flags.push(h('span', { class: 'flag-badge flag-unverified' }, 'Left as written'));
  if (reading?.status) flags.push(h('span', { class: 'flag-badge flag-status' }, icon('alert'), STATUS_FLAG[reading.status]));

  const summaryParts: Child[] = [
    h('span', { class: 'surface', lang: NAVI_LANG }, bare(word.surface)),
    h(
      'span',
      { class: 'sum' },
      reading
        ? [h('span', { class: 'pos' }, posLabel(reading.pos)), h('span', { class: 'gloss' }, reading.gloss ?? '')]
        : h('span', { class: 'pos' }, 'No dictionary reading'),
    ),
    flags.length > 0 ? h('span', { class: 'flags' }, ...flags) : null,
  ];

  const others = word.otherReadings;
  const body: Child[] = [
    reading ? morphemeChain(reading) : null,
    reading ? readingFacts(reading) : null,
    word.errors.some((e) => cardIssue(e)) ? h('ul', { class: 'card-issues' }, ...word.errors.map(cardIssue)) : null,
    others.length > 0
      ? h(
          'div',
          { class: 'others' },
          h('h4', {}, others.length === 1 ? 'Another reading' : `${others.length} other readings`),
          h(
            'ul',
            {},
            ...others.map((o) =>
              h(
                'li',
                {},
                h('span', { class: 'other-root', lang: NAVI_LANG }, o.root),
                ' ',
                h('span', { class: 'pos' }, posLabel(o.pos)),
                ' ',
                h('span', { class: 'gloss' }, o.gloss ?? ''),
                morphemeChain(o),
              ),
            ),
          ),
        )
      : null,
  ].filter(Boolean);
  const unit = String(word.unit);
  // Beside the card, not in its summary: a press there would open or close the card too.
  const speak = word.pronunciation ? listenButton(word.pronunciation, bare(word.surface)) : null;
  // A word with nothing more to show is a plain row; there is nothing to open.
  if (body.length === 0) {
    return h('li', { class: 'card-item' }, speak, h('div', { class: 'card card-flat', 'data-unit': unit }, h('div', { class: 'card-head' }, ...summaryParts)));
  }
  return h(
    'li',
    { class: 'card-item' },
    speak,
    h('details', { class: 'card', open: expanded, 'data-unit': unit }, h('summary', {}, ...summaryParts, icon('chevron')), h('div', { class: 'card-body' }, body)),
  );
}

function gaps(result: TranslateResult) {
  if (result.untranslatable.length === 0) return null;
  return h(
    'section',
    { class: 'gaps', 'aria-label': 'No verified equivalent found' },
    ...result.untranslatable.map((u) =>
      h(
        'div',
        { class: 'gap', role: 'note' },
        icon('alert'),
        h(
          'div',
          {},
          h('p', { class: 'gap-title' }, h('strong', {}, 'No verified equivalent found'), ' for ', h('q', {}, u.concept)),
          u.described
            ? h('p', { class: 'gap-described' }, 'Could be described in other words as ', h('b', { lang: NAVI_LANG }, u.described.navi), ', word for word ', h('q', {}, u.described.literal), '. It is not used in the translation.')
            : h('p', { class: 'gap-reason' }, `The model's note: ${u.reason}`),
          h('p', { class: 'gap-scope' }, "Only the dictionary entries looked up for this text were searched; Na'vi may still have a word for it."),
        ),
      ),
    ),
  );
}

function words(result: TranslateResult, human: string | null, humanName: string | null, options: RenderOptions): Node[] {
  const cards = result.breakdown ?? [];
  const out: Node[] = [];
  if (cards.length > 0) {
    const draft = result.direction === 'to_navi' && result.draft !== undefined;
    out.push(
      h(
        'div',
        { class: 'words-head' },
        h('h2', { id: 'words-heading' }, draft ? 'Words in the draft' : 'Word by word'),
        human !== null && result.glossLanguage !== human
          ? h(
              'p',
              { class: 'gloss-lang', 'data-gloss-lang': result.glossLanguage },
              `Glosses in ${languageNames.find((l) => l.code === result.glossLanguage)?.name ?? result.glossLanguage}, not ${humanName}`,
            )
          : null,
      ),
      // Into Na'vi the button is under the sentence itself, and a draft has none.
      ...(result.direction === 'from_navi' ? [listen(cards)].filter((el) => el !== null) : []),
      h('ol', { class: 'cards', 'aria-labelledby': 'words-heading' }, ...cards.map((c) => card(c, options.expanded))),
    );
  }
  return out;
}

export type Rating = 'good' | 'bad';

// What there is to rate: the translation, or the draft shown in its place.
export function outputOf(result: TranslateResult): string | null {
  const text = result.direction === 'to_navi' ? (result.sentence ?? result.draft) : result.translation;
  return text?.trim() ? text : null;
}

// One rating per result. A bad one offers `onSuggest`, where the reader can send a better translation:
// a button, not a link, because GA's outbound-click event would record the link's URL and the texts in it.
export function feedback(onSuggest: () => void, onRate: (rating: Rating) => void) {
  const answer = h('p', { class: 'feedback-answer', role: 'status' });
  const suggest = h('button', { type: 'button', class: 'suggest' }, 'Suggest it on GitHub');
  suggest.addEventListener('click', onSuggest);
  const buttons = (['good', 'bad'] as const).map((rating) => {
    const button = h('button', { type: 'button', class: `rate rate-${rating}`, 'aria-pressed': 'false', 'aria-label': rating === 'good' ? 'Right' : 'Wrong' }, icon('thumb'));
    button.addEventListener('click', () => {
      if (button.getAttribute('aria-disabled') === 'true') return;
      // aria-disabled, not disabled, so focus stays on the button.
      for (const b of buttons) b.setAttribute('aria-disabled', 'true');
      button.setAttribute('aria-pressed', 'true');
      append(
        answer,
        rating === 'good'
          ? ['Thanks!']
          : ['Thanks. Know a better one? ', suggest, ' (a public issue, with both texts).'],
      );
      onRate(rating);
    });
    return button;
  });
  return h('div', { class: 'feedback', role: 'group', 'aria-label': 'Rate this result' }, h('span', {}, 'Is this right?'), ...buttons, answer);
}

const duration = (ms: number) => {
  const minutes = ms / 60_000;
  if (Number.isInteger(minutes)) return minutes === 1 ? '1 minute' : `${minutes} minutes`;
  return `${Math.round(ms / 1000)} seconds`;
};

const FAILURE_TEXT: Record<Exclude<ApiFailure['kind'], 'api'>, string> = {
  timeout: `No answer from the translator after ${duration(BROWSER_TIMEOUT_MS)}. Try again.`,
  network: 'Could not reach the translator. Check your connection and try again.',
  bad_response: 'The translator sent an answer this page cannot read. Try again.',
  no_endpoint: 'This copy of the page has no translator address configured.',
};

function failureText(failure: ApiFailure): string {
  if (failure.kind !== 'api') return FAILURE_TEXT[failure.kind];
  switch (failure.code) {
    case 'busy':
      return 'The language model is busy or slow right now. Try again in a moment.';
    case 'not_configured':
      return 'The translator is not set up on the server, so it cannot translate right now.';
    case 'bad_request':
      return `The translator refused the text: ${failure.message || 'the request was not valid'}.`;
    case 'origin_not_allowed':
      return 'This page is not allowed to call the translator.';
    case 'method_not_allowed':
    case 'upstream_error':
      return 'The translation failed on the server. Try again.';
  }
}

export function render(view: View, targets: Targets, options: RenderOptions): string {
  targets.words.replaceChildren();
  targets.result.removeAttribute('aria-busy');
  targets.result.dataset.view = view.kind;
  switch (view.kind) {
    case 'empty':
      targets.result.replaceChildren(
        h(
          'div',
          { class: 'empty' },
          h('p', { class: 'empty-lead' }, "Type in your own language to get Na'vi, or swap and paste Na'vi to read it."),
          h('p', {}, "Every Na'vi word is checked against the Reykunyu dictionary, names it doesn't have are marked, and each word is broken down into its parts below."),
        ),
      );
      return '';
    case 'loading':
      targets.result.setAttribute('aria-busy', 'true');
      targets.result.replaceChildren(
        h('div', { class: 'empty loading' }, h('p', { class: 'empty-lead' }, 'Translating…'), h('p', {}, 'Checking each word against the dictionary. A long text can take a minute or two.')),
      );
      return 'Translating.';
    case 'failure': {
      const text = failureText(view.failure);
      const code = view.failure.kind === 'api' ? `${view.failure.code} (${view.failure.status})` : view.failure.kind;
      targets.result.replaceChildren(
        h(
          'div',
          { class: 'diagnostic failure', 'data-failure': view.failure.kind === 'api' ? view.failure.code : view.failure.kind },
          h('h3', {}, 'Translation failed'),
          h('p', {}, text),
          h('p', { class: 'code' }, `Error: ${code}`),
        ),
      );
      return `Translation failed. ${text}`;
    }
    case 'result': {
      const { result, human, humanName } = view;
      const rendered = result.direction === 'to_navi' ? renderToNavi(result) : renderFromNavi(result, human ?? 'en');
      targets.result.replaceChildren();
      append(targets.result, rendered.panel);
      // Under the translation and before what was verified, so neither is read as the whole text.
      const gap = gaps(result);
      const verdict = targets.result.querySelector('.verdict');
      if (gap && verdict) verdict.before(gap);
      else if (gap) targets.result.append(gap);
      targets.words.replaceChildren(...words(result, human, humanName, options));
      const gapCount = result.untranslatable.length;
      const described = result.untranslatable.filter((u) => u.described).length;
      const said = described > 0 ? ` ${described === gapCount ? (gapCount === 1 ? 'It' : 'They') : described === 1 ? 'One' : described} can be described in other words.` : '';
      return gapCount > 0 ? `${rendered.announce} No verified equivalent found for ${gapCount === 1 ? '1 concept' : `${gapCount} concepts`}.${said}` : rendered.announce;
    }
  }
}
