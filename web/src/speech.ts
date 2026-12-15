// Speaks Na'vi IPA. The voice is eSpeak NG (GPL) in its own worker under public/speech/, loaded
// with the first sound asked for; only messages cross over, so none of it is in the page's bundle.

export interface Sound {
  rate: number;
  samples: Float32Array<ArrayBuffer>;
}

export interface Speaker {
  // Makes the sound without playing it; `speak` then plays the same one at once.
  prepare(ipa: string): Promise<Sound>;
  // Resolves when the sound has ended or was stopped; rejects when it could not be made. `onStart`
  // gets a function that says how much of the sound has played, 0 to 1.
  speak(ipa: string, onStart?: (progress: () => number) => void): Promise<void>;
  stop(): void;
}

type Reply = ({ id: number } & Sound) | { id: number; error: string };

export function createSpeaker(workerUrl: string): Speaker {
  let worker: Worker | null = null;
  let context: AudioContext | null = null;
  let lastId = 0;
  // Ends the sound being made or played.
  let finish: (() => void) | null = null;
  // The last sound prepared, kept so that showing it and playing it make it once, whatever else is
  // played in between.
  let last: { ipa: string; sound: Promise<Sound> } | null = null;

  // Async, so that a browser that can't start the worker is a rejection too.
  async function prepare(ipa: string): Promise<Sound> {
    if (last?.ipa === ipa) return last.sound;
    const made = { ipa, sound: samplesOf(ipa, ++lastId) };
    last = made;
    // A failure is not kept: the next call tries again.
    made.sound.catch(() => {
      if (last === made) last = null;
    });
    return made.sound;
  }

  function samplesOf(ipa: string, id: number): Promise<Sound> {
    worker ??= new Worker(workerUrl, { type: 'module' });
    const current = worker;
    return new Promise((resolve, reject) => {
      const done = () => {
        current.removeEventListener('message', onMessage);
        current.removeEventListener('error', onError);
      };
      const onMessage = ({ data }: MessageEvent<Reply>) => {
        if (data.id !== id) return;
        if ('error' in data) return fail(data.error);
        done();
        resolve(data);
      };
      // A worker that failed to load or to speak stays broken: the next try starts a new one.
      const fail = (message: string) => {
        done();
        current.terminate();
        if (worker === current) worker = null;
        reject(new Error(message));
        // Any other request waiting on this worker fails with it.
        current.dispatchEvent(new Event('error'));
      };
      const onError = () => fail('the voice did not load');
      current.addEventListener('message', onMessage);
      current.addEventListener('error', onError);
      current.postMessage({ id, ipa });
    });
  }

  function stop() {
    finish?.();
    finish = null;
  }

  return {
    prepare,
    stop,
    async speak(ipa, onStart) {
      stop();
      let stopped = false;
      finish = () => (stopped = true);
      // Safari starts audio only from the click itself, so this comes before anything is awaited.
      context ??= new AudioContext();
      const audio = context;
      const resumed = audio.resume();
      const { rate, samples } = await (last?.ipa === ipa ? last.sound : samplesOf(ipa, ++lastId));
      await resumed;
      if (stopped) return;
      const buffer = audio.createBuffer(1, samples.length, rate);
      buffer.copyToChannel(samples, 0);
      const source = audio.createBufferSource();
      source.buffer = buffer;
      source.connect(audio.destination);
      await new Promise<void>((resolve) => {
        source.onended = () => resolve();
        finish = () => source.stop();
        source.start();
        const startedAt = audio.currentTime;
        onStart?.(() => Math.min(1, (audio.currentTime - startedAt) / buffer.duration));
      });
    },
  };
}
