<p align="center">
  <a href="https://zeikar.dev/exoglot/"><img src="web/public/og.png" alt="Exoglot, Na'vi Translator: the sentence Oel ngati kameie over a signal waveform" width="820"></a>
</p>

<h1 align="center">Exoglot: Na'vi Translator</h1>

<p align="center">
  An interspecies translator for <em>Sawtute</em> and beyond.<br>
  <em>Ralpengyu a Sawtutefpi sì frapofpi.</em>
</p>

<p align="center">
  <a href="https://zeikar.dev/exoglot/"><b>Try it: zeikar.dev/exoglot</b></a>
</p>

<p align="center">
  <a href="https://github.com/zeikar/exoglot/actions/workflows/ci.yml"><img src="https://github.com/zeikar/exoglot/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI status"></a>
</p>

- **Any language into Na'vi.** Just write; there is no input language to choose.
- **Na'vi into 8 languages.** English, Korean, Spanish, French, German, Portuguese, Japanese or Chinese.
- **Every Na'vi word checked.** A language model writes the translation from a dictionary-grounded prompt, then a validator checks each word, the sentence's case marking where it can, and the `a` of an adjective on a noun, against [Reykunyu](https://reykunyu.lu).
- **Word by word.** Each word is broken down into its root, prefixes, infixes and suffixes, with their meanings.
- **Text-to-speech.** A sentence whose words all have a pronunciation gets its IPA and can be played aloud in a synthetic voice (see [Pronunciation](#pronunciation)).

For example, the greeting *Oel ngati kameie*, "I see you":

| Word | Parts | IPA |
| --- | --- | --- |
| **oel** | `oe` I + `-l` subject | wɛl |
| **ngati** | `nga` you + `-ti` object | ˈŋa.ti |
| **kameie** | `kame` see into + `‹ei›` warm feeling | ˈka.mɛ.i.ɛ |

> [!NOTE]
> "Validated" means every word has an exact parse, not that the meaning was checked; case agreement is reported separately and may be `unchecked`. Only English and Korean have been measured (see [Evaluation](#evaluation)).

> [!WARNING]
> Don't enter anything private: OpenAI may train on your text, and the maintainer may read it (see [Privacy](#privacy)).

Exoglot is an unofficial fan project. It is not affiliated with, endorsed by or sponsored by the makers of Avatar or their rights holders. "Na'vi" is used descriptively, as the name of the language.

## Validation

Every Na'vi sentence is analyzed by Reykunyu in the Forest dialect, and the validator (`src/validate/`) reads that analysis. Reykunyu decides the units: a si-verb (`kaltxì si`) or a multi-word entry is checked as one unit, and standalone punctuation is skipped. Double quotation marks, brackets and an ellipsis around a word are left out of the lookup, and the case forms of `tupe` and `pesu` (who), such as `tupel`, which Reykunyu does not know, are read by the adapter (`src/morphology/reykunyu.ts`).

<details>
<summary><b>The word rules, the case rule and the attributive rule in full</b></summary>

Word rules:

- Every word but a name written by its sound (below) needs an exact parse: one whose form, as Reykunyu would write it, is the word as typed (ignoring capitals and `.,!?:;` at its edges). A word with no parse at all is an unknown word. A word Reykunyu reaches only by correcting it (`ka.meie`, `kaeiyme`) is an error; every correction Reykunyu offers is shown as a hint, since its first one is the closest spelling, not necessarily the word that was meant.
- A word Reykunyu had to respell into Forest Na'vi (`bay` for `pxay`) is a dialect error, with the Forest form as its hint.
- When the model says what each word is (lemma and affixes), one exact parse must match that claim (a case ending may be claimed in the form the word took, `-ti` or `-t`, `-ìl` or `-l`), and the words it lists must spell the sentence. A dictionary phrase the sentence spells exactly (`zola'u nìprrte'`, welcome) is accepted when the model describes it word by word instead of as one entry. A correction or Forest spelling is offered as a replacement only when the claim singles out exactly one of the analyzer's parses.
- Words marked `unconfirmed`, `loan` or `unofficial` in the dictionary pass with a warning. So does the name of a person, place, brand, company or shop written by its sound (`name`), which is in no dictionary: its spelling and case ending are checked, and nothing else.
- A text with no words at all is an error.

Case rule, for simple clauses only, over the parses the word rules admitted (the one matching the claim, or every exact parse when nothing was claimed). The sentence needs exactly one verb, without a causative `‹eyk›` or reflexive `‹äp›` infix, and no word derived from a verb (participle, gerund, agent noun).

- Intransitive verb, `lu` or si-verb, with at least one noun or pronoun: none of them may take `-l` or `-t/-ti`.
- Transitive verb, with no adposition, no vocative `ma` and no conjunction: the core arguments are the nouns and pronouns that are unmarked or take `-l` or `-t/-ti` (genitive, dative and topical ones don't count). If there are exactly two, one must take `-l` and the other `-t/-ti`. So `oe ngati kameie` and `oe nga kameie` both fail.

Case outcomes: `passed` and `failed` are given only on that evidence; everything else is `unchecked`. The shapes not judged: no verb or more than one; a modal, `si` alone or a verb of unknown type; a causative or reflexive; a verb-derived word; a dropped subject or object (`ngati kameie`); a transitive clause with an adposition, `ma` or a conjunction, or with more or fewer than two core arguments; an intransitive clause with no noun or pronoun; any word with no admitted parse or whose claim doesn't match; claimed words that don't spell the sentence; and any word whose admitted parses disagree on part of speech, case, verb type, derivation or a causative or reflexive infix (`kur` as "lie" or as `kxu` with `-ay` and `-r`), since no reading is picked just because it would pass.

Attributive rule, over the same parses. An adjective beside a noun takes `a` on the side facing it (`lora utral`, `utral alor`), so a bare one beside a noun is an `attributive` error, and the message gives both forms to choose from. A bare adjective is left alone where it can be what `lu` (or `slu`) says something is: in a clause with a copula and at most one unmarked noun or pronoun, two joined by `-sì` counting as one (`utral lu lor`, `utral lor lu`). Clauses end at punctuation, an opening quotation mark or bracket, a conjunction (`fwa` among them), `san`/`sìk` and a relative `a`. Never flagged bare: adjectives made with `le-` or `kel-`, before or after the noun (`lì'fya leNa'vi`), `kea`, adjectives that start or end in `a` (the analyzer reads their `a`-forms, `aapxa`, only as misspellings), and adverbs made with `nì-` even when claimed as their adjective. An `a` written apart between any adjective and a noun (`lor a utral`, `leNa'vi a lì'fya`) is an error too, as Reykunyu reads it as the `a` of a relative clause, unless the copula comes right before the adjective (`lu lor a tute`, the person who is beautiful), or an adjective that may stand bare follows a noun (`lì'fya leNa'vi a tutel plltxe`, the Na'vi language, which people speak). Participles and pronouns are not looked at; nor is a clause with a copula and one subject, so *oeru lu lor tsko* (I have a beautiful bow) passes.

</details>

The response status:

- `validated`: every word has an exact Forest parse, a name written by its sound excepted (it has a `name` warning), and nothing failed. That means the words were verified, not the meaning; case agreement is reported separately in `caseCheck` (`passed`, `failed` or `unchecked`).
- `unvalidated`: checked, with errors attached. A sentence is shown as the translation only if every word has an exact Forest parse; otherwise it is a marked draft. A sentence whose words are all verified but whose case marking or attributive `a` fails is still shown, with the error marked.
- `validation_unavailable`: Reykunyu could not be reached, or its answer could not be read, so nothing was checked.

A Na'vi input whose words all lack an exact parse comes back as written, with its errors and hints and no model call.

Every result that was checked also carries a per-word breakdown (`breakdown`), one card per word from the analysis the validator used, with no second dictionary call: root, part of speech, gloss, case, each affix with its kind, slot and meaning, the dictionary status, a mark where some morphology could not be mapped, the word's other readings, and the errors on that word. When the model's claims were checked, the card shows the parse they matched (for a phrase described word by word, the phrase entry). A word that has no reading to show (no exact parse, or exact parses but none the model claimed) gets a card with its errors and hints and no gloss, and a Na'vi input word that never reached the model is marked unverified. A word with several readings and no claim shows the first and lists the others. The glosses are English for every language (see [Data](#data)), and the response says so in `glossLanguage`. A `validation_unavailable` result has no breakdown.

Calibration: the rules were tuned on the train split of `eval/naviteri.jsonl` only, and are frozen from there; held-out and recent rows are measured, never tuned against. Every train sentence validates with zero errors (`src/validate/frommer.test.ts`), and none needed a narrowing of the rules.

## Pronunciation

Each word in `breakdown` has its IPA (`pronunciation`, `null` when there is none to give), and a sentence whose words all have one gets its IPA and a Listen button; a draft never does. A word card with an IPA has a small button of its own, in a draft too, and so does each phrase in the table under the translator, whose IPA is written in `web/index.html` (`data-ipa`). `src/phonetics/ipa.ts` writes the IPA: a single-word dictionary form keeps the syllables and stress Reykunyu gives it, even where they differ from its spelling (`zenke` is zeng-ke), and an inflected one is divided into syllables by rule and stressed where its root is, with the affixes placed by the dictionary's infix positions. `oe` is said `we` before an ending and in `ayoeng`, but not after `me-` or `pxe-`, and `oeng` is stressed on its `nga` where a case ending brings it back (`oengaru`). The rule alone divides 2,948 of the snapshot's 3,048 single-word pronunciations the way the dictionary does. A word with letters Forest Na'vi doesn't have gets no IPA.

The voice is synthetic and approximate: no Na'vi speaker has checked it. It is [eSpeak NG](https://github.com/espeak-ng/espeak-ng) compiled to WebAssembly with only a Na'vi voice in it, whose phonemes are defined in `speech/ph_navi` (the ejectives use eSpeak's ejective recordings, and `rr` is trilled). It runs in the browser, in a worker that loads with the first result whose sentence has a Listen button, or the first word or phrase played (about 300 kB), so nothing is sent anywhere to make the sound. `speech/README.md` says how to rebuild it.

## Grounding

Every request starts with the same rules block (`src/core/prompt.ts`): the pronouns, common particles and adpositions, case endings, infix positions, lenition and the other grammar a dictionary entry doesn't carry. For input in a human language, the dictionary entries for that input follow it: one small model call lists English keywords for the text, whatever its language (`src/lang/keywords.ts`), with the verb beside a noun made from it (`translator`, `translate`). The keywords are matched against the snapshot's English glosses, and those of them that stand in the input as words against its Na'vi headwords, so a Na'vi word typed into the text is found, Spanish `mi` and German `wo` are not, and neither is a word some gloss has as a sense (English `way` is not the Na'vi `way`, "song"). At most 60 entries go into the first prompt (`src/lexicon/retrieve.ts`). The input's language is never named to the model. Five example translations come with them, the train-split rows closest to the input; held-out and recent rows never enter a prompt. The entries are a part of the dictionary, not all of it, so a concept the model reports as untranslatable means no verified equivalent was found, not that Na'vi has no word for it.

A Na'vi answer that fails the check is sent back to the model once, with what the analyzer found and any readings it has for the words at fault; the second answer is used only if it checks out better (`src/core/pipeline.ts`). A concept the first answer left out as having no Na'vi word is looked up once more, under more words, and entries found for it (60 at most) go back in that same second call. Such a concept comes off the list only if one of those entries is then in the answer, as a verified word, or if it is a name and stands there by its sound. The name of a person, place, brand, company or shop the dictionary doesn't have is written by its sound, as Na'vi does with *Tsyeyk* (Jake): the same look-up call spells it, the spelling has to be one Na'vi can say (`isPronounceable` in `src/phonetics/ipa.ts`), and the analyzer then accepts that spelling, bare or with a case ending (`src/morphology/names.ts`). Such a word is marked as a name, with a `name` warning, since no dictionary verified it, and a name still missing from the answer is listed as a gap. Na'vi input is never corrected this way, since the errors in it are the writer's.

A thing still left out, when the answer is a validated sentence or has no words at all (the thing is all the input says), may then be given a description in words Na'vi has, as the dictionary does with *txawnulsrung a tswayon* (machine that flies) for an airplane (`src/core/describe.ts`). One call plans a description in plain English, for things, kinds of person by their work (a pilot, *person who flies*) and kinds of place (not an action, a clause or a rule of a society such as a tax), its words are looked up, and the model writes it as a Na'vi phrase on its own. The phrase is kept only if its words pass the check with no name among them, and another call, shown only the dictionary's meaning of each of its words and endings, names the very thing. A kept description is shown on its gap, which stays listed: "Could be described in other words as", with the dictionary's meaning of each word in order (*kelku pukä apxay*, home · of book · many), not the reader's account of it, which can turn a genitive round. It is not put into the sentence: a phrase put into a sentence passes the word check even where it breaks the sentence. The step has 20 s in all (`DESCRIBE_BUDGET_MS`); what is not done by then is dropped.

## Evaluation

On Paul Frommer's 40 held-out and recent sentences, `gpt-6.1-sol` with retrieval grounding, the model the site uses, wrote English to Na'vi that passed validation 36 times on the first answer and 39 times after one repair, against 11 for `gpt-5.6-terra` without grounding; a judge reading the validator's parse rated 36 of the 40 final answers the same meaning as Frommer's. On the 116 tuning sentences 114 validated and 106 kept the meaning, against 102 and 98 for `gpt-5.6-terra`, the model before it; the second difference is within chance. Na'vi to English scored a chrF of 67.9 on terra. Single rows change between identical runs, so read these as a level, not a precise rate. `docs/EVAL.md` has the full tables.

`npm run eval` runs the eval harness; `docs/EVAL.md` says what it measures and holds the results, and `eval/results/` the complete runs behind them. `npm run eval -- --config reference` puts Frommer's own Na'vi through the validator, which needs no key; `--config retrieval` measures how many of his lemmas retrieval finds for his English, and makes the keyword call, so it does. The model config (`--config grounded`) reads `OPENAI_API_KEY` from the environment and keeps its own spend under a daily token budget (`--max-tokens`, 500,000 by default). `--model` picks the translation model (the judge stays `gpt-5.6-terra`), `--trial 2` repeats a retrieval or grounded run with fresh calls into its own `-trial2` result file, `--split dev` runs the rows kept for tuning and `--split test` the ones kept unread (totals only), and `--rescore <result file>` judges a saved human-to-Na'vi run again without new generations.

## Running locally

`npm run dev:api` serves the translate function on `http://localhost:3001` through the same handler the Vercel entry (`api/translate.ts`) uses. It reads `OPENAI_API_KEY` from the environment (and an optional `.env.local`, which the script never creates); without a key, or with one OpenAI rejects, the API answers `503` with the code `not_configured`.

```sh
curl -X POST localhost:3001 -H 'Origin: http://localhost:5173' -H 'Content-Type: application/json' \
  -d '{"text":"I see you","target":"navi"}'
```

The body is `text` (at most 200 characters) and `target`: `navi` to translate into Na'vi from any language, or `en`, `ko`, `es`, `fr`, `de`, `pt`, `ja` or `zh` to translate Na'vi into that language. A `source` field, which earlier pages sent, is ignored. Only `https://zeikar.dev` and the local dev ports may call it from a browser (`403` otherwise). Errors are `{ "error": { "code", "message" } }`: `bad_request` 400, `busy` 503 (the model timed out, was rate limited or overloaded), `not_configured` 503 (no key, or a key OpenAI rejects), `upstream_error` 502. The log carries status, lengths and timings, never the text. `vercel.json` sets the function's max duration (235 s, within Hobby's 300 s under fluid compute) and includes `data/lexicon.json` and `eval/naviteri.jsonl`, which the function reads at cold start; `vercel.json` also sets `framework: null` and a `public` output holding only a `robots.txt` that disallows crawling (Vercel refuses an empty output), so the repo root is not served as static files, and it redirects `/` to the UI at `https://zeikar.dev/exoglot/`. Imports carry `.ts` extensions because Vercel compiles each file with `tsc` and runs it as plain Node ESM. A test fails unless the time budgets in `src/config.ts` nest inside it.

`npm run dev` serves the UI (`web/`, vanilla TypeScript and Vite) on `http://localhost:5173/exoglot/`, and it calls the API at `VITE_API_URL`, which the committed `.env.development` points at `npm run dev:api`. Vite reads env files from the repo root (`envDir` in `vite.config.ts`), not from `web/`. `npm run build` type checks everything and builds the UI into `dist/` at the repo root, `npm run preview` serves that build, and `npm run check:base` confirms its assets load from `/exoglot/`. The UI imports only types, `src/config.ts`, `src/core/normalize.ts` and the language names in `src/lang/names.ts` from `src/`, so no adapter code, zod or provider SDK lands in the bundle. The UI's tests (`web/src/*.test.ts`) run in happy-dom; everything else runs in Node. The phrases, the greeting's breakdown, the how-it-works text and the questions under the translator are static text in `web/index.html`, outside the element the app fills, so search engines read them too; before adding a phrase, check it as Na'vi input in the app, make sure it comes back with no errors, and copy its IPA. When text going out of Na'vi is mostly in another script (Hangul, kana, Han, Cyrillic and a few more; Latin-script languages can't be told from Na'vi this way), the page offers to translate it into Na'vi instead. The signal waveform is the loudness of the spoken Na'vi sentence once the voice has made it, which starts as soon as a result's sentence has a Listen button; playing one word leaves it as it is. Until then, and for a result without one, it is decoration derived from the input text, as the header's `freq` and `coord` readouts always are: they measure nothing.

## Deployment

The UI is a static Vite build on GitHub Pages at `https://zeikar.dev/exoglot/` (`.github/workflows/deploy.yml`, Pages source "GitHub Actions"). The API is one Vercel function, `https://exoglot.vercel.app/api/translate`, deployed from `main` by Vercel's Git integration; `.env.production` points the UI build at it. The manual steps, in the order that keeps a billable key unreachable until the limits exist:

1. Create the Vercel project from this repo with no `OPENAI_API_KEY` and deploy; a valid POST (the curl under Running locally, sent to the deployed URL) answers `503 not_configured`, and `/README.md` answers 404.
2. Add a Vercel WAF rate-limit rule on `POST /api/translate`, per IP (the live rule allows 10 requests per 60 s), and check that a burst from one IP gets `429`.
3. In OpenAI, use a project of Exoglot's own, with data sharing enabled (so its traffic draws on the complimentary daily tokens) and a monthly spend limit with "Enforce a hard limit" on. The limit is an enforcement threshold, not a guarantee: OpenAI says enforcement is not instant and recorded spend can slightly exceed it.
4. Only then create a key in that project and add it as `OPENAI_API_KEY` for Vercel's Production environment, and redeploy.
5. Set GitHub Pages to the "GitHub Actions" source and push.

## Cost

Translations run on OpenAI's complimentary daily tokens for organizations that share data with it: 1M tokens a day for `gpt-6.1-sol` on the owner's tier (Launch), shared with every other use of that pool and reset at 00:00 UTC. A translation into Na'vi uses about 4,600 to 7,400 tokens on average (a long Korean or Japanese text, 150 to 170 characters, up to 20,000), the keyword call, the repair and the description of a missing thing some of them need included, so the pool covers roughly 135 to 215 a day (more if cached input does not count against it). Past the pool, requests are billed at normal rates (about $0.006 for a short sentence, more for a long text or one with gaps), and a request that crosses it is billed in full; the project's enforced spend limit is what stops that.

## Privacy

Do not enter anything private. Your text goes to OpenAI, which may train on it, since the project has data sharing on, and keeps it with the translation in the project's logs, where the maintainer may read them to improve Exoglot. The function itself logs status, lengths, timings and how a repair ended, never the text. Na'vi text, what you type or the translation, is also sent to [Reykunyu](https://reykunyu.lu) to be analysed; text in a human language is not.

On zeikar.dev the page uses Google Analytics for page views, a `translate` event with the direction, the output language (`any` into Na'vi) and the result status, a `translate_feedback` event that adds a rating, and a `listen` event that says whether a sentence, a word or a common phrase was played, never the text. The button after a bad rating opens a GitHub issue with both texts filled in, public once submitted.

## Known limitations

- A validated sentence has verified words and forms (a name written by its sound is in no dictionary, and is marked), not a verified meaning.
- "No verified equivalent found" means retrieval and the model found no word for the concept, not that Na'vi has none.
- Validation depends on Reykunyu being up; when it is not, the result says so: a translation into Na'vi is shown as an unverified draft, and Na'vi input is not translated.
- Forest dialect only. Case agreement is checked only for simple clause shapes; other sentences say `unchecked`.
- Glosses on the word cards are English for every language.
- Spanish, French, German, Portuguese, Japanese and Chinese have no eval data: their output was spot-checked when they were added, never measured. Any other language can be typed in, and has not been tried at all.
- The eval set is small (40 scored sentences, 18 probes), and single rows vary between identical runs.

## Data

The lexicon in `data/` is a snapshot of Reykunyu's `words.json` (CC BY-NC-SA 3.0), with a trimmed copy for lookup; `data/SNAPSHOT.json` records the download date, entry count and SHA-256. Refresh it with `npm run build:lexicon`, which replaces the files and leaves older snapshots to git history. The non-commercial term means no ads and no paid tier while this data is used. The word cards' glosses are the English glosses in Reykunyu's analysis, for every language; glosses in other languages are not planned.

## Credits

- Paul Frommer, who created the Na'vi language.
- [Reykunyu](https://reykunyu.lu), whose dictionary and analyzer back the validation.
- [Fwew](https://github.com/fwew), the Na'vi dictionary project Reykunyu's data builds on.
- [eSpeak NG](https://github.com/espeak-ng/espeak-ng), the speech synthesizer behind the voice.

## Licenses

- Code: MIT (see `LICENSE`), except the voice below.
- `data/` and `test/fixtures/reykunyu/`: Reykunyu data, CC BY-NC-SA 3.0.
- `eval/`: examples from Na'viteri, CC BY-SA 2.0.
- `speech/` and `web/public/speech/`: the voice, built from eSpeak NG, GPL-3.0-or-later (see `web/public/speech/COPYING.txt`). It stays in its own worker and only messages cross over.
- Fonts: Geologica and Martian Mono, SIL Open Font License 1.1, bundled from `@fontsource-variable`.
