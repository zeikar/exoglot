import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiOutcome, TranslateRequest } from './api.ts';
import * as fx from './fixtures.ts';
import type { Sound } from './speech.ts';
import { ANY_LANGUAGE, NOTICE, mountApp, notNaviScript, preferredLanguage, readouts, suggestUrl } from './main.ts';

// happy-dom has no canvas, so the strip is its own test (waveform.test.ts); here, what it is told.
const strip = vi.hoisted(() => ({ setSeed: vi.fn(), setSound: vi.fn(), setProgress: vi.fn(), setBusy: vi.fn() }));
vi.mock('./waveform.ts', async (original) => ({ ...(await original<typeof import('./waveform.ts')>()), createWaveform: () => strip }));

let calls: TranslateRequest[];
let answer: (outcome: ApiOutcome) => void;
let spoken: string[];
let prepared: string[];
let prepare: () => Promise<Sound>;
let startSound: (progress: () => number) => void;
let endSound: (error?: Error) => void;
const stop = vi.fn();

function mount(preferred: string[] = ['en-US']) {
  document.body.innerHTML = '<main id="root"></main><table id="phrases"><tr><th data-ipa="i.ˈɾa.jo |">Irayo.</th></tr></table>';
  calls = [];
  spoken = [];
  prepared = [];
  prepare = async () => ({ rate: 22050, samples: new Float32Array(8) });
  stop.mockClear();
  mountApp(document.getElementById('root')!, {
    translate: (request) => {
      calls.push(request);
      return new Promise<ApiOutcome>((resolve) => (answer = resolve));
    },
    preferred,
    phrases: document.getElementById('phrases'),
    speaker: {
      prepare: (ipa) => {
        prepared.push(ipa);
        return prepare();
      },
      speak: (ipa, onStart) => {
        spoken.push(ipa);
        startSound = (progress) => onStart?.(progress);
        return new Promise((resolve, reject) => (endSound = (error) => (error ? reject(error) : resolve())));
      },
      stop,
    },
  });
}

const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const textarea = () => $<HTMLTextAreaElement>('#text');
const sides = () => [$('#from').textContent, $('#to').textContent];
const target = () => $<HTMLSelectElement>('#target');
const type = (value: string) => {
  textarea().value = value;
  textarea().dispatchEvent(new Event('input'));
};
const choose = (select: HTMLSelectElement, value: string) => {
  select.value = value;
  select.dispatchEvent(new Event('change'));
};
const submit = () => $<HTMLFormElement>('#form').requestSubmit();
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => mount());

describe('before anything is submitted', () => {
  it('shows the sharing notice right beside the input', () => {
    const notice = $('#notice');
    expect(notice.textContent).toBe(NOTICE);
    expect(NOTICE).toBe("Please don't enter anything private. OpenAI may keep your text and train on it, and we may read it.");
    expect(notice.hidden).toBe(false);
    // The element right after the text field, and read out with it.
    expect(textarea().closest('.text-field')!.nextElementSibling).toBe(notice);
    expect(textarea().getAttribute('aria-describedby')).toContain('notice');
  });

  it('labels every control', () => {
    $('#swap').click();
    for (const control of document.querySelectorAll('select, textarea')) {
      expect(document.querySelector(`label[for="${control.id}"]`)?.textContent).toBeTruthy();
    }
    expect($('#swap').getAttribute('aria-label')).toBe('Swap direction');
    expect($('#submit').textContent).toBe('Translate');
  });

  it('counts characters against the 200 cap', () => {
    expect($('#count').textContent).toBe('0 / 200');
    type('Oel ngati kameie');
    expect($('#count').textContent).toBe('16 / 200');
    type('a'.repeat(201));
    expect($('#count').classList.contains('over')).toBe(true);
    submit();
    expect(calls).toHaveLength(0);
    expect($('#input-error').textContent).toBe('Shorten the text to 200 characters or fewer.');
  });

  it("starts into Na'vi from any language, with nothing to choose", () => {
    expect(sides()).toEqual([`From ${ANY_LANGUAGE}`, "Into Na'vi"]);
    expect(document.querySelector('select')).toBeNull();
  });
});

describe('rating a translation', () => {
  const rate = (rating: 'good' | 'bad') => $<HTMLButtonElement>(`.rate-${rating}`);
  const translate = async (outcome: ApiOutcome, text = 'I see you') => {
    type(text);
    submit();
    answer(outcome);
    await settle();
  };

  it('offers an issue with both texts after a bad rating, and takes one rating', async () => {
    await translate({ ok: true, result: fx.validatedPassed });
    expect(document.querySelector('.suggest')).toBeNull();
    rate('bad').click();
    rate('good').click();
    expect(rate('bad').getAttribute('aria-pressed')).toBe('true');
    expect(rate('good').getAttribute('aria-pressed')).toBe('false');
    expect(document.querySelectorAll('.suggest')).toHaveLength(1);
    // A link would hand its URL, and the texts in it, to GA's outbound-click event.
    expect(document.querySelector('.feedback a')).toBeNull();
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    $('.suggest').click();
    expect(open).toHaveBeenCalledWith(suggestUrl('I see you', fx.validatedPassed.sentence!), '_blank', 'noopener,noreferrer');
    open.mockRestore();
  });

  it('fills the issue in with the texts as they are', () => {
    const body = new URL(suggestUrl('배고파 & #1?', "Oel ngati kameie")).searchParams.get('body')!;
    expect(body).toContain('\n배고파 & #1?\n');
    expect(body).toContain('\nOel ngati kameie\n');
  });

  it('asks about a draft, but not when there is no output', async () => {
    await translate({ ok: true, result: fx.draftUnknown });
    expect(document.querySelector('.feedback')).not.toBeNull();
    await translate({ ok: true, result: fx.fromNaviWithheld });
    expect(document.querySelector('.feedback')).toBeNull();
    await translate({ ok: false, failure: { kind: 'timeout' } });
    expect(document.querySelector('.feedback')).toBeNull();
  });
});

describe('the direction', () => {
  it("swaps, and out of Na'vi offers the registered languages to translate into", () => {
    type('I see you');
    $('#swap').click();
    expect(sides()).toEqual(["From Na'vi", 'Translate intoEnglish한국어EspañolFrançaisDeutschPortuguês日本語中文']);
    expect([...target().options].map((o) => o.value)).toEqual(['en', 'ko', 'es', 'fr', 'de', 'pt', 'ja', 'zh']);
    expect(target().value).toBe('en');
    expect(textarea().value).toBe('I see you');
    expect(textarea().lang).toBe('art-x-navi');
    $('#swap').click();
    expect(sides()).toEqual([`From ${ANY_LANGUAGE}`, "Into Na'vi"]);
    expect(textarea().lang).toBe('');
  });

  it("offers the reader's own language first", () => {
    expect(preferredLanguage(['ko-KR', 'en-US'])).toBe('ko');
    expect(preferredLanguage(['it', 'pt-BR'])).toBe('pt');
    expect(preferredLanguage(['it'])).toBe('en');
    expect(preferredLanguage([])).toBe('en');
    mount(['ko-KR']);
    expect(textarea().placeholder).toBe('만나서 반가워요.');
    $('#swap').click();
    expect(target().value).toBe('ko');
  });

  it('keeps the chosen language when the direction goes back and forth', () => {
    $('#swap').click();
    choose(target(), 'ja');
    $('#swap').click();
    $('#swap').click();
    expect(target().value).toBe('ja');
  });
});

describe('submitting', () => {
  it('blocks a second submit while loading and clears the stale result first', async () => {
    type('I see you');
    submit();
    answer({ ok: true, result: fx.draftUnknown });
    await settle();
    expect($('#result').querySelector('.diagnostic')).not.toBeNull();
    expect($('#words').querySelector('.card')).not.toBeNull();

    submit();
    expect($('#result').querySelector('.diagnostic')).toBeNull();
    expect($('#words').childElementCount).toBe(0);
    expect($('#submit').getAttribute('aria-disabled')).toBe('true');
    submit();
    expect(calls).toHaveLength(2);
    answer({ ok: true, result: fx.validatedPassed });
    await settle();
    expect($('#submit').getAttribute('aria-disabled')).toBe('false');
    expect($('[data-slot="result"]').textContent).toBe('Oel ngati kameie.');
  });

  it('keeps focus on the button while loading', () => {
    type('I see you');
    $('#submit').focus();
    submit();
    expect($<HTMLButtonElement>('#submit').disabled).toBe(false);
    expect(document.activeElement).toBe($('#submit'));
  });

  it("sends the normalized text and the target: Na'vi, or the language to translate it into", () => {
    type('  I   see you ');
    submit();
    expect(calls[0]).toEqual({ text: 'I see you', target: 'navi' });
    answer({ ok: false, failure: { kind: 'timeout' } });
    mount();
    $('#swap').click();
    choose(target(), 'ko');
    type('  Oel  ngati kame’ie ');
    submit();
    expect(calls[0]).toEqual({ text: "Oel ngati kame'ie", target: 'ko' });
  });

  it('keeps the text and the direction after a failed request and after a new result', async () => {
    type('나는 형을 정말 사랑해.');
    submit();
    answer({ ok: false, failure: { kind: 'api', status: 502, code: 'upstream_error', message: 'the translation failed' } });
    await settle();
    expect($('[data-failure="upstream_error"]')).not.toBeNull();
    expect(textarea().value).toBe('나는 형을 정말 사랑해.');
    expect(sides()).toEqual([`From ${ANY_LANGUAGE}`, "Into Na'vi"]);

    submit();
    answer({ ok: true, result: fx.koreanValidatedGap });
    await settle();
    expect(textarea().value).toBe('나는 형을 정말 사랑해.');
    expect(sides()).toEqual([`From ${ANY_LANGUAGE}`, "Into Na'vi"]);
    // Into Na'vi the input's language is not known, so the English glosses are not set against it.
    expect(document.querySelector('[data-gloss-lang]')).toBeNull();
  });

  it("says the glosses are English when a Na'vi text is translated into another language", async () => {
    $('#swap').click();
    choose(target(), 'ko');
    type('Oel ngati kameie');
    submit();
    answer({ ok: true, result: fx.fromNaviValidated });
    await settle();
    expect($('[data-gloss-lang]').textContent).toBe('Glosses in English, not 한국어');
  });

  it('announces the outcome in a live region', async () => {
    vi.useFakeTimers();
    try {
      type('I see you');
      submit();
      answer({ ok: true, result: fx.validatedPassed });
      await vi.advanceTimersByTimeAsync(200);
      const live = $('#live');
      expect(live.getAttribute('role')).toBe('status');
      expect(live.textContent).toBe('Words verified. Case marking passed.');
    } finally {
      vi.useRealTimers();
    }
  });

  it("translates the box's example when nothing is typed, and leaves it in the box", () => {
    type('   ');
    submit();
    expect(calls).toEqual([{ text: 'I see you.', target: 'navi' }]);
    expect(textarea().value).toBe('I see you.');
    expect($('#count').textContent).toBe('10 / 200');
    expect($('#input-error').hidden).toBe(true);
  });

  it('drops the example for the new one when the direction or language changes, but keeps typed text', async () => {
    submit();
    answer({ ok: true, result: fx.validatedPassed });
    await settle();
    $('#swap').click();
    expect(textarea().value).toBe('');
    expect($('#count').textContent).toBe('0 / 200');
    submit();
    expect(calls[1]).toEqual({ text: 'Oel ngati kameie.', target: 'en' });
    choose(target(), 'ko');
    expect(textarea().value).toBe('Oel ngati kameie.');
    $('#swap').click();
    expect(textarea().value).toBe('');
    expect(textarea().placeholder).toBe('만나서 반가워요.');
    type('Kaltxì');
    $('#swap').click();
    expect(textarea().value).toBe('Kaltxì');
  });
});

describe("text that is plainly not Na'vi", () => {
  it('is told by its script, leaving Latin text and the odd foreign name alone', () => {
    for (const text of ['배고파', 'お腹が空いた', '我饿了', 'Я голоден', '大韓民國 만세']) expect(notNaviScript(text), text).toBe(true);
    for (const text of ['Oel ngati kameie', 'Oel ngati kameie, ma 민수', 'I am hungry', '']) expect(notNaviScript(text), text).toBe(false);
  });

  it("offers to translate it into Na'vi instead, and does it in one press", () => {
    $('#swap').click();
    type('배고파');
    expect($('#script-hint').hidden).toBe(false);
    expect($('#script-hint').textContent).toBe("This doesn't look like Na'vi. Translate into Na'vi");
    $('#script-switch').click();
    expect(calls).toEqual([{ text: '배고파', target: 'navi' }]);
    expect(sides()).toEqual([`From ${ANY_LANGUAGE}`, "Into Na'vi"]);
    expect($('#script-hint').hidden).toBe(true);
    expect(document.activeElement).toBe($('#submit'));
  });

  it("is never questioned on the way into Na'vi", () => {
    type('배고파');
    expect($('#script-hint').hidden).toBe(true);
  });

  it('announces the suggestion in the live region', async () => {
    vi.useFakeTimers();
    try {
      $('#swap').click();
      type('배고파');
      await vi.advanceTimersByTimeAsync(200);
      expect($('#live').textContent).toBe("This doesn't look like Na'vi.");
    } finally {
      vi.useRealTimers();
    }
  });

  it('waits for the request under way, and says so', () => {
    $('#swap').click();
    type('배고파');
    submit();
    expect($('#script-switch').getAttribute('aria-disabled')).toBe('true');
    $('#script-switch').click();
    expect(calls).toHaveLength(1);
    expect(sides()[0]).toBe("From Na'vi");
  });

  it('goes away when the text or the direction changes', () => {
    $('#swap').click();
    type('배고파');
    expect($('#script-hint').hidden).toBe(false);
    $('#swap').click();
    expect($('#script-hint').hidden).toBe(true);
    $('#swap').click();
    type('Kaltxì');
    expect($('#script-hint').hidden).toBe(true);
  });
});

describe('decorative readouts', () => {
  it('are derived from the text alone', () => {
    expect(readouts('Oel ngati kameie')).toEqual(readouts('Oel ngati kameie'));
    expect(readouts('Oel ngati kameie')).not.toEqual(readouts('Kaltxì'));
    expect(readouts('a').freq).toMatch(/^\d\.\d{3} GHz$/);
  });
});

describe('listening', () => {
  const button = () => $<HTMLButtonElement>('.listen button');
  const wordButtons = () => [...document.querySelectorAll<HTMLButtonElement>('.card-item > button')];
  async function showResult() {
    type('I see you.');
    submit();
    answer({ ok: true, result: fx.validatedPassed });
    await settle();
  }

  it('speaks the sentence and is a stop button until the sound ends', async () => {
    await showResult();
    button().click();
    expect(spoken).toEqual(['wɛl ˈŋa.ti ˈka.mɛ.i.ɛ |']);
    expect(button().textContent).toBe('Stop');
    expect(button().classList.contains('playing')).toBe(true);
    endSound();
    await settle();
    expect(button().textContent).toBe('Listen');
    expect(button().classList.contains('playing')).toBe(false);
  });

  it('stops on a second click, and when a new translation starts', async () => {
    await showResult();
    stop.mockClear();
    button().click();
    button().click();
    expect(stop).toHaveBeenCalledTimes(1);
    expect(spoken).toHaveLength(1);
    expect(button().textContent).toBe('Listen');
    button().click();
    submit();
    expect(stop).toHaveBeenCalledTimes(2);
  });

  it('ignores the end of a sound that was stopped before another started', async () => {
    await showResult();
    button().click();
    const endFirst = endSound;
    button().click();
    button().click();
    endFirst();
    await settle();
    expect(button().textContent).toBe('Stop');
    endSound();
    await settle();
    expect(button().textContent).toBe('Listen');
  });

  it('makes the sound once there is a result, and again on a click only if that failed', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    await showResult();
    expect(prepared).toEqual(['wɛl ˈŋa.ti ˈka.mɛ.i.ɛ |']);
    button().click();
    expect(prepared).toHaveLength(1);
    prepare = async () => Promise.reject(new Error('no voice'));
    await showResult();
    expect(prepared).toHaveLength(2);
    expect($('.listen-note').textContent).toBe('Approximate synthetic voice');
    button().click();
    expect(prepared).toHaveLength(3);
    log.mockRestore();
  });

  it('shows the sound in the strip, and how far it is while it plays', async () => {
    const sound = { rate: 22050, samples: new Float32Array(8) };
    prepare = async () => sound;
    strip.setSound.mockClear();
    await showResult();
    expect(strip.setSound).toHaveBeenCalledExactlyOnceWith(sound);
    button().click();
    const progress = () => 0.5;
    startSound(progress);
    expect(strip.setProgress).toHaveBeenLastCalledWith(progress);
    endSound();
    await settle();
    expect(strip.setProgress).toHaveBeenLastCalledWith(null);
    button().click();
    startSound(progress);
    button().click();
    expect(strip.setProgress).toHaveBeenLastCalledWith(null);
  });

  it('does not show a sound that arrives after a new translation started', async () => {
    let arrive = (_: Sound) => {};
    prepare = () => new Promise((resolve) => (arrive = resolve));
    strip.setSound.mockClear();
    await showResult();
    submit();
    arrive({ rate: 22050, samples: new Float32Array(8) });
    await settle();
    expect(strip.setSound).not.toHaveBeenCalled();
  });

  it('makes no sound for a result that has no listen button', async () => {
    type('x');
    submit();
    answer({ ok: true, result: fx.draftUnknown });
    await settle();
    expect(button()).toBeNull();
    expect(prepared).toEqual([]);
  });

  it('speaks one word from its card, leaving the card and the strip as they are', async () => {
    await showResult();
    strip.setProgress.mockClear();
    const [first, second] = wordButtons();
    const card = second!.nextElementSibling as HTMLDetailsElement;
    const open = card.open;
    button().click();
    first!.click();
    second!.click();
    expect(spoken).toEqual(['wɛl ˈŋa.ti ˈka.mɛ.i.ɛ |', 'wɛl', 'ˈŋa.ti']);
    expect(card.open).toBe(open);
    expect(second!.textContent).toBe('Stop: ngati');
    expect(document.querySelectorAll('.playing')).toHaveLength(1);
    startSound(() => 0.5);
    expect(strip.setProgress.mock.calls.flat().filter(Boolean)).toEqual([]);
    endSound();
    await settle();
    expect(second!.textContent).toBe('Listen: ngati');
  });

  it('speaks a phrase of the table outside the app', async () => {
    const phrase = $<HTMLButtonElement>('#phrases button');
    expect(phrase.textContent).toBe('Listen: Irayo.');
    phrase.click();
    expect(spoken).toEqual(['i.ˈɾa.jo |']);
    phrase.click();
    expect(phrase.textContent).toBe('Listen: Irayo.');
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it('marks the button of a word whose voice fails, until it is tried again', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const phrase = $<HTMLButtonElement>('#phrases button');
    phrase.click();
    endSound(new Error('no voice'));
    await settle();
    expect(phrase.classList.contains('failed')).toBe(true);
    expect(phrase.title).toContain("Couldn't play the voice");
    phrase.click();
    expect(phrase.classList.contains('failed')).toBe(false);
    expect(phrase.title).toBe('');
    log.mockRestore();
  });

  it('says so when the voice fails', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    await showResult();
    button().click();
    endSound(new Error('no voice'));
    await settle();
    expect($('.listen-note').textContent).toContain("Couldn't play the voice");
    expect($('.listen-note').classList.contains('failed')).toBe(true);
    expect(button().textContent).toBe('Listen');
    button().click();
    expect($('.listen-note').textContent).toBe('Approximate synthetic voice');
    log.mockRestore();
  });
});
