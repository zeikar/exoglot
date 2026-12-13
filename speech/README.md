# The Na'vi voice

eSpeak NG compiled to WebAssembly with one voice, Forest Na'vi. Everything here and in `web/public/speech/` is GPL-3.0-or-later (`web/public/speech/COPYING.txt`), apart from the MIT code in the rest of the repo.

- `ph_navi`: the phonemes, on top of eSpeak's `base1` table.
- `glue.c`: the C functions the worker calls.
- `build.sh`: fetches eSpeak NG at the pinned commit, unmodified, adds the two files above and writes `web/public/speech/espeak.js` and `espeak.wasm`. These are the complete sources of the two built files.
- `web/public/speech/worker.js` takes `{ id, ipa }` and answers `{ id, rate, samples }` or `{ id, error }`; `phonemes.js` turns the IPA into the codes of `ph_navi`.

## Rebuild

Needs git, cmake, a C/C++ compiler and [Emscripten](https://emscripten.org/docs/getting_started/downloads.html) 4.0.10:

```sh
source <emsdk>/emsdk_env.sh
speech/build.sh
```

Commit the two built files: the site is deployed without Emscripten. `src/phonetics/voice.test.ts` checks that every sound the IPA can have is in the voice.
