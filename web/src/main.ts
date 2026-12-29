import './style.css';
import { INPUT_CAP } from '../../src/config.ts';
import { normalize } from '../../src/core/normalize.ts';
import { languageNames } from '../../src/lang/names.ts';
import type { Direction } from '../../src/core/types.ts';
import { trackFeedback, trackListen, trackTranslate } from './analytics.ts';
import { createClient, type ApiOutcome, type TranslateRequest } from './api.ts';
import { feedback, LISTEN, LISTEN_NOTE, listenButton, NAVI_LANG, outputOf, render, type View } from './render.ts';
import { createSpeaker, type Speaker } from './speech.ts';
import { createWaveform, hashText } from './waveform.ts';

const NAVI = 'navi';
const labelOf = (code: string) => languageNames.find((l) => l.code === code)?.endonym ?? code;
// What the human side is called when it is the input: any language goes, and none is chosen.
export const ANY_LANGUAGE = 'Your language';

export const NOTICE = "Please don't enter anything private. OpenAI may keep your text and train on it, and we may read it.";

// A new-issue page with both texts filled in, for a reader who knows a better translation.
export function suggestUrl(input: string, output: string): string {
  const body = `**Text**\n\`\`\`text\n${input}\n\`\`\`\n\n**Exoglot's answer**\n\`\`\`text\n${output}\n\`\`\`\n\n**A better translation, and why**\n\n`;
  return `https://github.com/zeikar/exoglot/issues/new?${new URLSearchParams({ title: 'Better translation', body })}`;
}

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

// Text that is mostly in a script Na'vi is never written in. Latin letters are left alone: Na'vi and
// most languages share them, and a foreign name inside a Na'vi sentence is no reason to object.
export function notNaviScript(text: string): boolean {
  const count = (script: RegExp) => text.match(script)?.length ?? 0;
  const other = count(/[\p{Script=Hangul}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}\p{Script=Cyrillic}\p{Script=Greek}\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Thai}\p{Script=Devanagari}]/gu);
  return other > count(/\p{Script=Latin}/gu);
}

// The first of the reader's languages the page translates into, or English.
export function preferredLanguage(preferred: readonly string[]): string {
  for (const tag of preferred) {
    const found = languageNames.find((l) => l.code === tag.toLowerCase().split('-')[0]);
    if (found) return found.code;
  }
  return 'en';
}

export interface AppDeps {
  translate(request: TranslateRequest): Promise<ApiOutcome>;
  speaker: Speaker;
  // Na'vi outside the app that can be spoken: each `[data-ipa]` in it gets a button.
  phrases?: HTMLElement | null;
  // Wide screens show the word cards open; narrow ones as rows that open on tap.
  wide?: MediaQueryList | null;
  // The reader's languages, best first (navigator.languages): the first one offered for output.
  preferred?: readonly string[];
}

const SWAP_ICON =
  '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 7h11m0 0l-3-3m3 3l-3 3M16 13H5m0 0l3-3m-3 3l3 3"/></svg>';

const TEMPLATE = `
<form class="panel input-panel" id="form" novalidate>
  <div class="pair">
    <div class="side" id="from"></div>
    <button type="button" class="swap" id="swap" aria-label="Swap direction">${SWAP_ICON}</button>
    <div class="side" id="to"></div>
  </div>
  <div class="text-field">
    <label class="sr-only" for="text">Text to translate</label>
    <textarea id="text" name="text" rows="5" spellcheck="false" aria-describedby="notice input-error count"></textarea>
    <span class="count" id="count"></span>
  </div>
  <p class="notice" id="notice"></p>
  <p class="script-hint" id="script-hint" hidden>This doesn't look like Na'vi. <button type="button" id="script-switch">Translate into Na'vi</button></p>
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
  const from = $('from');
  const to = $('to');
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

  // The one choice there is: the language a Na'vi text is translated into.
  const target = document.createElement('select');
  target.id = 'target';
  target.name = 'target';
  for (const { code, endonym } of languageNames) {
    const option = document.createElement('option');
    option.value = code;
    option.textContent = endonym;
    target.append(option);
  }
  const targetLabel = Object.assign(document.createElement('label'), { className: 'sr-only', htmlFor: 'target', textContent: 'Translate into' });
  const fixed = (prefix: string, name: string) => {
    const box = document.createElement('span');
    box.className = 'side-fixed';
    box.append(Object.assign(document.createElement('span'), { className: 'sr-only', textContent: prefix }), name);
    return box;
  };

  // Into Na'vi the input may be in any language and none is chosen; out of Na'vi, `human` is the
  // output. It also picks the example shown in the box either way.
  let direction: Direction = 'to_navi';
  let human = preferredLanguage(deps.preferred ?? []);
  let loading = false;
  const expanded = () => deps.wide?.matches ?? true;

  function setDirection(next: Direction) {
    direction = next;
    target.value = human;
    if (direction === 'to_navi') {
      from.replaceChildren(fixed('From ', ANY_LANGUAGE));
      to.replaceChildren(fixed('Into ', "Na'vi"));
    } else {
      from.replaceChildren(fixed('From ', "Na'vi"));
      to.replaceChildren(targetLabel, target);
    }
    textarea.lang = direction === 'from_navi' ? NAVI_LANG : '';
    // An example left in the box is in the old language; the new one's takes its place.
    const example = PLACEHOLDER[direction === 'from_navi' ? NAVI : human] ?? '';
    if (textarea.value === textarea.placeholder && textarea.placeholder !== example) textarea.value = '';
    textarea.placeholder = example;
    updateCount();
    updateScriptHint();
  }

  // Offers to translate into Na'vi when the text going out of it is plainly not Na'vi.
  let hinted = false;
  function updateScriptHint() {
    const next = direction === 'from_navi' && notNaviScript(normalize(textarea.value));
    if (next === hinted) return;
    hinted = next;
    scriptHint.hidden = !next;
    if (next) announce("This doesn't look like Na'vi.");
  }
  scriptSwitch.addEventListener('click', () => {
    if (loading || !hinted) return;
    setDirection('to_navi');
    // The button is hidden now, so focus moves to the one that does the same.
    submit.focus();
    form.requestSubmit();
  });
  target.addEventListener('change', () => {
    human = target.value;
  });
  swap.addEventListener('click', () => setDirection(direction === 'to_navi' ? 'from_navi' : 'to_navi'));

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

  // The listen buttons come and go with the result, so the click is caught above them.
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
  async function onListen(event: Event) {
    const button = (event.target as Element).closest<HTMLButtonElement>('button[data-ipa]');
    if (!button) return;
    if (playing === button) return stopSpeaking();
    setPlaying(button);
    const listen = listens;
    // Only the sentence has a note, and only its sound is the one on the strip.
    const note = button.parentElement!.querySelector('.listen-note');
    trackListen(note ? 'sentence' : root.contains(button) ? 'word' : 'phrase');
    button.classList.remove('failed');
    button.removeAttribute('title');
    if (note) {
      note.textContent = LISTEN_NOTE;
      note.classList.remove('failed');
      showSound(button.dataset.ipa!);
    }
    try {
      await deps.speaker.speak(button.dataset.ipa!, note ? waveform.setProgress : undefined);
    } catch (error) {
      console.error(error);
      // Stopped or replaced while it loaded: nobody is waiting for the sound.
      if (listens === listen) {
        const failed = "Couldn't play the voice. Try again.";
        if (note) {
          note.classList.add('failed');
          note.textContent = failed;
        } else {
          button.classList.add('failed');
          button.title = failed;
        }
        announce(failed);
      }
    }
    if (listens === listen) setPlaying(null);
  }
  root.addEventListener('click', onListen);
  deps.phrases?.addEventListener('click', onListen);
  for (const phrase of deps.phrases?.querySelectorAll<HTMLElement>('[data-ipa]') ?? []) {
    phrase.prepend(listenButton(phrase.dataset.ipa!, phrase.textContent));
  }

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
    const request = { text, target: direction === 'to_navi' ? NAVI : human };
    const output = direction === 'from_navi' ? human : null;
    setLoading(true);
    setSignal(text);
    show({ kind: 'loading' });
    const outcome = await deps.translate(request);
    if (!outcome.ok && 'aborted' in outcome) return;
    const translated: Direction = request.target === NAVI ? 'to_navi' : 'from_navi';
    trackTranslate(translated, output, outcome);
    setLoading(false);
    show(outcome.ok ? { kind: 'result', result: outcome.result, human: output, humanName: output ? labelOf(output) : null } : { kind: 'failure', failure: outcome.failure });
    const rated = outcome.ok ? outputOf(outcome.result) : null;
    if (rated !== null) targets.result.append(feedback(() => window.open(suggestUrl(text, rated), '_blank', 'noopener,noreferrer'), (rating) => trackFeedback(rating, translated, output, outcome)));
    showSound(root.querySelector<HTMLElement>('.listen button')?.dataset.ipa ?? null);
  });

  deps.wide?.addEventListener('change', () => {
    for (const card of targets.words.querySelectorAll<HTMLDetailsElement>('details.card')) card.open = expanded();
  });

  setDirection(direction);
  setSignal('');
  show({ kind: 'empty' });
}

const root = document.getElementById('app');
if (root) {
  mountApp(root, {
    translate: createClient({ url: import.meta.env.VITE_API_URL }),
    speaker: createSpeaker(`${import.meta.env.BASE_URL}speech/worker.js`),
    wide: window.matchMedia('(min-width: 760px)'),
    phrases: document.querySelector<HTMLElement>('.phrases'),
    preferred: navigator.languages,
  });
}
