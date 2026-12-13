// The signal strip above the result. Until there is a sound to show it is decoration: its shape
// comes from the input text alone (same text, same shape) and measures nothing. Once the voice has
// made the Na'vi sentence it is that sound's loudness over time.

import type { Sound } from './speech.ts';

export interface Waveform {
  // Shows the shape seeded by this text.
  setSeed(text: string): void;
  // Shows this sound.
  setSound(sound: Sound): void;
  // While the sound plays, how much of it has (0 to 1): the rest is dimmed. Null when it doesn't.
  setProgress(progress: (() => number) | null): void;
  // While a request is in flight the shape drifts; it settles on the seeded shape again after.
  setBusy(busy: boolean): void;
}

const BARS = 160;
const MORPH_MS = 350;

// FNV-1a, then mulberry32: small, stable across browsers, and good enough for a picture.
export function hashText(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function seededRandom(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// A few bursts of different width along a quiet carrier, like a received pulse train.
function levelsFromSeed(text: string, count = BARS): number[] {
  const random = seededRandom(hashText(text));
  const bursts = Array.from({ length: 2 + Math.floor(random() * 3) }, () => ({
    at: 0.12 + random() * 0.76,
    width: 0.03 + random() * 0.09,
    height: 0.45 + random() * 0.55,
  }));
  return Array.from({ length: count }, (_, i) => {
    const x = i / (count - 1);
    const envelope = bursts.reduce((sum, b) => sum + b.height * Math.exp(-(((x - b.at) / b.width) ** 2)), 0);
    return Math.min(1, 0.05 + envelope * (0.35 + 0.65 * random()));
  });
}

// The sound's loudness (RMS) at equal steps of its time, the loudest at full height. In a short
// sound a bar is a moment within a syllable. In a long one a bar is about a syllable, and
// neighbours would jump between its vowel and its consonants, so each reaches into the bars beside
// it (up to three bars wide) and what shows is how the loudness rises and falls along the text.
export function levelsFromSound({ samples, rate }: Sound, count = BARS): number[] {
  const step = samples.length / count;
  const width = step * Math.min(3, Math.max(1, step / rate / 0.035));
  const levels = Array.from({ length: count }, (_, i) => {
    const middle = (i + 0.5) * step;
    const slice = samples.subarray(Math.max(0, Math.round(middle - width / 2)), Math.round(middle + width / 2));
    return slice.length > 0 ? Math.sqrt(slice.reduce((sum, s) => sum + s * s, 0) / slice.length) : 0;
  });
  const loudest = Math.max(...levels);
  return loudest > 0 ? levels.map((v) => v / loudest) : levels;
}

export function createWaveform(canvas: HTMLCanvasElement): Waveform {
  const context = canvas.getContext('2d');
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  let levels = levelsFromSeed('');
  let busy = false;
  let progress: (() => number) | null = null;
  // The shape a new one grows out of.
  let morph: { from: number[]; start: number } | null = null;
  let frame = 0;

  const colour = () => getComputedStyle(canvas).color || '#5bf0c4';

  function draw(values: number[], dim = false, played = 1) {
    if (!context) return;
    const ratio = window.devicePixelRatio || 1;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (width === 0 || height === 0) return;
    if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
    }
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, width, height);
    const mid = height / 2;
    const step = width / values.length;
    context.fillStyle = colour();
    context.globalAlpha = dim ? 0.18 : 0.3;
    context.fillRect(0, mid - 0.5, width, 1);
    values.forEach((v, i) => {
      context.globalAlpha = dim || i / values.length >= played ? 0.45 : 1;
      const h = Math.max(1, v * (height - 4));
      context.fillRect(i * step + step * 0.2, mid - h / 2, Math.max(1, step * 0.6), h);
    });
    context.globalAlpha = 1;
  }

  // The shape at this moment: drifting, on its way to a new one, or at rest.
  function shape(time: number): number[] {
    if (busy) {
      const t = time / 1000;
      return levels.map((v, i) => v * (0.35 + 0.65 * Math.abs(Math.sin(t * 2.1 + i * 0.37) * Math.cos(t * 0.7 + i * 0.11))));
    }
    if (!morph) return levels;
    const x = Math.min(1, Math.max(0, (time - morph.start) / MORPH_MS));
    const eased = 1 - (1 - x) ** 3;
    const { from } = morph;
    if (x === 1) morph = null;
    return levels.map((v, i) => from[i]! + (v - from[i]!) * eased);
  }

  function animate(time: number) {
    draw(shape(time), false, progress?.());
    if (busy || morph || progress) frame = requestAnimationFrame(animate);
  }

  function render() {
    cancelAnimationFrame(frame);
    if (!context) return;
    // With reduced motion the shape holds still, but the played part still advances.
    if (reducedMotion?.matches) morph = null;
    if (reducedMotion?.matches && busy) draw(levels, true);
    else if (busy || morph || progress) frame = requestAnimationFrame(animate);
    else draw(levels);
  }

  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(render).observe(canvas);
  reducedMotion?.addEventListener?.('change', render);
  render();

  return {
    setSeed(text) {
      levels = levelsFromSeed(text);
      morph = null;
      progress = null;
      render();
    },
    setSound(sound) {
      morph = { from: shape(performance.now()), start: performance.now() };
      levels = levelsFromSound(sound);
      render();
    },
    setProgress(next) {
      progress = next;
      render();
    },
    setBusy(next) {
      // The drifting shape settles into the one at rest.
      if (busy && !next) morph = { from: shape(performance.now()), start: performance.now() };
      busy = next;
      render();
    },
  };
}
