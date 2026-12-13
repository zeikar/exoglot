import './style.css';
import { INPUT_CAP } from '../../src/config.ts';
import { normalize } from '../../src/core/normalize.ts';
import { languageNames } from '../../src/lang/names.ts';
import { trackTranslate } from './analytics.ts';
import { createClient, type ApiOutcome, type TranslateRequest } from './api.ts';
import { LISTEN, LISTEN_NOTE, NAVI_LANG, render, type View } from './render.ts';
import { createSpeaker, type Speaker } from './speech.ts';
import { createWaveform, hashText } from './waveform.ts';

const NAVI = 'navi';
const LANGUAGES = [...languageNames.map((l) => ({ code: l.code, label: l.endonym })), { code: NAVI, label: "Na'vi" }];
const labelOf = (code: string) => LANGUAGES.find((l) => l.code === code)?.label ?? code;

export const NOTICE = "Text you enter is sent to OpenAI and shared to improve its models — don't enter anything private.";

const PLACEHOLDER: Record<string, string> = {
  en: 'I see you.',
  ko: '만나서 반가워요.',
  es: 'Te veo.',
  fr: 'Je te vois.',
  de: 'Ich sehe dich.',
  pt: 'Eu vejo você.',
  ja: 'お会いできてうれしいです。',
  zh: '很高兴见到你。',
  [NAVI]: 'Oel ngati kameie.',
};

// The language a text's own script gives away, or null. Latin letters are left alone: Na'vi and
// most of the languages share them. `human` is the pair's human language, which settles text that
// could be more than one: Han alone is Japanese, and Hanja beside Hangul Korean, if that is chosen.
export function scriptLanguage(text: string, human: string): string | null {
  const count = (script: RegExp) => text.match(script)?.length ?? 0;
  const hangul = count(/\p{Script=Hangul}/gu);
  const kana = count(/[\p{Script=Hiragana}\p{Script=Katakana}]/gu);
  const han = count(/\p{Script=Han}/gu);
  // A foreign name inside a sentence is not a wrong choice of language.
  if (hangul + kana + han <= count(/\p{Script=Latin}/gu)) return null;
  if (hangul >= kana + han || (human === 'ko' && hangul > 0)) return 'ko';
  // A の or two in Chinese is a flourish; Japanese sentences carry more kana.
  if (human === 'zh' && han > 3 * kana) return 'zh';
  return kana > 0 || human === 'ja' ? 'ja' : 'zh';
}

export interface AppDeps {
  translate(request: TranslateRequest): Promise<ApiOutcome>;
  speaker: Speaker;
  // Wide screens show the word cards open; narrow ones as rows that open on tap.
  wide?: MediaQueryList | null;
}

const SWAP_ICON =
  '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 7h11m0 0l-3-3m3 3l-3 3M16 13H5m0 0l3-3m-3 3l3 3"/></svg>';

const TEMPLATE = `
<form class="panel input-panel" id="form" novalidate>
  <div class="pair">
    <label class="sr-only" for="source">Translate from</label>
    <select id="source" name="source"></select>
    <button type="button" class="swap" id="swap" aria-label="Swap languages">${SWAP_ICON}</button>
    <label class="sr-only" for="target">Translate to</label>
    <select id="target" name="target"></select>
  </div>
  <div class="text-field">
    <label class="sr-only" for="text">Text to translate</label>
    <textarea id="text" name="text" rows="5" spellcheck="false" aria-describedby="notice input-error count"></textarea>
    <span class="count" id="count"></span>
  </div>
  <p class="notice" id="notice"></p>
  <p class="script-hint" id="script-hint" hidden><span id="script-hint-text"></span> <button type="button" id="script-switch"></button></p>
  <p class="input-error" id="input-error" role="alert" hidden></p>
  <button type="submit" class="submit" id="submit">Translate</button>
</form>
<section class="panel result-panel" aria-label="Translation">
  <div class="signal" aria-hidden="true"><canvas></canvas></div>
  <div class="result" id="result"></div>
</section>
<section class="words" id="words" aria-label="Word by word"></section>
<p class="sr-only" id="live" role="status"></p>
`;

// Decorative readouts for the header, derived from the text the way the waveform is. Not data.
export function readouts(text: string) {
  const a = hashText(text);
  const b = hashText(`${text}\u0000`);
  const pad = (n: number) => String(n).padStart(2, '0');
  const dec = (b % 180) - 89;
  return {
    freq: `${(1 + (a % 9000) / 1000).toFixed(3)} GHz`,
    coord: `RA ${pad(a % 24)}h ${pad((a >>> 5) % 60)}m ${pad((a >>> 11) % 60)}s  Dec ${dec < 0 ? '−' : '+'}${pad(Math.abs(dec))}° ${pad((b >>> 7) % 60)}′`,
  };
}

export function mountApp(root: HTMLElement, deps: AppDeps) {
  root.innerHTML = TEMPLATE;
  const $ = <T extends HTMLElement>(id: string) => root.querySelector<T>(`#${id}`)!;
  const form = $<HTMLFormElement>('form');
  const source = $<HTMLSelectElement>('source');
  const target = $<HTMLSelectElement>('target');
  const swap = $<HTMLButtonElement>('swap');
  const textarea = $<HTMLTextAreaElement>('text');
  const count = $('count');
  const inputError = $('input-error');
  const scriptHint = $('script-hint');
  const scriptSwitch = $<HTMLButtonElement>('script-switch');
  const submit = $<HTMLButtonElement>('submit');
  const live = $('live');
  const targets = { result: $('result'), words: $('words') };
  const waveform = createWaveform(root.querySelector('canvas')!);
  $('notice').textContent = NOTICE;

  for (const select of [source, target]) {
    for (const { code, label } of LANGUAGES) {
      const option = document.createElement('option');
      option.value = code;
      option.textContent = label;
      select.append(option);
    }
  }

  let pair = { source: 'en', target: NAVI };
  let lastHuman = 'en';
  let loading = false;
  const expanded = () => deps.wide?.matches ?? true;

  function setPair(next: { source: string; target: string }) {
    pair = next;
    source.value = pair.source;
    target.value = pair.target;
    lastHuman = pair.source === NAVI ? pair.target : pair.source;
    textarea.lang = pair.source === NAVI ? NAVI_LANG : pair.source;
    // An example left in the box is in the old language; the new one's takes its place.
    const example = PLACEHOLDER[pair.source] ?? '';
    if (textarea.value === textarea.placeholder && textarea.placeholder !== example) textarea.value = '';
    textarea.placeholder = example;
    updateCount();
    updateScriptHint();
  }

  // Offers the language the text is written in when another one is chosen.
  let suggested: string | null = null;
  function updateScriptHint() {
    const found = scriptLanguage(normalize(textarea.value), lastHuman);
    const next = found === pair.source ? null : found;
    if (next === suggested) return;
    suggested = next;
    scriptHint.hidden = next === null;
    const name = languageNames.find((l) => l.code === next)?.name ?? '';
    $('script-hint-text').textContent = next ? `This looks like ${name}.` : '';
    scriptSwitch.textContent = next ? `Translate from ${name}` : '';
    if (next) announce(`This looks like ${name}.`);
  }
  scriptSwitch.addEventListener('click', () => {
    if (loading || suggested === null) return;
    setPair({ source: suggested, target: NAVI });
    // The button is hidden now, so focus moves to the one that does the same.
    submit.focus();
    form.requestSubmit();
  });
  // One side is always Na'vi: a human language on one side puts Na'vi on the other.
  source.addEventListener('change', () => {
    const s = source.value;
    setPair({ source: s, target: s === NAVI ? (pair.target === NAVI ? lastHuman : pair.target) : NAVI });
  });
  target.addEventListener('change', () => {
    const t = target.value;
    setPair({ source: t === NAVI ? (pair.source === NAVI ? lastHuman : pair.source) : NAVI, target: t });
  });
  swap.addEventListener('click', () => setPair({ source: pair.target, target: pair.source }));

  function updateCount() {
    const n = normalize(textarea.value).length;
    count.textContent = `${n} / ${INPUT_CAP}`;
    count.classList.toggle('over', n > INPUT_CAP);
    if (!inputError.hidden && n <= INPUT_CAP) inputError.hidden = true;
  }
  textarea.addEventListener('input', () => {
    updateCount();
    updateScriptHint();
  });
  textarea.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      form.requestSubmit();
    }
  });

  function announce(text: string) {
    // Cleared first so the same words are announced again for a new result.
    live.textContent = '';
    if (text) setTimeout(() => (live.textContent = text), 50);
  }

  function show(view: View) {
    announce(render(view, targets, { expanded: expanded() }));
  }

  function setSignal(text: string) {
    waveform.setSeed(text);
    const values = readouts(text);
    for (const el of document.querySelectorAll<HTMLElement>('[data-readout]')) {
      const key = el.dataset.readout as keyof typeof values;
      if (key in values) el.textContent = values[key];
    }
  }

  function setLoading(next: boolean) {
    loading = next;
    // aria-disabled, not disabled, so focus stays on the button; the `loading` guard blocks resubmits.
    submit.setAttribute('aria-disabled', String(next));
    scriptSwitch.setAttribute('aria-disabled', String(next));
    submit.textContent = next ? 'Translating…' : 'Translate';
    form.setAttribute('aria-busy', String(next));
    waveform.setBusy(next);
  }

  // The listen button comes and goes with the result, so the click is caught above it.
  let playing: HTMLButtonElement | null = null;
  // Counts clicks: a sound that was stopped may end after the same button started another.
  let listens = 0;
  function setPlaying(button: HTMLButtonElement | null) {
    listens++;
    waveform.setProgress(null);
    if (playing) {
      playing.classList.remove('playing');
      playing.querySelector('.listen-label')!.textContent = LISTEN;
    }
    playing = button;
    if (playing) {
      playing.classList.add('playing');
      playing.querySelector('.listen-label')!.textContent = 'Stop';
    }
  }
  function stopSpeaking() {
    deps.speaker.stop();
    setPlaying(null);
  }
  // The strip shows the sound the listen button plays. The sound is made as soon as there is a
  // result, so the button plays at once; until then, or if it can't be made, the strip is decoration.
  let shown: string | null = null;
  function showSound(ipa: string | null) {
    if (ipa === shown) return;
    shown = ipa;
    if (ipa === null) return;
    deps.speaker.prepare(ipa).then(
      (sound) => {
        if (shown === ipa) waveform.setSound(sound);
      },
      (error) => {
        console.error(error);
        // Nothing to tell the reader yet; pressing Listen tries again and reports it.
        if (shown === ipa) shown = null;
      },
    );
  }
  root.addEventListener('click', async (event) => {
    const button = (event.target as Element).closest<HTMLButtonElement>('button[data-ipa]');
    if (!button) return;
    if (playing === button) return stopSpeaking();
    setPlaying(button);
    const listen = listens;
    const note = button.parentElement!.querySelector('.listen-note')!;
    note.textContent = LISTEN_NOTE;
    note.classList.remove('failed');
    showSound(button.dataset.ipa!);
    try {
      await deps.speaker.speak(button.dataset.ipa!, waveform.setProgress);
    } catch (error) {
      console.error(error);
      // Stopped or replaced while it loaded: nobody is waiting for the sound.
      if (listens === listen) {
        note.classList.add('failed');
        announce((note.textContent = "Couldn't play the voice. Try again."));
      }
    }
    if (listens === listen) setPlaying(null);
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (loading) return;
    // With nothing typed, the example in the box is what gets translated.
    if (normalize(textarea.value) === '') {
      textarea.value = textarea.placeholder;
      updateCount();
    }
    const text = normalize(textarea.value);
    const problem = text.length > INPUT_CAP ? `Shorten the text to ${INPUT_CAP} characters or fewer.` : null;
    inputError.hidden = problem === null;
    inputError.textContent = problem ?? '';
    if (problem) return;

    stopSpeaking();
    showSound(null);
    const request = { text, ...pair };
    const human = pair.source === NAVI ? pair.target : pair.source;
    setLoading(true);
    setSignal(text);
    show({ kind: 'loading' });
    const outcome = await deps.translate(request);
    if (!outcome.ok && 'aborted' in outcome) return;
    trackTranslate(request.source === NAVI ? 'from_navi' : 'to_navi', human, outcome);
    setLoading(false);
    show(outcome.ok ? { kind: 'result', result: outcome.result, human, humanName: labelOf(human) } : { kind: 'failure', failure: outcome.failure });
    showSound(root.querySelector<HTMLElement>('button[data-ipa]')?.dataset.ipa ?? null);
  });

  deps.wide?.addEventListener('change', () => {
    for (const card of targets.words.querySelectorAll<HTMLDetailsElement>('details.card')) card.open = expanded();
  });

  setPair(pair);
  setSignal('');
  show({ kind: 'empty' });
}

const root = document.getElementById('app');
if (root) {
  mountApp(root, {
    translate: createClient({ url: import.meta.env.VITE_API_URL }),
    speaker: createSpeaker(`${import.meta.env.BASE_URL}speech/worker.js`),
    wide: window.matchMedia('(min-width: 760px)'),
  });
}
