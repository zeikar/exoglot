import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createWaveform, levelsFromSound } from './waveform.ts';

describe('levelsFromSound', () => {
  it('follows the loudness, the loudest slice at full height', () => {
    const samples = new Float32Array([0, 0, 0.1, -0.1, 0.4, -0.4, 0.2, -0.2]);
    expect(levelsFromSound({ rate: 22050, samples }, 4).map((v) => Number(v.toFixed(3)))).toEqual([0, 0.25, 1, 0.5]);
  });

  it('is flat for silence and for fewer samples than slices', () => {
    expect(levelsFromSound({ rate: 22050, samples: new Float32Array(8) }, 4)).toEqual([0, 0, 0, 0]);
    expect(levelsFromSound({ rate: 22050, samples: new Float32Array() }, 2)).toEqual([0, 0]);
  });
});

describe('a long sound', () => {
  it('shows its phrases, not every syllable: neighbours are even, and a pause stays low', () => {
    // 16 s at 1 kHz: syllables of 100 ms, loud and quiet in turn, with half a second of silence in the middle.
    const samples = Float32Array.from({ length: 16_000 }, (_, i) => (i >= 7750 && i < 8250 ? 0 : Math.floor(i / 100) % 2 ? 1 : 0.1));
    const levels = levelsFromSound({ rate: 1000, samples });
    const jumps = levels.slice(1, 70).map((v, i) => Math.abs(v - levels[i]!));
    expect(Math.max(...jumps)).toBeLessThan(0.35);
    expect(Math.min(...levels.slice(1, 70))).toBeGreaterThan(0.6);
    expect(levels[80]).toBe(0);
  });
});

describe('the strip', () => {
  // The bars of the last drawing, with their height and opacity.
  let bars: { height: number; alpha: number }[];
  let next: FrameRequestCallback | null;
  const frame = (time: number) => {
    const run = next;
    next = null;
    run?.(time);
  };

  function strip() {
    const canvas = document.createElement('canvas');
    Object.defineProperties(canvas, { clientWidth: { value: 320 }, clientHeight: { value: 54 } });
    const context = {
      globalAlpha: 1,
      fillStyle: '',
      setTransform: () => {},
      clearRect: () => (bars = []),
      fillRect: (_x: number, _y: number, width: number, height: number) => {
        // The carrier line runs the whole width.
        if (width < 320) bars.push({ height, alpha: context.globalAlpha });
      },
    };
    canvas.getContext = (() => context) as unknown as typeof canvas.getContext;
    return createWaveform(canvas);
  }
  // Quiet in the first half, loud in the second.
  const samples = Float32Array.from({ length: 1600 }, (_, i) => (i < 800 ? 0.1 : 1));

  beforeEach(() => {
    bars = [];
    next = null;
    vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => ((next = run), 1));
    vi.stubGlobal('cancelAnimationFrame', () => (next = null));
  });
  afterEach(() => vi.unstubAllGlobals());

  it('grows into the sound and comes to rest', () => {
    const waveform = strip();
    waveform.setSound({ rate: 22050, samples });
    frame(performance.now() + 1000);
    expect(bars).toHaveLength(160);
    expect(bars[0]!.height).toBeCloseTo(5);
    expect(bars[159]!.height).toBeCloseTo(50);
    expect(next).toBeNull();
  });

  it('dims what has not played yet, and nothing once it stops', () => {
    const waveform = strip();
    waveform.setSound({ rate: 22050, samples });
    waveform.setProgress(() => 0.5);
    frame(performance.now() + 1000);
    expect(bars.filter((b) => b.alpha === 1)).toHaveLength(80);
    expect(bars[79]!.alpha).toBe(1);
    expect(bars[80]!.alpha).toBeLessThan(1);
    expect(next).not.toBeNull();
    waveform.setProgress(null);
    expect(bars.every((b) => b.alpha === 1)).toBe(true);
    expect(next).toBeNull();
  });

  it('settles from the drifting shape without a jump', () => {
    const waveform = strip();
    waveform.setSeed('a');
    waveform.setBusy(true);
    const now = performance.now() + 5000;
    vi.spyOn(performance, 'now').mockReturnValue(now);
    frame(now);
    const drifting = bars.map((b) => b.height);
    waveform.setBusy(false);
    frame(now);
    expect(bars.map((b) => b.height)).toEqual(drifting);
    frame(now + 1000);
    expect(bars.map((b) => b.height)).not.toEqual(drifting);
    expect(next).toBeNull();
    vi.restoreAllMocks();
  });

  it('with reduced motion takes the new shape at once, holds still while busy, and still shows progress', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {} }));
    const waveform = strip();
    waveform.setSeed('a');
    waveform.setBusy(true);
    expect(next).toBeNull();
    expect(bars.every((b) => b.alpha < 1)).toBe(true);
    waveform.setBusy(false);
    waveform.setSound({ rate: 22050, samples });
    expect(next).toBeNull();
    expect(bars[159]!.height).toBeCloseTo(50);
    waveform.setProgress(() => 0.5);
    frame(performance.now());
    expect(bars.filter((b) => b.alpha === 1)).toHaveLength(80);
  });

  it('stops showing progress for a new text', () => {
    const waveform = strip();
    waveform.setSound({ rate: 22050, samples });
    waveform.setProgress(() => 0.5);
    waveform.setSeed('a');
    expect(next).toBeNull();
    expect(bars.every((b) => b.alpha === 1)).toBe(true);
  });

  it('drops the sound for a new text', () => {
    const waveform = strip();
    waveform.setSeed('a');
    const seeded = bars;
    waveform.setSound({ rate: 22050, samples });
    frame(performance.now() + 1000);
    waveform.setSeed('a');
    expect(bars).toEqual(seeded);
  });
});
