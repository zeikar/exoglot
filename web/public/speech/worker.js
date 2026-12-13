// Speaks Na'vi IPA with eSpeak NG. It runs apart from the page: IPA comes in as a message, samples go back.
// Copyright (C) 2026 zeikar. GPL-3.0-or-later, see COPYING.txt. Sources: https://github.com/zeikar/exoglot/tree/main/speech
import createEspeak from './espeak.js';
import { toPhonemes } from './phonemes.js';

const WORDS_PER_MINUTE = 135;

const ready = createEspeak().then((espeak) => {
  const rate = espeak.ccall('navi_init', 'number', [], []);
  if (rate === 0) throw new Error('eSpeak did not start');
  return { espeak, rate };
});

self.onmessage = async ({ data: { id, ipa } }) => {
  try {
    const { espeak, rate } = await ready;
    const parts = toPhonemes(ipa).map((phonemes) => {
      const count = espeak.ccall('navi_speak', 'number', ['string', 'number'], [phonemes, WORDS_PER_MINUTE]);
      if (count <= 0) throw new Error('eSpeak returned no samples');
      const at = espeak.ccall('navi_samples', 'number', [], []) / 2;
      return espeak.HEAP16.slice(at, at + count);
    });
    const samples = new Float32Array(parts.reduce((sum, part) => sum + part.length, 0));
    let end = 0;
    for (const part of parts) for (const sample of part) samples[end++] = sample / 32768;
    self.postMessage({ id, rate, samples }, [samples.buffer]);
  } catch (e) {
    self.postMessage({ id, error: String(e) });
  }
};
