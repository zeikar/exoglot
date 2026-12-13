import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiOutcome, TranslateRequest } from './api.ts';
import * as fx from './fixtures.ts';
import type { Sound } from './speech.ts';
import { NOTICE, mountApp, readouts, scriptLanguage } from './main.ts';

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

function mount() {
  document.body.innerHTML = '<main id="root"></main>';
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
const source = () => $<HTMLSelectElement>('#source');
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

beforeEach(mount);

describe('before anything is submitted', () => {
  it('shows the sharing notice right beside the input', () => {
    const notice = $('#notice');
    expect(notice.textContent).toBe(NOTICE);
    expect(NOTICE).toBe("Text you enter is sent to OpenAI and shared to improve its models — don't enter anything private.");
    expect(notice.hidden).toBe(false);
    // The element right after the text field, and read out with it.
    expect(textarea().closest('.text-field')!.nextElementSibling).toBe(notice);
    expect(textarea().getAttribute('aria-describedby')).toContain('notice');
  });

  it('labels every control', () => {
    for (const control of document.querySelectorAll('select, textarea')) {
      expect(document.querySelector(`label[for="${control.id}"]`)?.textContent).toBeTruthy();
    }
    expect($('#swap').getAttribute('aria-label')).toBe('Swap languages');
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

  it('lists the registered languages and Na\'vi on both sides', () => {
    expect([...source().options].map((o) => [o.value, o.text])).toEqual([
      ['en', 'English'],
      ['ko', '한국어'],
      ['es', 'Español'],
      ['fr', 'Français'],
      ['de', 'Deutsch'],
      ['pt', 'Português'],
      ['ja', '日本語'],
      ['zh', '中文'],
      ['navi', "Na'vi"],
    ]);
    expect([source().value, target().value]).toEqual(['en', 'navi']);
  });
});

describe('the language pair', () => {
  it('puts Na\'vi on the other side when a human language is chosen', () => {
    choose(source(), 'navi');
    expect([source().value, target().value]).toEqual(['navi', 'en']);
    choose(target(), 'ko');
    expect([source().value, target().value]).toEqual(['navi', 'ko']);
    choose(target(), 'navi');
    expect([source().value, target().value]).toEqual(['ko', 'navi']);
    choose(source(), 'en');
    expect([source().value, target().value]).toEqual(['en', 'navi']);
  });

  it('swaps direction and keeps the text', () => {
    type('I see you');
    $('#swap').click();
    expect([source().value, target().value]).toEqual(['navi', 'en']);
    expect(textarea().value).toBe('I see you');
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

  it('sends the pair and the normalized text', () => {
    choose(source(), 'navi');
    type('  Oel  ngati kame’ie ');
    submit();
    expect(calls[0]).toEqual({ text: "Oel ngati kame'ie", source: 'navi', target: 'en' });
  });

  it('keeps the text and the pair after a failed request and after a new result', async () => {
    choose(source(), 'ko');
    type('나는 형을 정말 사랑해.');
    submit();
    answer({ ok: false, failure: { kind: 'api', status: 502, code: 'upstream_error', message: 'the translation failed' } });
    await settle();
    expect($('[data-failure="upstream_error"]')).not.toBeNull();
    expect(textarea().value).toBe('나는 형을 정말 사랑해.');
    expect([source().value, target().value]).toEqual(['ko', 'navi']);

    submit();
    answer({ ok: true, result: fx.koreanValidatedGap });
    await settle();
    expect(textarea().value).toBe('나는 형을 정말 사랑해.');
    expect([source().value, target().value]).toEqual(['ko', 'navi']);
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
    choose(source(), 'ko');
    type('   ');
    submit();
    expect(calls).toEqual([{ text: '만나서 반가워요.', source: 'ko', target: 'navi' }]);
    expect(textarea().value).toBe('만나서 반가워요.');
    expect($('#count').textContent).toBe('9 / 200');
    expect($('#input-error').hidden).toBe(true);
  });

  it("drops the example for the new language's when the language changes, but keeps typed text", async () => {
    submit();
    answer({ ok: true, result: fx.validatedPassed });
    await settle();
    $('#swap').click();
    expect(textarea().value).toBe('');
    expect($('#count').textContent).toBe('0 / 200');
    submit();
    expect(calls[1]).toEqual({ text: 'Oel ngati kameie.', source: 'navi', target: 'en' });
    choose(target(), 'ko');
    expect(textarea().value).toBe('Oel ngati kameie.');
    type('Kaltxì');
    $('#swap').click();
    expect(textarea().value).toBe('Kaltxì');
  });
});

describe('text in another script than the chosen language', () => {
  it('reads the language off the script, and leaves Latin text and the odd foreign name alone', () => {
    expect(scriptLanguage('배고파', 'navi')).toBe('ko');
    expect(scriptLanguage('お腹が空いた', 'en')).toBe('ja');
    expect(scriptLanguage('我饿了', 'en')).toBe('zh');
    expect(scriptLanguage('東京', 'ja')).toBe('ja');
    expect(scriptLanguage('大韓民國 만세', 'ko')).toBe('ko');
    expect(scriptLanguage('我爱の你们', 'zh')).toBe('zh');
    expect(scriptLanguage('お腹が空いた', 'zh')).toBe('ja');
    expect(scriptLanguage('東京大学に行く', 'zh')).toBe('ja');
    expect(scriptLanguage('Oel ngati kameie', 'en')).toBeNull();
    expect(scriptLanguage('Oel ngati kameie, ma 민수', 'navi')).toBeNull();
    expect(scriptLanguage('', 'navi')).toBeNull();
  });

  it('offers to translate from that language, and does it in one press', () => {
    choose(source(), 'navi');
    type('배고파');
    expect($('#script-hint').hidden).toBe(false);
    expect($('#script-hint').textContent).toBe('This looks like Korean. Translate from Korean');
    $('#script-switch').click();
    expect(calls).toEqual([{ text: '배고파', source: 'ko', target: 'navi' }]);
    expect([source().value, target().value]).toEqual(['ko', 'navi']);
    expect($('#script-hint').hidden).toBe(true);
    expect(document.activeElement).toBe($('#submit'));
  });

  it("goes by the pair's human side, so kanji typed as Na'vi reads as Japanese there", () => {
    choose(source(), 'ja');
    choose(source(), 'navi');
    expect([source().value, target().value]).toEqual(['navi', 'ja']);
    type('東京大学');
    expect($('#script-switch').textContent).toBe('Translate from Japanese');
  });

  it('announces the suggestion in the live region', async () => {
    vi.useFakeTimers();
    try {
      type('배고파');
      await vi.advanceTimersByTimeAsync(200);
      expect($('#live').textContent).toBe('This looks like Korean.');
    } finally {
      vi.useRealTimers();
    }
  });

  it('waits for the request under way, and says so', () => {
    type('배고파');
    submit();
    expect($('#script-switch').getAttribute('aria-disabled')).toBe('true');
    $('#script-switch').click();
    expect(calls).toHaveLength(1);
    expect(source().value).toBe('en');
  });

  it('goes away when the text or the language changes to match', () => {
    type('배고파');
    expect($('#script-hint').hidden).toBe(false);
    choose(source(), 'ko');
    expect($('#script-hint').hidden).toBe(true);
    choose(source(), 'en');
    type('hungry');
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
  const button = () => $<HTMLButtonElement>('button[data-ipa]');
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
