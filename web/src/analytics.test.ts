import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FromNaviResult, TranslateResult } from '../../src/core/types.ts';
import type { ApiOutcome } from './api.ts';
import { resultLabel, trackTranslate } from './analytics.ts';
import * as fx from './fixtures.ts';
import { mountApp } from './main.ts';

afterEach(() => {
  delete window.gtag;
});

const ok = (result: Extract<ApiOutcome, { ok: true }>['result']) => ({ ok: true, result }) as const;

describe('trackTranslate', () => {
  it('does nothing without gtag', () => {
    expect(window.gtag).toBeUndefined();
    expect(() => trackTranslate('to_navi', 'en', ok(fx.validatedPassed))).not.toThrow();
  });

  it('sends exactly direction, lang and result', () => {
    const gtag = vi.fn();
    window.gtag = gtag;
    trackTranslate('from_navi', 'ko', ok(fx.fromNaviWithheld));
    expect(gtag).toHaveBeenCalledTimes(1);
    expect(gtag).toHaveBeenCalledWith('event', 'translate', { direction: 'from_navi', lang: 'ko', result: 'withheld' });
  });

  it('labels every outcome', () => {
    expect(resultLabel(ok(fx.validatedPassed))).toBe('validated');
    expect(resultLabel(ok(fx.caseFailed))).toBe('unvalidated');
    expect(resultLabel(ok(fx.draftUnknown))).toBe('draft');
    expect(resultLabel(ok(fx.unavailable))).toBe('unavailable');
    expect(resultLabel(ok(fx.fromNaviValidated))).toBe('validated');
    expect(resultLabel(ok(fx.fromNaviUnverified))).toBe('unvalidated');
    expect(resultLabel(ok(fx.fromNaviWithheld))).toBe('withheld');
    const noWords: FromNaviResult = {
      direction: 'from_navi',
      caseCheck: 'unchecked',
      warnings: [],
      glossLanguage: 'en',
      untranslatable: [],
      status: 'unvalidated',
      unverifiedInput: [],
      errors: [{ code: 'no_words', unit: null, message: 'no translatable words' }],
      breakdown: [],
    };
    expect(resultLabel(ok(noWords))).toBe('no_words');
    // A placeholder the model invented, with no unverified input: still withheld, not "no words".
    const invented: FromNaviResult = { ...noWords, errors: [{ code: 'placeholder', unit: null, message: 'unexpected placeholder ⟦3⟧' }] };
    expect(resultLabel(ok(invented))).toBe('withheld');
    expect(resultLabel({ ok: false, failure: { kind: 'api', status: 503, code: 'busy', message: 'Busy' } })).toBe('busy');
    expect(resultLabel({ ok: false, failure: { kind: 'timeout' } })).toBe('timeout');
    expect(resultLabel({ ok: false, failure: { kind: 'network' } })).toBe('network');
  });
});

describe('the app', () => {
  it('sends one translate event per finished request, never the text', async () => {
    const gtag = vi.fn();
    window.gtag = gtag;
    document.body.innerHTML = '<main id="root"></main>';
    mountApp(document.getElementById('root')!, { translate: async () => ok(fx.fromNaviValidated), speaker: { prepare: async () => ({ rate: 1, samples: new Float32Array() }), speak: async () => {}, stop: () => {} } });
    const send = async () => {
      document.querySelector<HTMLTextAreaElement>('#text')!.value = 'Oel ngati kameie';
      document.querySelector<HTMLFormElement>('#form')!.requestSubmit();
      await new Promise((resolve) => setTimeout(resolve, 0));
    };
    await send();
    document.querySelector<HTMLButtonElement>('#swap')!.click();
    await send();
    // Into Na'vi the input's language is not known.
    expect(gtag.mock.calls).toEqual([
      ['event', 'translate', { direction: 'to_navi', lang: 'any', result: 'validated' }],
      ['event', 'translate', { direction: 'from_navi', lang: 'en', result: 'validated' }],
    ]);
    // A rating says which kind of result it was about, and no more.
    gtag.mockClear();
    document.querySelector<HTMLButtonElement>('.rate-bad')!.click();
    document.querySelector<HTMLButtonElement>('.rate-bad')!.click();
    expect(gtag.mock.calls).toEqual([['event', 'translate_feedback', { rating: 'bad', direction: 'from_navi', lang: 'en', result: 'validated' }]]);
  });

  it('says where a sound was started, not when one is stopped', async () => {
    const gtag = vi.fn();
    window.gtag = gtag;
    document.body.innerHTML = '<main id="root"></main><table id="phrases"><tr><th data-ipa="i.ˈɾa.jo |">Irayo.</th></tr></table>';
    mountApp(document.getElementById('root')!, {
      translate: async () => ok(fx.validatedPassed),
      // A sound that goes on until it is stopped.
      speaker: { prepare: async () => ({ rate: 1, samples: new Float32Array() }), speak: () => new Promise(() => {}), stop: () => {} },
      phrases: document.getElementById('phrases'),
    });
    document.querySelector<HTMLTextAreaElement>('#text')!.value = 'I see you';
    document.querySelector<HTMLFormElement>('#form')!.requestSubmit();
    await new Promise((resolve) => setTimeout(resolve, 0));
    gtag.mockClear();
    const press = (selector: string) => document.querySelector<HTMLButtonElement>(selector)!.click();
    press('.listen button');
    press('.listen button');
    press('#words button[data-ipa]');
    press('#phrases button[data-ipa]');
    expect(gtag.mock.calls).toEqual([
      ['event', 'listen', { placement: 'sentence' }],
      ['event', 'listen', { placement: 'word' }],
      ['event', 'listen', { placement: 'phrase' }],
    ]);
  });

  it("calls the Na'vi a visitor typed a sentence too, though its button is among the word cards", async () => {
    const gtag = vi.fn();
    window.gtag = gtag;
    document.body.innerHTML = '<main id="root"></main>';
    mountApp(document.getElementById('root')!, { translate: async () => ok({ ...fx.fromNaviValidated, breakdown: fx.validatedPassed.breakdown } as TranslateResult), speaker: { prepare: async () => ({ rate: 1, samples: new Float32Array() }), speak: async () => {}, stop: () => {} } });
    document.querySelector<HTMLButtonElement>('#swap')!.click();
    document.querySelector<HTMLTextAreaElement>('#text')!.value = 'Oel ngati kameie';
    document.querySelector<HTMLFormElement>('#form')!.requestSubmit();
    await new Promise((resolve) => setTimeout(resolve, 0));
    gtag.mockClear();
    document.querySelector<HTMLButtonElement>('#words .listen button')!.click();
    expect(gtag.mock.calls).toEqual([['event', 'listen', { placement: 'sentence' }]]);
  });
});
