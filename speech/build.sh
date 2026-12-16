#!/usr/bin/env bash
# Builds web/public/speech/espeak.{js,wasm}: eSpeak NG with only the Na'vi voice in it.
# Copyright (C) 2026 zeikar. GPL-3.0-or-later, see web/public/speech/COPYING.txt.
# Needs git, cmake, a C/C++ compiler and Emscripten 4.0.10 (`emcc` and `emcmake` on PATH).
set -euo pipefail

ESPEAK_COMMIT=5790a03d44774e3dcc7f6c4bff81ed2e663cece4
here=$(cd "$(dirname "$0")" && pwd)
out="$here/../web/public/speech"
work=${1:-$(mktemp -d)}
src="$work/espeak-ng"
data="$work/data/espeak-ng-data"

if [ ! -d "$src" ]; then
  git init -q "$src"
  git -C "$src" fetch -q --depth 1 https://github.com/espeak-ng/espeak-ng.git "$ESPEAK_COMMIT"
  git -C "$src" checkout -q FETCH_HEAD
fi

options=(-DCMAKE_BUILD_TYPE=Release -DUSE_ASYNC=OFF -DUSE_MBROLA=OFF -DUSE_LIBSONIC=OFF
  -DUSE_LIBPCAUDIO=OFF -DUSE_KLATT=OFF -DUSE_SPEECHPLAYER=OFF -DCOMPILE_INTONATIONS=OFF -DENABLE_TESTS=OFF)

# The native program compiles the data files.
cmake -S "$src" -B "$work/native" "${options[@]}"
cmake --build "$work/native" --target espeak-ng-bin -j 8

# Only the base phonemes and the Na'vi ones: everything after "ADDITIONAL PHONEME TABLES" is other languages.
rm -rf "$work/data"
mkdir -p "$data/lang/art" "$data/voices"
cp -R "$src/phsource" "$work/data/phsource"
cp "$here/ph_navi" "$work/data/phsource/ph_navi"
awk '/ADDITIONAL PHONEME TABLES/{exit} {print}' "$src/phsource/phonemes" > "$work/data/phsource/phonemes"
printf '\nphonemetable navi base1\ninclude ph_navi\n' >> "$work/data/phsource/phonemes"
printf "name navi\nlanguage art-x-navi\nphonemes navi\ndictionary navi\n" > "$data/lang/art/navi"
# The page sends phonemes, so the dictionary is empty; without one, eSpeak complains that it can't read it.
mkdir "$work/data/dict"
touch "$work/data/dict/navi_rules" "$work/data/dict/navi_list"
export ESPEAK_DATA_PATH="$work/data"
espeak="$work/native/src/espeak-ng"
(cd "$work/data/phsource" && "$espeak" --compile-intonations && "$espeak" --compile-phonemes)
(cd "$work/data/dict" && "$espeak" --compile=navi)
rm -f "$data/phondata-manifest"

# The install prefix ends up in the binary, so it is set to the same path everywhere.
emcmake cmake -S "$src" -B "$work/wasm" "${options[@]}" -DCMAKE_INSTALL_PREFIX=/usr
cmake --build "$work/wasm" --target espeak-ng -j 8
emcc -O3 "$here/glue.c" -I "$src/src/include" $(find "$work/wasm/src" -name '*.a') -o "$out/espeak.js" \
  --embed-file "$data@/espeak-ng-data" \
  -sMODULARIZE -sEXPORT_ES6 -sENVIRONMENT=web,worker,node -sALLOW_MEMORY_GROWTH \
  -sEXPORTED_RUNTIME_METHODS=ccall,HEAP16
chmod 644 "$out/espeak.wasm"
ls -l "$out"
