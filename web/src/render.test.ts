import { beforeEach, describe, expect, it } from 'vitest';
import type { TranslateResult } from '../../src/core/types.ts';
import * as fx from './fixtures.ts';
import { render, type Targets, type View } from './render.ts';

let targets: Targets;
beforeEach(() => {
  document.body.innerHTML = '<div id="result"></div><div id="words"></div>';
  targets = { result: document.getElementById('result')!, words: document.getElementById('words')! };
});

const show = (view: View, expanded = true) => render(view, targets, { expanded });
const showResult = (result: TranslateResult, human = 'en', humanName = 'English') => show({ kind: 'result', result, human, humanName });
const text = (el: Element | null) => el?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
// What a sighted reader sees: the hidden notes on marked words left out.
const seen = (el: Element | null) => {
  if (!el) return '';
  const copy = el.cloneNode(true) as Element;
  for (const hidden of copy.querySelectorAll('.sr-only')) hidden.remove();
  return text(copy);
};
const slot = () => targets.result.querySelector('[data-slot="result"]');
const capitalized = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const all = (selector: string) => [...document.querySelectorAll(selector)];

describe('a sentence in the result slot', () => {
  it('shows a validated sentence as "words verified", saying the meaning was not checked', () => {
    const announced = showResult(fx.validatedPassed);
    expect(seen(slot())).toBe('Oel ngati kameie.');
    expect(text(targets.result.querySelector('[data-status]'))).toBe('Words verified');
    expect(text(targets.result.querySelector('.verdict-note'))).toBe(
      'Each word and its form were checked against the dictionary; the meaning was not.',
    );
    expect(text(targets.result.querySelector('[data-case]'))).toBe('Case marking passed');
    expect(targets.result.querySelector('.diagnostic')).toBeNull();
    expect(announced).toBe('Words verified. Case marking passed.');
  });

  it('spells out an unchecked case outcome', () => {
    showResult(fx.validatedUnchecked);
    expect(targets.result.querySelector('[data-case]')!.getAttribute('data-case')).toBe('unchecked');
    expect(text(targets.result.querySelector('[data-case]'))).toBe('Case marking not checked for this sentence shape');
  });

  it('shows a sentence whose case marking failed as words verified, with the error listed and the word marked', () => {
    const announced = showResult(fx.caseFailed);
    expect(seen(slot())).toBe('Oel nga kameie.');
    // Every word parsed exactly; only the case marking failed.
    expect(text(targets.result.querySelector('[data-status]'))).toBe('Words verified');
    expect(targets.result.querySelector('[data-status]')!.getAttribute('data-status')).toBe('unvalidated');
    expect(text(targets.result.querySelector('[data-case]'))).toBe('Case marking failed');
    const flagged = slot()!.querySelector('mark.flag')!;
    // Marked by more than colour: a wavy underline and a title naming the problem.
    expect(seen(flagged)).toBe('kameie');
    expect(text(flagged.querySelector('.sr-only'))).toBe('(Case marking)');
    expect(flagged.getAttribute('title')).toBe('Case marking');
    expect(text(targets.result.querySelector('.issues [data-code="case_agreement"]'))).toContain('Case marking');
    expect(announced).toBe('Words verified. Case marking failed.');
  });

  it('names an adjective without its a in the checks and the announcement', () => {
    const announced = showResult(fx.attributiveFailed);
    expect(text(targets.result.querySelector('[data-status]'))).toBe('Words verified');
    expect(text(targets.result.querySelector('[data-attributive]'))).toBe('Adjective without a');
    expect(text(targets.result.querySelector('.issues [data-code="attributive"]'))).toContain('Adjective without a');
    expect(announced).toBe('Words verified. Case marking not checked. Adjective without a.');
  });

  it('says not verified when a word is not the one the model claimed', () => {
    const announced = showResult(fx.claimMismatch);
    expect(seen(slot())).toBe('Oel ngati kameie.');
    expect(text(targets.result.querySelector('[data-status]'))).toBe('Not verified');
    expect(seen(slot()!.querySelector('mark.flag'))).toBe('kameie');
    expect(announced).toBe('Not verified. Case marking not checked.');
  });
});

describe('listening', () => {
  const button = () => document.querySelector<HTMLButtonElement>('.listen button');

  it('pauses at punctuation inside a closing quotation mark too', () => {
    const quoted = structuredClone(fx.validatedPassed);
    if (quoted.direction !== 'to_navi') throw new Error('expected a translation into Na\'vi');
    const last = quoted.breakdown!.at(-1)!;
    last.surface = `${last.surface.replace(/[.,!?:;]+$/, '')}."`;
    showResult(quoted);
    expect(button()!.dataset.ipa).toBe('wɛl ˈŋa.ti ˈka.mɛ.i.ɛ |');
  });

  it("puts the Na'vi sentence's IPA and a button under it, with a pause at punctuation", () => {
    showResult(fx.validatedPassed);
    expect(targets.result.contains(button())).toBe(true);
    expect(button()!.dataset.ipa).toBe('wɛl ˈŋa.ti ˈka.mɛ.i.ɛ |');
    expect(text(document.querySelector('.ipa'))).toBe('wɛl ˈŋa.ti ˈka.mɛ.i.ɛ');
    expect(text(document.querySelector('.listen-note'))).toBe('Approximate synthetic voice');
  });

  it("puts it with the words when the Na'vi is the input", () => {
    showResult({ ...fx.fromNaviValidated, breakdown: fx.validatedPassed.breakdown } as TranslateResult);
    expect(targets.words.contains(button())).toBe(true);
  });

  it('puts a button beside each word that has a pronunciation, in a draft too', () => {
    const [first, ...rest] = fx.draftUnknown.breakdown!;
    showResult({ ...fx.draftUnknown, breakdown: [{ ...first!, pronunciation: 'a' }, ...rest.map((c) => ({ ...c, pronunciation: null }))] } as TranslateResult);
    const items = [...document.querySelectorAll('.card-item')];
    expect(items.length).toBeGreaterThan(1);
    expect(items.map((li) => li.querySelector<HTMLElement>('button')?.dataset.ipa ?? null)).toEqual(['a', ...rest.map(() => null)]);
  });

  it('offers no sentence for a draft, or when a word has no pronunciation', () => {
    const spoken = (r: TranslateResult) => ({ ...r, breakdown: r.breakdown!.map((c) => ({ ...c, pronunciation: 'a' })) }) as TranslateResult;
    showResult(spoken(fx.draftUnknown));
    expect(button()).toBeNull();
    // The other words have one.
    showResult(fx.caseFailed);
    expect(button()).toBeNull();
  });
});

describe('a draft in the diagnostic, never in the result slot', () => {
  it.each([
    ['an invented word', fx.draftUnknown, "tswam'a'", 'Not in the dictionary', null],
    ['a correction-only form', fx.draftCorrected, 'kaeiyme', 'Only reachable by a correction', 'Corrections offered: kameie (kame)'],
    ['a respelled form', fx.draftRespelled, 'Bay', 'Not a Forest spelling', 'Forest spelling: pxay'],
  ] as const)('%s', (_, result, wordText, label, hint) => {
    showResult(result);
    expect(slot()).toBeNull();
    expect(targets.result.querySelector('[data-status]')).toBeNull();
    const diagnostic = targets.result.querySelector('[data-diagnostic="draft"]')!;
    expect(text(diagnostic.querySelector('figcaption'))).toBe('Draft, not a translation');
    expect(seen(diagnostic.querySelector('.draft-text'))).toBe(result.draft);
    expect(seen(diagnostic.querySelector('mark.flag'))).toBe(wordText);
    const issue = diagnostic.querySelector('.issue')!;
    expect(text(issue.querySelector('strong'))).toBe(label);
    expect(text(issue.querySelector('.issue-word'))).toBe(wordText);
    if (hint) expect(text(issue.querySelector('.hint'))).toBe(hint);
    expect(text(targets.words.querySelector('h2'))).toBe('Words in the draft');
  });

  it('labels a validation_unavailable draft as unverified, with nothing marked as checked', () => {
    const announced = showResult(fx.unavailable);
    expect(slot()).toBeNull();
    const diagnostic = targets.result.querySelector('[data-diagnostic="unavailable"]')!;
    expect(text(diagnostic.querySelector('figcaption'))).toBe('Unverified draft, not a translation');
    expect(seen(diagnostic.querySelector('.draft-text'))).toBe('Oel ngati kameie.');
    expect(targets.result.querySelector('[data-status="validated"]')).toBeNull();
    expect(targets.words.querySelector('.card')).toBeNull();
    expect(announced).toContain('unverified draft');
  });
});

describe('Na\'vi input', () => {
  it('shows an unverified span as written in the translation and lists it as not translated', () => {
    showResult(fx.fromNaviUnverified, 'ko', '한국어');
    expect(seen(slot())).toBe('저는 당신을 blorpa 기쁘게 봐요.');
    expect(slot()!.getAttribute('lang')).toBe('ko');
    expect(seen(slot()!.querySelector('mark.as-written'))).toBe('blorpa');
    const spans = targets.result.querySelector('.spans')!;
    expect(text(spans.querySelector('h3'))).toBe('Not translated');
    expect(all('.spans li').map(text)).toEqual(['blorpa']);
    expect(text(targets.words.querySelector('.card[data-unit="2"] .flag-unverified'))).toBe('Left as written');
  });

  it('withholds a translation that lost a placeholder and lists the spans', () => {
    showResult(fx.fromNaviWithheld);
    expect(slot()).toBeNull();
    const diagnostic = targets.result.querySelector('[data-diagnostic="withheld"]')!;
    expect(text(diagnostic.querySelector('h3'))).toBe('Translation withheld');
    expect([...diagnostic.querySelectorAll('.spans li')].map(text)).toEqual(['blorpa']);
    expect(diagnostic.querySelector('[data-code="placeholder"]')).not.toBeNull();
  });

  it('shows a validated translation with the input words verified', () => {
    showResult(fx.fromNaviValidated);
    expect(seen(slot())).toBe('I see you, brother.');
    expect(text(targets.result.querySelector('[data-status]'))).toBe('Words verified');
  });
});

describe('Na\'vi input whose words all parsed', () => {
  it('says the words were verified when only the case marking failed', () => {
    const announced = showResult(fx.fromNaviCaseFailed);
    expect(seen(slot())).toBe('I see you.');
    expect(text(targets.result.querySelector('[data-status]'))).toBe('Words verified');
    expect(text(targets.result.querySelector('[data-case]'))).toBe('Case marking failed');
    expect(targets.result.querySelector('.issues [data-code="case_agreement"]')).not.toBeNull();
    expect(announced).toBe('Words verified. Case marking failed.');
  });

  it('says not all words were verified when an input word is not in the dictionary', () => {
    showResult(fx.fromNaviUnverified);
    expect(text(targets.result.querySelector('[data-status]'))).toBe('Not all words verified');
  });
});

describe('an empty draft', () => {
  it('shows no draft box and lets the gap flags explain', () => {
    const announced = showResult(fx.emptyDraftGap);
    expect(slot()).toBeNull();
    const diagnostic = targets.result.querySelector('[data-diagnostic="empty-draft"]')!;
    expect(text(diagnostic.querySelector('h3'))).toBe('No translation');
    expect(text(diagnostic)).toContain('No translation was produced for this text.');
    expect(text(diagnostic)).not.toContain('not in the dictionary');
    expect(targets.result.querySelector('.draft')).toBeNull();
    expect(targets.result.querySelector('[data-code="no_words"]')).toBeNull();
    expect(text(targets.result.querySelector('.gap-title'))).toBe('No verified equivalent found for Wi-Fi password');
    expect(announced).toContain('No translation was produced.');
  });

  it('can still show how the thing left out could be described', () => {
    const [gap] = fx.emptyDraftGap.untranslatable;
    showResult({ ...fx.emptyDraftGap, untranslatable: [{ ...gap!, described: { navi: 'tsko a sop', literal: 'bow that travels' } }] });
    expect(text(targets.result.querySelector('.gap-described'))).toContain('Could be described in other words as tsko a sop');
    expect(text(targets.result)).not.toContain("no Na'vi words");
  });
});

describe('text from the API', () => {
  it('renders markup in a sentence, a concept, a reason and a message as plain text', () => {
    const evil = '<img src=x onerror="window.__pwned=1">';
    const result: TranslateResult = {
      ...fx.caseFailed,
      sentence: `Oel ${evil}`,
      errors: [{ code: 'case_agreement', unit: null, message: evil }],
      untranslatable: [{ concept: evil, reason: evil }],
    } as TranslateResult;
    showResult(result);
    expect(document.querySelector('img')).toBeNull();
    expect(seen(slot())).toBe(`Oel ${evil}`);
    expect(text(targets.result.querySelector('.issue-message'))).toBe(capitalized(evil));
    expect(text(targets.result.querySelector('.gap-title q'))).toBe(evil);
    expect(text(targets.result.querySelector('.gap-reason'))).toBe(`The model's note: ${evil}`);
  });
});

describe('word cards', () => {
  it('shows one card per word in sentence order, with kameie\'s ‹ei› infix and its meaning', () => {
    showResult(fx.validatedPassed);
    expect(all('.card .surface').map(text)).toEqual(['Oel', 'ngati', 'kameie']);
    const kameie = document.querySelector('.card[data-unit="2"]')!;
    const parts = [...kameie.querySelectorAll('.chain > .morph')].map((m) => [text(m.querySelector('.morph-form')), text(m.querySelector('.morph-meaning'))]);
    expect(parts).toEqual([
      ['kame', 'root'],
      ['‹ei›', 'positive affect'],
    ]);
    expect(text(kameie.querySelector('.pos'))).toBe('transitive verb');
  });

  it('opens cards on wide screens and leaves them as rows on narrow ones', () => {
    show({ kind: 'result', result: fx.validatedPassed, human: 'en', humanName: 'English' }, true);
    expect(all('details.card').every((d) => (d as HTMLDetailsElement).open)).toBe(true);
    show({ kind: 'result', result: fx.validatedPassed, human: 'en', humanName: 'English' }, false);
    expect(all('details.card').some((d) => (d as HTMLDetailsElement).open)).toBe(false);
  });

  it.each([
    ['unconfirmed', fx.warnUnconfirmed, 'Unconfirmed word', 'Unconfirmed'],
    ['loan', fx.warnLoan, 'Loanword', 'Loanword'],
    ['unofficial', fx.warnUnofficial, 'Unofficial word', 'Unofficial'],
  ] as const)('warns about a word marked %s, in the result and on its card', (code, result, label, badge) => {
    showResult(result);
    const note = targets.result.querySelector(`.note[data-code="${code}"]`)!;
    expect(text(note.querySelector('strong'))).toBe(label);
    expect(text(targets.words.querySelector('.flag-status'))).toBe(badge);
    expect(text(targets.result.querySelector('[data-status]'))).toBe('Words verified');
  });
});

describe('a name written by its sound', () => {
  it('is marked, and left out of what the words are said to be', () => {
    showResult(fx.warnName);
    expect(text(targets.result.querySelector('.note[data-code="name"] strong'))).toBe('Name written by sound');
    expect(text(targets.words.querySelector('.flag-status'))).toBe('By sound');
    expect(text(targets.result.querySelector('[data-status]'))).toBe('Words verified, except names');
    expect(text(targets.result.querySelector('.verdict-note'))).toContain('but the names');
  });
});

describe('gaps and gloss language', () => {
  it('flags a reported gap as "No verified equivalent found", never as Na\'vi lacking the word', () => {
    showResult(fx.draftUnknown);
    const gap = targets.result.querySelector('.gap')!;
    expect(text(gap.querySelector('.gap-title'))).toBe('No verified equivalent found for password');
    expect(text(gap)).toContain('Na\'vi may still have a word for it');
    expect(text(gap.querySelector('.gap-title'))).not.toMatch(/no word|lacks|doesn't have/i);
  });

  it('says how a thing with no equivalent could be described, and that none was found', () => {
    const announced = showResult(fx.describedGap);
    const [said, missing] = [...targets.result.querySelectorAll('.gap')];
    expect(text(said!.querySelector('.gap-title'))).toBe('No verified equivalent found for fan');
    expect(text(said!.querySelector('.gap-described'))).toBe("Could be described in other words as txawnulsrung a 'ärìp yat, word for word machine · that · move · air. It is not used in the translation.");
    expect(said!.querySelector('.gap-described b')!.getAttribute('lang')).toBe('art-x-navi');
    expect(said!.querySelector('.gap-reason')).toBeNull();
    expect(text(missing!.querySelector('.gap-reason'))).toContain('No word.');
    expect(announced).toContain('No verified equivalent found for 2 concepts. One can be described in other words.');
  });

  it('labels English glosses when the human language is Korean', () => {
    showResult(fx.koreanValidatedGap, 'ko', '한국어');
    expect(text(targets.words.querySelector('[data-gloss-lang]'))).toBe('Glosses in English, not 한국어');
    // Between the translation and what was verified.
    const order = [...targets.result.children].map((el) => el.classList[0]);
    expect(order.indexOf('gaps')).toBeGreaterThan(order.indexOf('slot'));
    expect(order.indexOf('gaps')).toBeLessThan(order.indexOf('verdict'));
  });

  it('shows no gloss-language label when the glosses are in the chosen language', () => {
    showResult(fx.validatedPassed, 'en', 'English');
    expect(targets.words.querySelector('[data-gloss-lang]')).toBeNull();
  });
});

describe('failures', () => {
  it('shows a typed API error with its code', () => {
    const announced = show({ kind: 'failure', failure: { kind: 'api', status: 503, code: 'busy', message: 'the language model is busy or slow; try again in a moment' } });
    const failure = targets.result.querySelector('[data-failure="busy"]')!;
    expect(text(failure.querySelector('h3'))).toBe('Translation failed');
    expect(text(failure)).toContain('busy or slow right now');
    expect(text(failure.querySelector('.code'))).toBe('Error: busy (503)');
    expect(targets.words.childElementCount).toBe(0);
    expect(announced).toMatch(/^Translation failed\./);
  });

  it('shows a timeout', () => {
    show({ kind: 'failure', failure: { kind: 'timeout' } });
    expect(text(targets.result.querySelector('[data-failure="timeout"]'))).toContain('No answer from the translator after 4 minutes');
  });

  it('clears a previous result while loading', () => {
    showResult(fx.draftUnknown);
    show({ kind: 'loading' });
    expect(targets.result.getAttribute('aria-busy')).toBe('true');
    expect(targets.result.querySelector('.diagnostic, [data-slot]')).toBeNull();
    expect(targets.words.childElementCount).toBe(0);
  });
});
