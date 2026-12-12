// The signal strip above the result. Pure decoration: its shape comes from the input text alone
// (same text, same shape) and measures nothing.

export interface Waveform {
  // Shows the shape seeded by this text.
  setSeed(text: string): void;
  // While a request is in flight the shape drifts; it settles on the seeded shape again after.
  setBusy(busy: boolean): void;
}

const BARS = 160;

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

export function createWaveform(canvas: HTMLCanvasElement): Waveform {
  const context = canvas.getContext('2d');
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  let levels = levelsFromSeed('');
  let busy = false;
  let frame = 0;

  const colour = () => getComputedStyle(canvas).color || '#5bf0c4';

  function draw(values: number[], dim = false) {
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
    context.globalAlpha = dim ? 0.45 : 1;
    values.forEach((v, i) => {
      const h = Math.max(1, v * (height - 4));
      context.fillRect(i * step + step * 0.2, mid - h / 2, Math.max(1, step * 0.6), h);
    });
    context.globalAlpha = 1;
  }

  function animate(time: number) {
    const t = time / 1000;
    draw(levels.map((v, i) => v * (0.35 + 0.65 * Math.abs(Math.sin(t * 2.1 + i * 0.37) * Math.cos(t * 0.7 + i * 0.11)))));
    frame = requestAnimationFrame(animate);
  }

  function render() {
    cancelAnimationFrame(frame);
    if (!context) return;
    if (busy && !reducedMotion?.matches) frame = requestAnimationFrame(animate);
    else draw(levels, busy);
  }

  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => { if (!busy) render(); }).observe(canvas);
  reducedMotion?.addEventListener?.('change', render);
  render();

  return {
    setSeed(text) {
      levels = levelsFromSeed(text);
      render();
    },
    setBusy(next) {
      busy = next;
      render();
    },
  };
}
