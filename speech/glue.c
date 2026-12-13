// The few calls the page needs from eSpeak NG: start with the Na'vi voice, then phonemes to samples.
// Copyright (C) 2026 zeikar. GPL-3.0-or-later, see web/public/speech/COPYING.txt.
#include <emscripten.h>
#include <stdlib.h>
#include <string.h>
#include <espeak-ng/speak_lib.h>

static short *samples = NULL;
static int count = 0, capacity = 0, out_of_memory = 0;

static int collect(short *wav, int n, espeak_EVENT *events) {
  (void)events;
  if (wav == NULL || n <= 0) return 0;
  if (count + n > capacity) {
    int next = (count + n) * 2;
    short *grown = realloc(samples, next * sizeof(short));
    if (grown == NULL) {
      out_of_memory = 1;
      return 1;
    }
    samples = grown;
    capacity = next;
  }
  memcpy(samples + count, wav, n * sizeof(short));
  count += n;
  return 0;
}

// The sample rate, or 0 when eSpeak or the voice could not be loaded.
EMSCRIPTEN_KEEPALIVE int navi_init(void) {
  int rate = espeak_Initialize(AUDIO_OUTPUT_SYNCHRONOUS, 0, "/", espeakINITIALIZE_DONT_EXIT);
  if (rate <= 0 || espeak_SetVoiceByName("navi") != EE_OK) return 0;
  espeak_SetSynthCallback(collect);
  return rate;
}

// `text` is eSpeak phonemes in [[ ]]. Returns the number of samples, or -1; read them at navi_samples().
EMSCRIPTEN_KEEPALIVE int navi_speak(const char *text, int words_per_minute) {
  count = 0;
  out_of_memory = 0;
  espeak_SetParameter(espeakRATE, words_per_minute, 0);
  if (espeak_Synth(text, strlen(text) + 1, 0, POS_CHARACTER, 0, espeakCHARS_UTF8 | espeakPHONEMES, NULL, NULL) != EE_OK) return -1;
  return out_of_memory ? -1 : count;
}

EMSCRIPTEN_KEEPALIVE short *navi_samples(void) { return samples; }
