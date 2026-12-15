import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSpeaker } from './speech.ts';

class FakeWorker extends EventTarget {
  static all: FakeWorker[] = [];
  sent: { id: number; ipa: string }[] = [];
  terminate = vi.fn();
  constructor() {
    super();
    FakeWorker.all.push(this);
  }
  postMessage(message: { id: number; ipa: string }) {
    this.sent.push(message);
  }
  reply(data: object) {
    this.dispatchEvent(new MessageEvent('message', { data: { id: this.sent.at(-1)!.id, ...data } }));
  }
}

const started: { onended: (() => void) | null; stop: () => void }[] = [];
const played = { now: 10 };
class FakeContext {
  get currentTime() {
    return played.now;
  }
  destination = {};
  resume = async () => {};
  createBuffer = (_: number, length: number, rate: number) => ({ duration: length / rate, copyToChannel: () => {} });
  createBufferSource() {
    const source = { buffer: null, onended: null as (() => void) | null, connect: () => {}, start: () => started.push(source), stop: () => source.onended?.() };
    return source;
  }
}

const sound = { rate: 22050, samples: new Float32Array(1) };
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  FakeWorker.all = [];
  started.length = 0;
  vi.stubGlobal('Worker', FakeWorker);
  vi.stubGlobal('AudioContext', FakeContext);
});
afterEach(() => vi.unstubAllGlobals());

describe('createSpeaker', () => {
  it('loads the voice on the first use, keeps it, and resolves when the sound ends', async () => {
    const speaker = createSpeaker('worker.js');
    expect(FakeWorker.all).toHaveLength(0);
    for (const ipa of ['a', 'i']) {
      const done = speaker.speak(ipa);
      FakeWorker.all[0]!.reply(sound);
      await settle();
      started.at(-1)!.onended!();
      await done;
    }
    expect(FakeWorker.all).toHaveLength(1);
    expect(started).toHaveLength(2);
  });

  it('keeps the prepared sound while others are played', async () => {
    const speaker = createSpeaker('worker.js');
    const prepared = speaker.prepare('a b');
    FakeWorker.all[0]!.reply(sound);
    await prepared;
    for (const ipa of ['a', 'a b']) {
      const done = speaker.speak(ipa);
      FakeWorker.all[0]!.reply(sound);
      await settle();
      started.at(-1)!.onended!();
      await done;
    }
    expect(FakeWorker.all[0]!.sent.map((m) => m.ipa)).toEqual(['a b', 'a']);
  });

  it('plays the sound it prepared without making it again, and tells how far it is', async () => {
    const speaker = createSpeaker('worker.js');
    const prepared = speaker.prepare('a');
    expect(FakeWorker.all[0]!.sent).toHaveLength(1);
    FakeWorker.all[0]!.reply({ rate: 100, samples: new Float32Array(200) });
    expect((await prepared).samples).toHaveLength(200);
    let progress = () => -1;
    const done = speaker.speak('a', (p) => (progress = p));
    await settle();
    expect(FakeWorker.all[0]!.sent).toHaveLength(1);
    expect(progress()).toBe(0);
    played.now += 1;
    expect(progress()).toBe(0.5);
    played.now += 5;
    expect(progress()).toBe(1);
    started[0]!.onended!();
    await done;
  });

  it('plays nothing when stopped while it loads, and stops a sound that plays', async () => {
    const speaker = createSpeaker('worker.js');
    const loading = speaker.speak('a');
    speaker.stop();
    FakeWorker.all[0]!.reply(sound);
    await loading;
    expect(started).toHaveLength(0);

    const playing = speaker.speak('a');
    FakeWorker.all[0]!.reply(sound);
    await settle();
    speaker.stop();
    await playing;
  });

  it.each([
    ['an error message', (w: FakeWorker) => w.reply({ error: 'no wasm' })],
    ['a script that did not load', (w: FakeWorker) => w.dispatchEvent(new Event('error'))],
  ])('starts a new worker after %s', async (_, fail) => {
    const speaker = createSpeaker('worker.js');
    const waiting = speaker.speak('i');
    const first = speaker.speak('a');
    const both = Promise.allSettled([waiting, first]);
    fail(FakeWorker.all[0]!);
    expect((await both).map((r) => r.status)).toEqual(['rejected', 'rejected']);
    expect(FakeWorker.all[0]!.terminate).toHaveBeenCalled();
    const second = speaker.speak('a');
    FakeWorker.all[1]!.reply(sound);
    await settle();
    started[0]!.onended!();
    await second;
  });
});
