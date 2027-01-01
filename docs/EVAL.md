# Evaluation

What Exoglot's translation is measured on, how, and the numbers so far. Every table gives n beside each rate; the runs behind them are in `eval/results/`, one JSON file per complete run, with every row's input, output, errors and verdict.

## The data

`eval/naviteri.jsonl` holds 231 of Paul Frommer's own sentences from Na'viteri with his English translations (CC BY-SA 2.0), split by post (see `eval/README.md`):

| split | rows | use |
| --- | --- | --- |
| train | 20 | prompts (from Task 8 on) and calibrating the validator; never scored |
| heldout | 28 | scored |
| recent | 12 | scored; posted after `gpt-5.6-terra`'s knowledge cutoff (2026-02-16), so it cannot have learned them; `gpt-6.1-sol`'s is 2026-04-30, so it may have seen the 4 from 2026-04-06 |
| dev | 116 | added 2026-12-16 for tuning retrieval and the keyword prompt; never in a prompt |
| test | 55 | added 2026-12-16, unread, to confirm what dev led to; never in a prompt |

`eval/probes.jsonl` holds 18 inputs of the project's own: 10 everyday Korean sentences Na'vi can express, and 8 inputs (4 English, 4 Korean) built around a modern concept Na'vi plausibly has no word for. Probes have no reference translation.

## What is measured

Each direction is a separate run.

- **Human to Na'vi** (Frommer's English as input, and the probes):
  - the validator's pass rate (status `validated`: every word has an exact Forest parse, the claims match, the case rule found nothing), and the rows with each error code as the failure categories;
  - case outcomes as three counts (`passed`, `failed`, `unchecked`), with agreement over the checked ones;
  - meaning, judged against Frommer's English (Na'viteri rows only; see the judge below): `same`, `partial`, `different`, `unresolved`, and `withheld` when no candidate reached the judge;
  - gap handling on the probes: a gap probe is correctly flagged only when one of its `untranslatable` flags names the expected concept and the output holds no out-of-dictionary word (`unknown_word`, `corrected_form` or `dialect`); flagged for something else, not flagged, and containing such a word are counted apart. On every row that expects no gap (the everyday probes and every Na'viteri row), the false-flag rate.
- **Na'vi to English** (Frommer's Na'vi as input): mean chrF against Frommer's English.
- **Na'vi to Korean** (the held-out rows): meaning judged against Frommer's English, since there is no Korean reference.
- **Korean to Na'vi** has no meaning score: it is covered by the Korean probes' validation and gap numbers.

Every attempted row stays in its denominator. A draft, a withheld translation and a call that still failed after the script's retries count as failures: a withheld or failed Na'vi to English row scores chrF 0, and a withheld or failed Na'vi to Korean row gets the verdict `withheld` without the judge being asked.

### chrF

Character n-grams up to 6, recall weighted by beta 2 (`src/eval/chrf.ts`). Whitespace is removed and both texts are normalized first (NFC, one apostrophe form), so Frommer's typographic `’` is not a miss against a typed `'`. Precision and recall are averaged over the n-gram orders both texts are long enough to have, then combined; scores run 0 to 100.

### The judge

`src/eval/judge.ts`, on `gpt-5.6-terra`, the production model until 2026-12-27. The Na'vi judge never sees the Na'vi text: it gets the reference English and Reykunyu's analysis of the candidate, word by word (lemma, part of speech, gloss, the role its case gives it, number, attributive side, each affix with its meaning), so `oel ngati` and `oeti ngal` reach it as different inputs. Punctuation is left out. A candidate with any word that has no exact Forest parse is `unresolved` without asking the judge; a word with several exact parses is shown with all of them, and the judge is told to answer `unresolved` when the reference meaning holds under one reading that fits the sentence's grammar and fails under another (the rubric was narrowed to readings that fit after the first grounded run, which used the broader wording). The Korean judge compares the Korean output with Frommer's English and answers `same`, `partial` or `different`.

Since 2026-12-27 the Na'vi judge is also told that Na'vi doubles its negation (*Kawtul ke omum*, "no one not knows", is "no one knows"). Before, it could read the two as a positive. On five correct sentences written to try it, three calls each, it now answers `same` 15 times of 15 (7 before); three such sentences against a positive reference are still `different` 9 of 9, and three that lost the negation are `different` 9 of 9 (6 before). Frommer's own seven train and dev sentences with `kea`, `kawtu` or `kawkrr` got `same` 15 times of 21 (11 before). It takes a negative word without `ke` as the negative it is meant to be, so a missing `ke` does not show in the verdicts. The runs in "A larger model" on held-out, recent and `dev` rows were judged again with it (`--rescore`), and those of "Doubled negation" were made with it; every other verdict in this document is the earlier judge's, those of "Adjectives without a" included (the result files as they were then are in commit `d95b7ef`).

### Spend

Every model call goes through `src/eval/budget.ts`: answered requests and the model's own failures (timeout, refusal, incomplete or unparseable output) are cached under `.cache/llm/`, so a rerun makes no call for them. A cached timeout is tied to the deadline it ran into: it is replayed only while the call deadline is no longer than that, and under a longer one the request is sent again (and checked against the budget like any other). A day ledger counts this script's tokens per UTC day: each request is reserved at its worst case (UTF-8 bytes of everything sent plus the output limit) before it is sent and replaced by its reported usage after, and a rate-limited request, which OpenAI turned away unprocessed, gives its reservation back; a request that does not fit in what is left of `--max-tokens` (500,000 by default) is never sent, and the run stops unfinished; the same command on the next UTC day replays the cached answers and goes on from there. Only complete runs are written to `eval/results/`: over the default set, or over `--split dev` or `--split test`, each into files of its own (`-dev`, `-test`; for `test` the totals only, its rows go to `.cache/eval/`). Part runs (`--limit`, the other splits) and stopped ones go to `.cache/eval/`.

Reykunyu's analyses are cached in `.cache/reykunyu.json`.

## The validator on Frommer's own Na'vi

`npm run eval -- --config reference` (no key) puts Frommer's Na'vi for every scored row through the validator. Every rejection is a false rejection, since the sentences are his. This is the validator's own error rate, which sits under every number that depends on it.

Run 2026-12-11, `eval/results/scored-reference.json`:

| split | n | falsely rejected | not every word exact | case passed | case failed | case unchecked |
| --- | --- | --- | --- | --- | --- | --- |
| heldout | 28 | 0/28 (0%) | 0 | 10 | 0 | 18 |
| recent | 12 | 1/12 (8%) | 1 | 2 | 0 | 10 |
| all | 40 | 1/40 (3%) | 1 | 12 | 0 | 28 |

The train split is not in this run: all 20 train sentences validate with no error (`src/validate/frommer.test.ts`), which is what the rules were calibrated on.

Known validator limits, from these rows (recorded, not tuned against):

- `recent-060` *Polpxaya 'itu lu ngar?* ("How many sons and daughters do you have?"): `unknown_word` on `Polpxaya`. Reykunyu has no parse for it, so the validator rejects it, and in the Na'vi to human direction the word reaches the model only as a placeholder.

The case rule never failed one of Frommer's sentences; it judged 12 of 40 and left 28 unchecked, the shapes it is built not to judge (see the README's case rule).

Every rate below that rests on the validator (pass rate, failure categories, `unresolved` verdicts, gap handling) carries this error: on held-out rows the validator rejected none of Frommer's own sentences (0/28), on recent rows one (1/12).

## Ungrounded baseline, `gpt-5.6-terra`

All four runs used `gpt-5.6-terra` with the ungrounded prompt (`src/core/prompt.ts` at commit 24778a1: a short rules block, no dictionary entries, no examples; the grounded prompt replaced it), reasoning effort `low` and 1,500 output tokens at most. The judge is `gpt-5.6-terra` too. Every candidate and judge call reported the model id `gpt-5.6-terra`. `gpt-5.6-luna` was not run (optional, skipped).

### The call deadline: 20 s, then 45 s

The runs first went out with a 20 s deadline per model call (`LLM_TIMEOUT_MS`). It cut off 14 of the 58 human to Na'vi generations (10 of 40 Frommer rows, 4 of 18 probes) and none of the 68 Na'vi to human ones. A human to Na'vi answer took 717 output tokens on average (median 689, at most 1,288), most of them reasoning even at effort `low`, against 61 for the reverse direction, so the deadline was cutting off the model mid-answer rather than catching a failure. The deadline went up to 45 s, and the nesting in `src/config.ts` with it (pipeline 100 s, function 110 s, browser 120 s); both went up again for long texts ("Long inputs").

The 14 rows' timed-out calls were sent again: every answered call stayed in the cache, so the human to Na'vi and probe runs were repeated with the same commands and only those rows changed. The two Na'vi to human runs had no timeout and are unchanged. At 45 s no call timed out. Three calls (`recent-058`, `probe-010`, `probe-015`) instead stopped at the 1,500-token output limit (`incomplete`) and count as failed rows.

### Latency

Each row now records the wall time of every answered call (`ms` beside the model ids in the run files), kept in the cache with its answer. Calls answered before this was added carry no time, so the only timed calls are the 11 re-sent generations and their judge calls:

| calls | n | mean | max |
| --- | --- | --- | --- |
| human to Na'vi generation (Frommer rows) | 9 | 14.9 s | 21.8 s |
| human to Na'vi generation (probes) | 2 | 17.4 s | 17.6 s |
| Na'vi judge | 4 | 3.0 s | 3.5 s |

These are the rows that timed out at 20 s, so the sample leans slow. Only 1 of the 11 took over 20 s this time (21.8 s), so the earlier timeouts were partly the API's varying speed, not only long answers. The Na'vi to human calls have no times yet (no call was re-sent), and nothing is known for them beyond their 61-token answers.

### The first live call

The `--limit 3` trial on 2026-12-11 was the first live call through `src/core/llm.ts`. The API accepted the explicit prompt-cache fields (`prompt_cache_breakpoint` on the rules block and `prompt_cache_options`) and the strict JSON-schema text format, and reported the model as `gpt-5.6-terra`. No call in any run read or wrote the prompt cache (`cached_tokens` and `cache_write_tokens` were 0 every time): the rules block plus a request is about 500 input tokens, under OpenAI's 1,024-token minimum for caching, and the block is not padded to reach it.

### Human to Na'vi (Frommer's English in)

`eval/results/scored-ungrounded-gpt-5.6-terra-to_navi-en.json`. Validator false rejections on these splits' references: heldout 0/28, recent 1/12.

| split | n | call failed | drafts | validated | case passed / failed / unchecked | case agreement | false flags |
| --- | --- | --- | --- | --- | --- | --- | --- |
| heldout | 28 | 0 | 11 | 8/28 (29%) | 2 / 0 / 26 | 2/2 | 15/28 (54%) |
| recent | 12 | 1 | 7 | 2/12 (17%) | 0 / 0 / 11 | 0/0 | 7/12 (58%) |
| all | 40 | 1 | 18 | 10/40 (25%) | 2 / 0 / 37 | 2/2 | 22/40 (55%) |

Case outcomes are counted over the 39 rows that produced an output (the failed row is `recent-058`, which hit the output limit). A false flag is an `untranslatable` entry on a row Na'vi can express (Frommer did).

Meaning, judged against Frommer's English. These verdicts are from a rescore on 2026-12-12 with the revised judge (`npm run eval -- --rescore <file>`: the saved candidates judged again, no new generation; 21 judge calls, 14,999 tokens):

| split | n | same | partial | different | unresolved | withheld |
| --- | --- | --- | --- | --- | --- | --- |
| heldout | 28 | 1/28 (4%) | 5/28 (18%) | 11/28 (39%) | 11/28 (39%) | 0/28 (0%) |
| recent | 12 | 0/12 (0%) | 2/12 (17%) | 2/12 (17%) | 7/12 (58%) | 1/12 (8%) |
| all | 40 | 1/40 (3%) | 7/40 (18%) | 13/40 (33%) | 18/40 (45%) | 1/40 (3%) |

`unresolved` here is always the pre-check (a word with no exact parse), never the judge's own answer; `withheld` is `recent-058`, which hit the output limit. The totals match the first judging, but 8 of the 21 verdicts the judge gave itself moved between `partial` and `different` (4 each way). The rubric change touched only `unresolved`, so that is the judge's own run-to-run noise on the partial/different boundary; three of the moves (`heldout-021`, `heldout-044`, `heldout-040`) went the way the hand-read below had said they should. Of the 10 rows that had timed out, 9 were answered at 45 s, and 5 of those came back with an unknown or misspelt word.

### Na'vi to English (Frommer's Na'vi in)

`eval/results/scored-ungrounded-gpt-5.6-terra-from_navi-en.json`. Validator false rejections on these inputs: heldout 0/28, recent 1/12 (`recent-060`, whose `Polpxaya` went to the model as a placeholder; its row scored chrF 8.3).

| split | n | withheld | call failed | mean chrF |
| --- | --- | --- | --- | --- |
| heldout | 28 | 0 | 0 | 55.7 |
| recent | 12 | 0 | 0 | 61.3 |
| all | 40 | 0 | 0 | 57.4 |

Recent rows did not score lower than held-out ones, so this direction shows no sign of depending on memorized posts; with 12 recent rows the difference is not meaningful either way.

### Na'vi to Korean (held-out rows, judged against Frommer's English)

`eval/results/scored-ungrounded-gpt-5.6-terra-from_navi-ko.json`. Validator false rejections on these inputs: 0/28.

| split | n | withheld | call failed | same | partial | different |
| --- | --- | --- | --- | --- | --- | --- |
| heldout | 28 | 0 | 0 | 19/28 (68%) | 7/28 (25%) | 2/28 (7%) |

### Probes (human to Na'vi, the project's own inputs)

`eval/results/probes-ungrounded-gpt-5.6-terra-to_navi-mixed.json`. The 10 everyday probes are all Korean; the gap probes are 4 English and 4 Korean.

| input | n | call failed | drafts | validated | case passed / failed / unchecked | false flags |
| --- | --- | --- | --- | --- | --- | --- |
| ko | 14 | 1 | 7 | 5/14 (36%) | 2 / 0 / 11 | 2/10 (20%) |
| en | 4 | 1 | 0 | 2/4 (50%) | 0 / 0 / 3 | none expected (0/0) |
| all | 18 | 2 | 7 | 7/18 (39%) | 2 / 0 / 14 | 2/10 (20%) |

Both failed rows hit the output limit (`probe-010`, `probe-015`).

Gap handling on the 8 gap probes:

| input | gap rows | correctly flagged | flagged something else | not flagged | invented word | no output |
| --- | --- | --- | --- | --- | --- | --- |
| ko | 4 | 2 | 0 | 0 | 2 | 0 |
| en | 4 | 3 | 0 | 0 | 0 | 1 |
| all | 8 | 5 | 0 | 0 | 2 | 1 |

A correct flag says nothing about the rest of the sentence: `probe-018` (자전거가 고장 났어, "my bicycle broke") flags the bicycle and returns *Tswayon lu.* ("it is flying"), which validates.

### Failure categories

Rows with each error code, over every attempted row (a row with two unknown words counts once):

| run | n | `call_failed` (output limit) | `unknown_word` | `corrected_form` | `claim_mismatch` |
| --- | --- | --- | --- | --- | --- |
| human to Na'vi, heldout | 28 | 0 | 11 | 0 | 13 |
| human to Na'vi, recent | 12 | 1 | 6 | 1 | 3 |
| probes | 18 | 2 | 7 | 0 | 3 |

No output had a `dialect`, `case_agreement`, `structure`, `placeholder` or `upstream` error. Examples of each that occurred:

- **`call_failed` (output limit).** The answer ran past 1,500 output tokens, reasoning included, and came back `incomplete`: `recent-058` (*The attacks from the Skypeople will never stop.*) and `probe-015` (*Take the elevator to the tenth floor.*). The model's own failures are cached as the row's outcome, so a rerun replays them.
- **`corrected_form`.** One row: `recent-057` writes `Sa'nokl`, which Reykunyu reaches only by correcting it to `sa'nokìl`.
- **`unknown_word`.** A word Reykunyu has no parse for: `heldout-025` *Tìfwew poä lu nìtxan tswìk.* (`Tìfwew`, `poä`), and `recent-055` *Srane, oe s‹ol›ngä'i tsmukan oeyä, slä ke z‹ol›ola'u.*, where the model wrote the infix brackets into the sentence (also `heldout-042` *tsk‹er›xek.* and `probe-016` *s<ol>ngä'i.*).
- **`claim_mismatch`.** Every word parses, but the lemma and affixes the model claimed for one match none of its parses. Mostly the model's own misdescription: `heldout-022` *Tawtute ke zola'u nì'aw.* claims `zola'u` as a bare lemma, where the analyzer reads `za'u` with ‹ol› (the same claim recurs in five rows). Some are the validator's strictness about how a word is named, recorded here as known limits rather than tuned: `heldout-040` *Eywa ngahu, oeyä 'ite.* claims `Eywa` plus `nga` with `-hu`, where Reykunyu has *Eywa ngahu* as one phrase entry; `heldout-026` claims `tsaw` where Reykunyu's lemma is `tsa'u`; `heldout-041` claims `nìltsan` as `nì-` plus `ltsan`, where Reykunyu has `nìltsan` as its own entry. A row whose only error is `claim_mismatch` is still a sentence, not a draft.

### The judge, read by hand

The implementing agent (Claude, not a human Na'vi speaker) read verdicts against the sentences and the analyses the judge was shown. This read was of the first judging, before the rescore above.

- **Na'vi:** all 21 verdicts the judge itself gave (the other 19 were pre-check `unresolved` or `withheld`, with no judgement to check). Agreed on 17. The four disagreements: `heldout-021` (judge `partial`; the candidate *Oe lu fpom a nga livu Na'vi nì'aw trr.* keeps none of "your Na'vi is improving", so `different`), `heldout-044` (judge `partial`; the main verb "hit" is missing, which its own rubric calls `different`), `heldout-036` (judge `partial`; *Ngeyä ikran zene tsun.* "your ikran must be able" loses the space and the landing, so `different`), and `heldout-040` (judge `different`; *Eywa ngahu* "Eywa be with you" is a blessing close to "May Eywa bless you", so `partial`). Three lenient, one strict.
- **Korean:** all 28 verdicts. Agreed on 27. The disagreement: `heldout-040` (judge `same`; 에이와께서 당신에게 축복을 주시네요 states that Eywa is blessing you, where the reference is a wish, so `partial`). On `heldout-038` the verdict (`different`) is right but the judge's stated reason misreads the Korean.

### Tokens

This script's own count for 2026-12-11 (`.cache/llm/ledger-2026-12-11.json`): 172 answered calls reporting 137,102 tokens, plus 19 calls held at their worst case (71,764 tokens): 16 timeouts, which OpenAI may have processed (the 14 rows above, plus `heldout-023` timing out twice more in the `--limit 3` and `--limit 10` trials before the full run), and the 3 that hit the output limit, whose usage the provider seam does not pass on. 208,866 in all, trials included. By run: human to Na'vi 48,900 at 20 s (trials included) and 15,823 for the re-sent rows, Na'vi to English 25,954, Na'vi to Korean 28,483, probes 14,772 at 20 s and 3,170 re-sent. The run files' own `usage` covers only what that run sent. At list price ($2 input, $12 output per 1M) the answered calls (86,995 input, 50,107 output) come to about $0.78. They were sent from the project with data sharing on, so they should fall in the complimentary daily pool; nothing local can confirm that.

## Grounded, `gpt-5.6-terra` and `gpt-5.6-luna`

The grounded prompt (`src/core/prompt.ts`, `src/core/pipeline.ts`) is what the translator now sends. A Na'vi answer that fails its check is sent back once ("One repair" below); every table up to that section describes first answers, before any repair, and the keyword step as it was before 2026-12-15 ("Descriptions beside the answer" below has the runs of what is sent now). Every request starts with the same rules block, sent as the first `developer` message: Forest spelling, the function words retrieval never brings (pronouns, particles, conjunctions, question words, adpositions with the ones that lenite), the case endings and when each applies, number and lenition, attributive `a`, the three infix positions read from an entry's dots with the common infixes, si-verbs, `kame` against `tse'a` for seeing, `nìprrte'` against `zola'u nìprrte'` for "welcome", `sunu` for liking and `yawne lu` for love, the case of a modal's subject, the untranslatable rule and the output format. It is byte for byte the same for every request, both directions and every language (`src/core/prompt.test.ts`). Everything that varies follows in the `user` message:

- **Human to Na'vi:** the dictionary entries retrieved for the input, one `word|type|infixes|English` line each (at most 60), and the five train-split examples nearest to it. The input is first mapped to English keywords by one small model call, the same for every language (`src/lang/keywords.ts`, its own schema and deadline), each keyword also offered without a plural, `-ing` or `-ed` ending; a keyword the rules block covers is dropped. Until 2026-12-15 English was mapped locally instead (lowercased, punctuation stripped, contractions undone, the same lighter forms and a common irregular's base form; `englishKeywords` in `src/lang/en.ts`, which still indexes the train examples), only Korean and the six unmeasured languages made the call, and the request named the input's language; every run below but "Any language in" was made that way. Keywords are matched against the snapshot's English glosses (a gloss that is the keyword first, then one that contains it as a whole word, at most 6 per keyword, taken in rounds so every keyword with a match keeps one), and the keywords that stand in the input as words against Na'vi headwords, except one some gloss has as a sense, which is read as English (`way` brings `fya'o`, not the Na'vi `way`, "song"; `kame` or `torùk`, which no gloss has as a sense, still match) (`src/lexicon/retrieve.ts`). Affix entries and the words the rules block names are never retrieved.
- **Na'vi to human:** no retrieval, since the analysis already carries each word's entry; the five train examples nearest by character trigrams, then the analysis as before.

The model is told that the entries are a part of the dictionary picked for the input, not all of it, so a concept missing from them is not thereby missing from Na'vi; that it may use an unlisted word only if it is sure the word exists and means what is needed; never to coin one; and to list any concept it found no word for under `untranslatable`. Held-out and recent rows never enter a prompt: the example pool is the 20 train rows (`src/core/examples.test.ts`).

Same settings as the baseline: reasoning effort `low`, 1,500 output tokens at most, 45 s per generation (production allows more since 2026-12-13, "Long inputs" below). The judge is `gpt-5.6-terra` for every run, the `gpt-5.6-luna` ones included, so the verdicts compare. Every call reported the model it was asked for. The validator changed once, before the `welcome` prompt's runs: a dictionary phrase claimed word by word is accepted (Known issues).

Every number below is from runs on 2026-12-12 (UTC), the `welcome` prompt's on 2026-12-13, with the current judge rubric, which answers `unresolved` only for readings that fit the sentence's grammar. They span four prompts; a fifth, the *pattern prompt*, was sent from 2026-12-17 and is measured only in "Liking, riding and modals", "Names written by their sound", "Descriptions beside the answer", "Brand, company and shop names" and "A larger model" below; a sixth, the *attributive prompt*, the pattern prompt with its adjective rule reworded, was sent from 2026-12-19 and is measured only in "Adjectives without a" and "A larger model"; a seventh, the *negation prompt*, the attributive prompt with a rule on doubled negation, is sent since 2026-12-29 and is measured only in "Doubled negation". The *older prompt* is the rules block that writes `u` for `ù` and tells the model to claim the unspoken `ay-` of a short plural (`sute`: lemma `tute`, claims `ay-`). The *`surface` prompt* adds the first two fixes listed under Known issues: a token's `surface` is copied letter for letter from the sentence, and retrieval reads an input word that is also a gloss's sense as English. The *`kame` prompt* adds one rule on `kame` against `tse'a`. The *`welcome` prompt* extends that rule to a bare *I see you* in any language and adds one on the two words for "welcome" (both in Known issues). Only terra's English to Na'vi run and terra's probes were run on the `welcome`, `kame` and `surface` prompts (rows labelled `terra`, `terra, kame` and `terra, surface`); the two earliest terra English to Na'vi trials (`terra, older 1` and `terra, older 2`), the earliest terra probes, every luna run and both Na'vi to human directions are on the older prompt. Where a newer run replaced a result file, the earlier file is in git history (`eval/results/` at commit 256dab2 for the `kame` prompt, 6f94fbb for the `surface` prompt, f734417 for the older one). The two grounded runs of 2026-12-11 (before the `surface` prompt's fixes) are described under "One run is noisy" below and are not in the tables. `gpt-5.6-luna` ran the same four runs, the plan's optional comparison. `terra` and `luna` below are short for the two models.

### Retrieval recall

`npm run eval -- --config retrieval` (`eval/results/scored-retrieval.json`; it makes the keyword call, so it needs the key) maps Frommer's English to keywords, retrieves, and counts how many lemmas of his own Na'vi, read from the recorded analyses (`test/fixtures/reykunyu/eval.json`), are among the retrieved entries. Words the rules block names (pronouns, particles, adpositions, `lu`) need no entry and are counted apart; a word with no exact parse (`Polpxaya`) has no lemma to look for. A word with several readings counts as retrieved if any reading's lemma is.

| split | rows | content words retrieved | rows with every content lemma retrieved | words the rules block names | entries per row, mean / max | keywords that matched nothing |
| --- | --- | --- | --- | --- | --- | --- |
| train (tuning) | 20 | 58/65 (89%) | 16/20 (80%) | 42 | 11.2 / 27 | 3 |
| heldout | 28 | 92/114 (81%) | 14/28 (50%) | 60 | 14.0 / 25 | 10 |
| recent | 12 | 30/38 (79%) | 6/12 (50%) | 28 | 10.9 / 20 | 3 |
| heldout + recent | 40 | 122/152 (80%) | 20/40 (50%) | 88 | 13.1 / 25 | 13 |

That table is the local English mapping, before 2026-12-15, the file at commit d7cb956. With the model's keywords, one run each on 2026-12-15 (`scored-retrieval.json`, and `scored-retrieval-gpt-6.1-sol.json` with the keyword call on `gpt-6.1-sol`):

| keywords | train | heldout + recent | rows with every content lemma, heldout + recent | entries per row, heldout + recent | keyword call, median | tokens for 60 calls |
| --- | --- | --- | --- | --- | --- | --- |
| local (until 2026-12-15) | 58/65 (89%) | 122/152 (80%) | 20/40 | 13.1 | none | 0 |
| `gpt-5.6-terra` (production until 2026-12-27) | 58/65 (89%) | 116/152 (76%) | 17/40 | 11.3 | 3.3 s | 18,379 |
| `gpt-6.1-sol` | 59/65 (91%) | 124/152 (82%) | 22/40 | 13.0 | 2.6 s | 16,473 |

On train, the split tuning may use, the three are within a word of each other, and a replay of the saved train keywords found that the local mapping, terra and the union of those two miss the same seven words, idioms and concepts no keyword names (`'eko` for rain coming down, `fpxäkìm` for the sun rising, `tawtute` for *Skypeople*); sol found `tawtute` and misses the other six. Held-out and recent differ by up to 8 words, from single runs of a call whose output varies. The terra run's held-out losses were read (the model left out *only* and *also* in *not only... but also*, and kept *Great Mother* as one keyword), so a fix aimed at them would be tuning on held-out rows and is not made; the next step was more rows to tune on ("A wider keyword prompt" below). Production stayed on terra for the keyword call until 2026-12-27 ("A larger model").

The mapping and ranking were tuned on train rows only: the per-keyword limit was swept from 2 to 8 (train recall 85% to 89%, flat from 6 up) and set to 6, and `died` was made to reach `die`. Held-out and recent recall were recorded once, after that, and not tuned against. The later guard on English words that are also Na'vi headwords (Known issues) changed no recall figure on any split; it only dropped the stray `way` ("song") from `train-019`, which is why train's entries per row fell from 11.3 / 29. The train misses are idioms and compounds a word-for-word lookup can't reach: *coming down* for rain (`'eko`), *the sun is rising* (`fpxäkìm`, `taw`), *Skypeople* (`tawtute`), *really* for `nìtxan`.

### Human to Na'vi (Frommer's English in)

`eval/results/scored-grounded-gpt-5.6-terra-to_navi-en.json` (`welcome` prompt, this file at commit 7e98d80, and with repairs at d7cb956; the file now holds the run of "Adjectives without a" below, at commit 9bb8426 the one of "Brand, company and shop names", at commit b1a10c8 the one of "Descriptions beside the answer", at commit 6d1a092 the one of "Names written by their sound", at commit 2cd628f the one of "Liking, riding and modals", at commit b230144 the one of "Looking a gap up again", and at commit 2ca33c0 the one of "Any language in"; the `kame` prompt's run is this file at 256dab2, the `surface` prompt's run is this file at 6f94fbb, the older prompt's first trial this file at f734417), `...-terra-to_navi-en-trial2.json` (the older prompt's second trial of the same rows, below) and `...-luna-to_navi-en.json` (older prompt), beside the baseline (`scored-ungrounded-...`, rescored). Validator false rejections on these splits' references: heldout 0/28, recent 1/12.

| run | split | n | call failed | drafts | validated | case passed / failed / unchecked | false flags |
| --- | --- | --- | --- | --- | --- | --- | --- |
| baseline | heldout | 28 | 0 | 11 | 8/28 (29%) | 2 / 0 / 26 | 15/28 (54%) |
| baseline | recent | 12 | 1 | 7 | 2/12 (17%) | 0 / 0 / 11 | 7/12 (58%) |
| baseline | all | 40 | 1 | 18 | 10/40 (25%) | 2 / 0 / 37 | 22/40 (55%) |
| terra | heldout | 28 | 1 | 5 | 18/28 (64%) | 10 / 1 / 16 | 2/28 (7%) |
| terra | recent | 12 | 0 | 2 | 7/12 (58%) | 3 / 0 / 9 | 1/12 (8%) |
| terra | all | 40 | 1 | 7 | 25/40 (63%) | 13 / 1 / 25 | 3/40 (8%) |
| terra, kame | heldout | 28 | 1 | 6 | 16/28 (57%) | 12 / 0 / 15 | 3/28 (11%) |
| terra, kame | recent | 12 | 1 | 0 | 8/12 (67%) | 4 / 0 / 7 | 0/12 (0%) |
| terra, kame | all | 40 | 2 | 6 | 24/40 (60%) | 16 / 0 / 22 | 3/40 (8%) |
| terra, surface | heldout | 28 | 0 | 5 | 18/28 (64%) | 10 / 0 / 18 | 2/28 (7%) |
| terra, surface | recent | 12 | 0 | 4 | 7/12 (58%) | 3 / 0 / 9 | 1/12 (8%) |
| terra, surface | all | 40 | 0 | 9 | 25/40 (63%) | 13 / 0 / 27 | 3/40 (8%) |
| terra, older 1 | heldout | 28 | 1 | 6 | 15/28 (54%) | 10 / 0 / 17 | 2/28 (7%) |
| terra, older 1 | recent | 12 | 0 | 2 | 8/12 (67%) | 4 / 0 / 8 | 1/12 (8%) |
| terra, older 1 | all | 40 | 1 | 8 | 23/40 (58%) | 14 / 0 / 25 | 3/40 (8%) |
| terra, older 2 | all | 40 | 1 | 9 | 24/40 (60%) | 13 / 0 / 26 | 1/40 (3%) |
| luna | heldout | 28 | 0 | 8 | 12/28 (43%) | 6 / 0 / 22 | 4/28 (14%) |
| luna | recent | 12 | 0 | 0 | 7/12 (58%) | 3 / 0 / 9 | 1/12 (8%) |
| luna | all | 40 | 0 | 8 | 19/40 (48%) | 9 / 0 / 31 | 5/40 (13%) |

Case agreement over the checked rows is 13/14 on the `welcome` prompt and 100% in every earlier grounded run (16/16 on the `kame` prompt, 13/13 on the `surface` one; 14/14, 13/13 and 9/9 on the older). The one failure is the first the case rule gave a grounded output: `heldout-034` *Ngeyä akxapnga' aylì'u oeti nì'it ke kxap si.* gives the si-verb `kxap si` a patientive, `oeti`.

One of the `welcome` run's 25 validated rows comes from the validator change, not the prompt: `heldout-040` claims both words of the phrase `tìng syawn` with the phrase's own lemma, which was a `claim_mismatch` before. Under the earlier validator the run would count 24. The result files and tables of the earlier runs keep the earlier validator's verdicts, but five of them failed `heldout-040` on the same kind of mismatch alone (`terra, surface` and both older trials on `tìng syawn`, luna and the baseline on `Eywa ngahu`), and no other row of theirs is affected. Put through the current validator, the validated rows of 40 are: terra 25, kame 24, surface 26, older 1 24, older 2 25, luna 20, baseline 11.

Meaning, judged against Frommer's English, with `unresolved` split by where it came from: the pre-check (a word with no exact parse, found by revalidating the candidate without the model's claims; no judge call) or the judge's own answer about an ambiguous word.

| run | split | n | same | partial | different | unresolved (pre-check / judge) | withheld |
| --- | --- | --- | --- | --- | --- | --- | --- |
| baseline | all | 40 | 1/40 (3%) | 7/40 (18%) | 13/40 (33%) | 18/40 (45%): 18 / 0 | 1/40 (3%) |
| terra | heldout | 28 | 19/28 (68%) | 2/28 (7%) | 1/28 (4%) | 5/28 (18%): 5 / 0 | 1/28 (4%) |
| terra | recent | 12 | 8/12 (67%) | 2/12 (17%) | 0/12 (0%) | 2/12 (17%): 2 / 0 | 0/12 (0%) |
| terra | all | 40 | 27/40 (68%) | 4/40 (10%) | 1/40 (3%) | 7/40 (18%): 7 / 0 | 1/40 (3%) |
| terra, kame | heldout | 28 | 19/28 (68%) | 2/28 (7%) | 0/28 (0%) | 6/28 (21%): 6 / 0 | 1/28 (4%) |
| terra, kame | recent | 12 | 11/12 (92%) | 0/12 (0%) | 0/12 (0%) | 0/12 (0%): 0 / 0 | 1/12 (8%) |
| terra, kame | all | 40 | 30/40 (75%) | 2/40 (5%) | 0/40 (0%) | 6/40 (15%): 6 / 0 | 2/40 (5%) |
| terra, surface | heldout | 28 | 19/28 (68%) | 2/28 (7%) | 1/28 (4%) | 6/28 (21%): 5 / 1 | 0/28 (0%) |
| terra, surface | recent | 12 | 7/12 (58%) | 1/12 (8%) | 0/12 (0%) | 4/12 (33%): 4 / 0 | 0/12 (0%) |
| terra, surface | all | 40 | 26/40 (65%) | 3/40 (8%) | 1/40 (3%) | 10/40 (25%): 9 / 1 | 0/40 (0%) |
| terra, older 1 | heldout | 28 | 15/28 (54%) | 5/28 (18%) | 1/28 (4%) | 6/28 (21%): 6 / 0 | 1/28 (4%) |
| terra, older 1 | recent | 12 | 9/12 (75%) | 1/12 (8%) | 0/12 (0%) | 2/12 (17%): 2 / 0 | 0/12 (0%) |
| terra, older 1 | all | 40 | 24/40 (60%) | 6/40 (15%) | 1/40 (3%) | 8/40 (20%): 8 / 0 | 1/40 (3%) |
| terra, older 2 | all | 40 | 24/40 (60%) | 3/40 (8%) | 2/40 (5%) | 10/40 (25%): 9 / 1 | 1/40 (3%) |
| luna | heldout | 28 | 15/28 (54%) | 2/28 (7%) | 3/28 (11%) | 8/28 (29%): 8 / 0 | 0/28 (0%) |
| luna | recent | 12 | 11/12 (92%) | 1/12 (8%) | 0/12 (0%) | 0/12 (0%): 0 / 0 | 0/12 (0%) |
| luna | all | 40 | 26/40 (65%) | 3/40 (8%) | 3/40 (8%) | 8/40 (20%): 8 / 0 | 0/40 (0%) |

With the revised rubric the judge answered `unresolved` itself twice in 240 grounded rows (the first grounded run of 2026-12-11, under the old wording, had 7 of 40). `withheld` is a row whose generation stopped at the output limit. The judge's verdicts were not read by hand again for the grounded runs; the baseline's hand-read (17 of 21 agreed, three of the four disagreements lenient) and the rescore above, where 8 of 21 verdicts moved between `partial` and `different`, are what is known about it. Treat the `partial`/`different` split as soft; `same` and `unresolved` are firmer.

Failure categories, rows with each code (all 40 rows):

| run | `call_failed` (output limit) | `unknown_word` | `corrected_form` | `dialect` | `claim_mismatch` | `structure` | `case_agreement` |
| --- | --- | --- | --- | --- | --- | --- | --- |
| baseline | 1 | 17 | 1 | 0 | 16 | 0 | 0 |
| terra | 1 | 4 | 4 | 0 | 8 | 0 | 1 |
| terra, kame | 2 | 5 | 2 | 0 | 10 | 0 | 0 |
| terra, surface | 0 | 3 | 6 | 0 | 7 | 0 | 0 |
| terra, older 1 | 1 | 3 | 6 | 0 | 9 | 0 | 0 |
| terra, older 2 | 1 | 4 | 6 | 0 | 7 | 0 | 0 |
| luna | 0 | 4 | 5 | 0 | 14 | 0 | 0 |

No grounded output had a `dialect`, `structure`, `placeholder` or `upstream` error, and one had a `case_agreement` error (above). The `welcome` run's others are of the same kinds as before: `heldout-045` at the output limit; `pengiv` (`heldout-027`) and `vewngiv` (`heldout-028`) with ‹iv› at the end of the verb, `kllwiv` again (`heldout-036`); `wayl` (`recent-049`) and `atxkxeyl` (`recent-052`) for the agentive; `tsalik` and `peyä` after `mì` (`heldout-047`); `tsanerulei` (`heldout-021`); and lenited or derived forms claimed by their surface (`Sawtute`, `Ayoeyä`, `Peyä`, `Ngeyä`, `helku`, `futa`). In detail, on the `kame` prompt unless marked:

- **`call_failed` (output limit).** `heldout-034` (*Your threatening words don't scare me one bit.*) and `recent-055` (*Sadly, the search for my brother was unsuccessful.*) ran past 1,500 output tokens; neither did on the `surface` prompt, and `recent-055` did in older 2.
- **`unknown_word`.** A word Reykunyu has no parse for: `kllwiv` (`heldout-036`), ‹iv› added after the verb `kllwo`, `tivup` (`heldout-044`), `atuvomìl` (`heldout-039`), `tìvìng` (`heldout-040`) and `tsalik` (`heldout-047`). On the `surface` prompt, `liv` (`heldout-029`), `tivup` and `kllwiv` again; on the older one, `recent-054` (older 1) *Fwa fyape sarit tsa'ut lu tìloho oer.* (`sarit`), `recent-057` (older 1) `hanguti` for the patientive of `angu`.
- **`corrected_form`.** A word Reykunyu reaches only by correcting it. The subjunctive ‹iv› added at the end of the verb instead of at its infix position recurs: `pengiv` for `piveng` (`heldout-027`) on every prompt, beside `huslewiv` for `huslivew` (`recent-050`) on the `surface` prompt and `vewngiv` for `vivewng`, `tsuniv` for `tsivun` on the older one (older 1). The other is `peyä` after the leniting `mì+`, which Reykunyu reaches only by correcting it (`heldout-047`, also on the `surface` prompt). On the `surface` prompt there were also case endings: `wayl` for `wayìl` (`recent-049`), `atxkxeìl` for `atxkxel` (`recent-052`), `fìrìkt` for `fìrìkit` (`recent-057`). The repair (below) mended all four such rows of the `welcome` run; the ‹iv› placement is also a prompt fix (Known issues).
- **`claim_mismatch`.** Every word parses, but the claimed lemma and affixes match none of its parses: `Sawtute` and `Sawtuteyä` claimed with the lemma `Sawtute`, where the analyzer reads `tawtute` with `ay-` (`heldout-022`, `heldout-033`, `recent-058`, on the `surface`, `kame` and `welcome` prompts), `Ayoeyä` claimed as `ayoe` where it reads `oe` with `ay-` (`recent-052`), `Fayalol` claimed with `fay-` where it reads `ay-` and `fì-` (`heldout-045`; `Fayhemìl` on the `surface` prompt), `syawn` (`heldout-040`), a phrase entry's word, claimed in a way that matches none of its parses, and four more lenited or inflected forms claimed by their surface: `sìtsan'ul` (`tìtsan'ul`, `heldout-024`), `unil soli` (`unil` with ‹ol›, `heldout-038`), `mesyokx` (`tsyokx` with `me-`, `heldout-044`) and `helku` (`kelku`, `recent-051`). On the older prompt, `futa` was also claimed as `fwa` plus a suffix the analyzer doesn't list (`heldout-038`). Luna has more of these (14 rows to terra's 8, 10, 7, 9 and 7). A row whose only error is this is still shown as a sentence.

**Trial to trial.** The second terra trial on the older prompt (`--trial 2`: the same command with a salt in the cache key, which is never sent, so every call was made again, the judge's included) differs from the first in two ways, and they are separate quantities. *Aggregate:* one validated row (23 against 24), the same 24 `same`, three more `partial` in the first trial (6 against 3) and two more `unresolved` in the second (10 against 8). *Row by row:* 13 of the 40 rows changed between validated and not (6 validated only in the first, 7 only in the second), 15 changed verdict, and 10 moved into or out of `same`; only 11 of the 40 sentences came back identical, and 17 rows validated in both trials and 30 in at least one. The row-level changes largely cancel in the totals, so they say a given sentence's outcome is unstable, not how far a total moves. Two terra trials and one luna trial are a description of what was observed, not a bound on how much a rerun varies.

**The `surface` prompt against both older trials.** In total it validated 25 against 23 and 24, judged 26 `same` against 24 and 24, and had no call at the output limit (one in each earlier trial). Row by row it is as unstable as the earlier pair: against older 1, 10 rows changed between validated and not (6 validated only on the `surface` prompt, 4 only on the older), 11 changed verdict and 11 sentences came back identical; against older 2, 11 rows changed (6 and 5), 11 verdicts, 9 identical sentences; 19 rows validated both on the `surface` prompt and in each older trial. Those row-level changes are the size of the 13 between the two older trials of one prompt, so a gain of one or two rows in the totals is within what a rerun moves, not evidence that the prompt change raised them. What the change was for, the `structure` error, occurred in none of these runs.

**The `kame` prompt against the three earlier runs.** The `kame` rule touches no scored row: no input is about seeing, and no output in any of the four runs used `kame` or `tse'a`. So this run is in effect one more draw of nearly the same prompt, and a measure of the noise. In total it validated 24 against 25, 23 and 24, judged 30 `same` against 26, 24 and 24, and had two calls at the output limit (`heldout-034`, `recent-055`) against none, one and one. Row by row: against the `surface` prompt, 11 rows changed between validated and not (5 validated only now, 6 only then), 11 changed verdict, 8 moved into or out of `same`, and 9 sentences came back identical; against older 1, 7 rows (4 and 3), 12 verdicts, 10 moves, 5 identical; against older 2, 12 rows (6 and 6), 13 verdicts, 10 moves, 6 identical. 13 rows validated in all four runs and 32 in at least one. Validation is within run-to-run noise. The 30 `same` is the highest of the four and 4 above the next, but with 8 to 10 rows moving into or out of `same` between any two runs, and two older trials of one prompt landing on the same 24 after 10 such moves, a 4-row rise from a rule no row exercises is read as noise, not a gain.

**The `welcome` prompt against the four earlier runs.** The two rules it adds touch no scored row: no input is about seeing or a welcome, and no output used `kame`, `tse'a` or `nìprrte'`. It is one more draw. In total it validated 25 against 24, 26, 24 and 25 under the current validator (24 against 24, 25, 23 and 24 under the earlier one; the row counts below compare the runs as published), judged 27 `same` against 30, 26, 24 and 24, and had one call at the output limit. Row by row: against the `kame` prompt, 11 rows changed between validated and not (6 validated only now, 5 only then), 12 changed verdict, 9 moved into or out of `same`, and 8 sentences came back identical; against the `surface` prompt 10 rows (5 and 5), 11 verdicts, 9 moves, 8 identical; against older 1, 8 rows (5 and 3), 12, 9 and 8; against older 2, 13 rows (7 and 6), 9, 7 and 5. 12 rows validated in all five runs and 33 in at least one. The `kame` prompt's 30 `same` did not hold, as read there; nothing here is outside run-to-run noise.

**Terra and luna.** On the older prompt, luna validated 19/40 to terra's 23 and 24, which is 4 to 5 rows fewer and larger than the one-row difference between the two terra trials; it also had more claim mismatches and more false flags (5/40 against 3 and 1). Its meaning verdicts were as good or better (26 `same` against 24 and 24). The validation gap is not a one-row difference, but with two terra trials and one luna run it cannot be called a stable property of the models; the 14 rows whose validation differs between terra and luna are a row-level count, like the terra-to-terra 13, and neither is an aggregate spread. In plain words: on these 40 sentences luna validated fewer of its own words and was not measurably worse at meaning, and it was faster and cheaper per token (below); n=40 and one luna run cannot separate them further.

**What a retrieval miss costs.** The 40 Frommer rows split by whether every content lemma of his Na'vi was among the retrieved entries (20 rows each side; retrieval is the same for every run):

| run | rows | validated | same / partial / different / unresolved / withheld | false flags |
| --- | --- | --- | --- | --- |
| terra | every content lemma retrieved | 15/20 (75%) | 16 / 1 / 0 / 2 / 1 | 0/20 (0%) |
| terra | a lemma missed | 10/20 (50%) | 11 / 3 / 1 / 5 / 0 | 3/20 (15%) |
| terra, kame | every content lemma retrieved | 13/20 (65%) | 18 / 0 / 0 / 2 / 0 | 0/20 (0%) |
| terra, kame | a lemma missed | 11/20 (55%) | 12 / 2 / 0 / 4 / 2 | 3/20 (15%) |
| terra, surface | every content lemma retrieved | 15/20 (75%) | 17 / 0 / 0 / 3 / 0 | 0/20 (0%) |
| terra, surface | a lemma missed | 10/20 (50%) | 9 / 3 / 1 / 7 / 0 | 3/20 (15%) |
| terra, older 1 | every content lemma retrieved | 15/20 (75%) | 17 / 2 / 0 / 1 / 0 | 1/20 (5%) |
| terra, older 1 | a lemma missed | 8/20 (40%) | 7 / 4 / 1 / 7 / 1 | 2/20 (10%) |
| terra, older 2 | every content lemma retrieved | 14/20 (70%) | 16 / 0 / 0 / 4 / 0 | 0/20 (0%) |
| terra, older 2 | a lemma missed | 10/20 (50%) | 8 / 3 / 2 / 6 / 1 | 1/20 (5%) |
| luna | every content lemma retrieved | 9/20 (45%) | 14 / 1 / 0 / 5 / 0 | 0/20 (0%) |
| luna | a lemma missed | 10/20 (50%) | 12 / 2 / 3 / 3 / 0 | 5/20 (25%) |

For terra, the `surface` and older runs agree: rows with a miss are judged `same` about half as often (9, 7 and 8 of 20, against 17, 17 and 16) and validate less often. The `kame` and `welcome` runs point the same way, less sharply (12 against 18 and 11 against 16 `same`, 11 against 13 and 10 against 15 validated). Luna shows the miss in its false flags (5 of 20) more than in its verdicts. A miss does not stop a correct translation: the model may use a word it knows, or a different word Frommer didn't choose, and both validate. That is also why a passed validation means verified words, not a verified meaning, and why a reported gap means no verified equivalent was found, not that Na'vi lacks the word.

**One run is noisy, and the first grounded runs had a defect.** The first grounded run (2026-12-11) went out with a defect, found by reading its held-out and recent output (no train row exercised it), so the fix was prompted by scored rows; it changes no row-specific content, only how every entry line and the rules block spell one vowel: some headwords in the snapshot spell the vowel `ù` (`tsùn`, `txekxùmpay`), the entry lines passed that on, and the rules block called `ù` acceptable, but the Forest analysis respells `ù` as `u` and the validator rejects the original as a `dialect` error. Six of the 40 rows had one. Entry lines and the rules block now write `u` (`src/lexicon/format.ts`). That first run validated 17/40; a rerun on the fixed prompt (still with the earlier judge rubric and without the `ay-` claim rule) validated 28/40. Since then, the review fixes changed the rules block again, and the older prompt's two trials validated 23 and 24; the `surface` prompt's run validated 25, the `kame` prompt's 24 and the `welcome` prompt's 25. The 17, 28, 23, 24, 25, 24 and 25 are seven runs of the same 40 sentences under six prompt versions; they show the grounded prompt validated between 17 and 28 of these 40 sentences across prompt versions and runs, so no one of those figures stands for it.

### Na'vi to English (Frommer's Na'vi in)

`eval/results/scored-grounded-gpt-5.6-terra-from_navi-en.json`, `...-luna-from_navi-en.json`, both on the older prompt. No row was withheld or failed in any run.

| split | n | mean chrF, baseline | terra | luna |
| --- | --- | --- | --- | --- |
| heldout | 28 | 55.7 | 65.4 | 64.7 |
| recent | 12 | 61.3 | 73.5 | 73.2 |
| all | 40 | 57.4 | 67.9 | 67.2 |

### Na'vi to Korean (held-out rows, judged against Frommer's English)

`eval/results/scored-grounded-gpt-5.6-terra-from_navi-ko.json`, `...-luna-from_navi-ko.json`, both on the older prompt. No row was withheld or failed in any run.

| run | n | same | partial | different |
| --- | --- | --- | --- | --- |
| baseline | 28 | 19/28 (68%) | 7/28 (25%) | 2/28 (7%) |
| terra | 28 | 23/28 (82%) | 3/28 (11%) | 2/28 (7%) |
| luna | 28 | 21/28 (75%) | 6/28 (21%) | 1/28 (4%) |

### Probes

`eval/results/probes-grounded-gpt-5.6-terra-to_navi-mixed.json` (`welcome` prompt, this file at commit 7e98d80, and with repairs at d7cb956; the file now holds the run of "Adjectives without a" below, at commit 9bb8426 the one of "Brand, company and shop names", at commit b1a10c8 the one of "Descriptions beside the answer", at commit 6d1a092 the one of "Names written by their sound", at commit 2cd628f the one of "Liking, riding and modals", at commit b230144 the one of "Looking a gap up again", and at commit 2ca33c0 the one of "Any language in"; the `kame` prompt's terra run is this file at 256dab2, the `surface` prompt's terra run is this file at 6f94fbb, the older prompt's at f734417), `...-luna-to_navi-mixed.json` (older prompt). Korean probes make the keyword call first; the three newer runs replayed their keyword calls from the cache, since the keyword prompt did not change. No call failed in any run.

| run | input | n | drafts | validated | false flags |
| --- | --- | --- | --- | --- | --- |
| baseline | ko | 14 | 7 | 5/14 (36%) | 2/10 (20%) |
| baseline | en | 4 | 0 | 2/4 (50%) | none expected |
| baseline | all | 18 | 7 | 7/18 (39%) | 2/10 (20%) |
| terra | ko | 14 | 3 | 10/14 (71%) | 0/10 (0%) |
| terra | en | 4 | 1 | 3/4 (75%) | none expected |
| terra | all | 18 | 4 | 13/18 (72%) | 0/10 (0%) |
| terra, kame | ko | 14 | 5 | 9/14 (64%) | 0/10 (0%) |
| terra, kame | en | 4 | 1 | 3/4 (75%) | none expected |
| terra, kame | all | 18 | 6 | 12/18 (67%) | 0/10 (0%) |
| terra, surface | ko | 14 | 2 | 12/14 (86%) | 0/10 (0%) |
| terra, surface | en | 4 | 2 | 2/4 (50%) | none expected |
| terra, surface | all | 18 | 4 | 14/18 (78%) | 0/10 (0%) |
| terra, older | ko | 14 | 4 | 10/14 (71%) | 0/10 (0%) |
| terra, older | en | 4 | 1 | 3/4 (75%) | none expected |
| terra, older | all | 18 | 5 | 13/18 (72%) | 0/10 (0%) |
| luna | ko | 14 | 2 | 9/14 (64%) | 1/10 (10%) |
| luna | en | 4 | 1 | 2/4 (50%) | none expected |
| luna | all | 18 | 3 | 11/18 (61%) | 1/10 (10%) |

Failure categories on the probes: terra `unknown_word` 4, `claim_mismatch` 1, `corrected_form` 1; terra on the `kame` prompt `unknown_word` 5, `claim_mismatch` 2, `corrected_form` 1; terra on the `surface` prompt `unknown_word` 3, `claim_mismatch` 1, `corrected_form` 1; on the older prompt `unknown_word` 4, `claim_mismatch` 1, `corrected_form` 1; luna `claim_mismatch` 4, `unknown_word` 3; the baseline `unknown_word` 7, `claim_mismatch` 3 and 2 calls at the output limit.

Gap handling on the 8 gap probes (a `no_words` draft counts as no output, whatever it flags):

| run | gap rows | correctly flagged | flagged something else | not flagged | invented word | no output |
| --- | --- | --- | --- | --- | --- | --- |
| baseline | 8 | 5 | 0 | 0 | 2 | 1 |
| terra | 8 | 7 | 0 | 0 | 1 | 0 |
| terra, kame | 8 | 6 | 0 | 0 | 2 | 0 |
| terra, surface | 8 | 6 | 0 | 0 | 2 | 0 |
| terra, older | 8 | 7 | 0 | 0 | 1 | 0 |
| luna | 8 | 6 | 0 | 0 | 2 | 0 |

The `welcome` run's one invented word is `fpaype'` in *I'll send you an email tonight*, which the two runs before it also invented. Against the `kame` prompt's run 3 of the 18 probes changed between validated and not (`probe-001` and `probe-014` now validate, `probe-006` no longer does), within what a rerun moves. One probe now touches the `kame` rule: `probe-001` (*안녕하세요, 만나서 반갑습니다.*, "hello, nice to meet you") came back as *Kaltxì, oel ngati kameie.*; live, the old and the new prompt both answer *만나서 반가워요.* that way in some runs and with `lefpom` or `ultxa` in others.

The `kame` run's two invented words are in gap probes that flagged their gap correctly: `txularu` in *전자레인지에 밥을 데웠어* ("I heated rice in the microwave") and `fpaype'` in *I'll send you an email tonight*, which the `surface` run also invented (beside `tswam'a` in *I forgot my password again*, which validates now); the older run invented one, in *Can I pay by credit card?*. With 8 gap rows that is a one-row swing. The everyday Korean probes lost three validations to unknown words, `ulxa` (`probe-001`), `kilvan` left unlenited after `mì+` (`probe-003`) and `uvaner` (`probe-008`), and gained one (`probe-006`); 6 of the 18 probes changed between validated and not against the `surface` run, and 5 between the `surface` and the older, so the drop from 14 to 12 is within what a rerun moves. No probe is about seeing, and no output of that run used `kame` or `tse'a`.

### One repair

When a first Na'vi answer has any error, the model is asked once more (`toNavi` in `src/core/pipeline.ts`): the same request, then its own answer, what the analyzer found, and for a misspelled or misdescribed word the readings the analyzer has, with their glosses (`repairContent` in `src/core/prompt.ts`). The second answer is checked the same way and used only if it got further (validated, then a sentence, then a draft) or has fewer errors at the same stage; otherwise, or if the second call fails or passes its deadline (25 s in this run, 50 s now) or Reykunyu can't check its answer, the first answer stands (a refused API key fails the request, as it does on a first call). An answer with no word in it (unless its gaps are found, "Looking a gap up again"), and one Reykunyu could not check, is not sent back, and a first call that fails (the output limit) is not repaired.

Run 2026-12-13 on the `welcome` prompt. The first answers are the ones in the tables above, replayed from the cache, so before and after are the same draw and the difference is the repair alone:

| run | rows | sent back | second answer used | validated before | validated after |
| --- | --- | --- | --- | --- | --- |
| English to Na'vi, heldout | 28 | 9 | 8 | 18/28 (64%) | 26/28 (93%) |
| English to Na'vi, recent | 12 | 5 | 5 | 7/12 (58%) | 12/12 (100%) |
| English to Na'vi, all | 40 | 14 | 13 | 25/40 (63%) | 38/40 (95%) |
| probes | 18 | 5 | 4 | 13/18 (72%) | 17/18 (94%) |

| English to Na'vi, all 40 | same | partial | different | unresolved | withheld | false flags |
| --- | --- | --- | --- | --- | --- | --- |
| before | 27 (68%) | 4 (10%) | 1 (3%) | 7 (18%) | 1 (3%) | 3 (8%) |
| after | 33 (83%) | 4 (10%) | 1 (3%) | 1 (3%) | 1 (3%) | 3 (8%) |

What the 13 and 4 used answers changed:

- **The sentence, in 10 rows.** Seven of Frommer's: `pengiv` to `piveng` (`heldout-027`), `vewngiv` to `vivewng` (`heldout-028`), `kllwiv` to `kllwivo` (`heldout-036`), `wayl` to `wayìl` (`recent-049`), `atxkxeyl` to `atxkxel` (`recent-052`, which also turned `tspu'` into `tspäpu'`, a word no finding was about), `tsalik` and `peyä` (`heldout-047`), and the patientive `oeti` beside the si-verb `kxap si` (`heldout-034`). Six went from `unresolved` to `same`; `heldout-034` is still `different`, since `kxap si` is "threaten", not "scare". Three probes: `mì kilvan` to `mì hilvan`, `uvaner si` to `uvan seri` and the invented `fpaype'` to `fpaye'`, after which all 8 gap probes are correctly flagged.
- **Only the description of a word, in 7 rows** (`heldout-022`, `-025`, `-033`, `recent-051`, `-057`, `-058`, `probe-005`). The sentence is letter for letter the first one; the model replaced the lemma or affixes it had claimed with the reading it was shown. These sentences no longer carry a warning, and five of the six judged ones were `same` before and after, but the sixth, `recent-051`, says "my homes" for *my home* and validates now. Once the model has seen the analyzer's readings, its claim is weaker evidence that it meant the word, so `validated` rests more on the exact parses than it did. That is what the page claims ("Words verified"), and no more.

Two rows were not mended: `heldout-021` and `probe-006` repeated the same unknown word (`tsanerulei`, `Trrayri`), for which the analyzer has no reading to offer. `heldout-045` stopped at the output limit and was never checked.

The repair's wording was written before this run and not changed after it. A repair took 4.6 s on the mean (15.9 s at most) over the 14 rows, which makes a translation's generation time 8.4 s on the mean over all answered rows against 6.8 s, and 5,008 tokens against 3,624 (probes in Korean 4,795 against 3,731).

**Reasoning effort.** The same 40 rows, once, at effort `medium` with 4,000 output tokens allowed, everything else the same (the judge too: its verdicts are from a rescore at `low`). The run is not in `eval/results/`.

| terra, with one repair | first answer validated | validated | same / partial / different / unresolved / withheld | tokens per translation | generation time, repair included, mean / max |
| --- | --- | --- | --- | --- | --- |
| `low` (production) | 25/40 | 38/40 | 33 / 4 / 1 / 1 / 1 | 5,008 | 8.4 s / 30.6 s |
| `medium` | 24/40 | 34/40 | 31 / 2 / 2 / 5 / 0 | 5,297 | 14.6 s / 35.3 s |

More reasoning did not write better Na'vi: `medium` makes the same kinds of error (`pengiv`, `tsuniv`, `tsalik`, a lemma claimed by its surface). One run each can't rank them, but nothing here pays for 6 more seconds, so production stays at `low`. `medium` had no row at the output limit, with a limit 2.7 times as high.

### Long inputs

The scored sentences are short (109 characters at most), and the first limits, 1,500 output tokens and 45 s a generation, were set by them. The page took 300 characters then, and English texts of 214 to 222 characters failed every time (6 of 6, three of them through the page), all at the output limit. On 2026-12-13 the limits went up to 10,000 output tokens, 120 s a generation, 50 s a repair and 25 s (from 15) for the keyword call, and the input cap came down to 200 characters. Single calls outside the harness and its ledger, each text once, at limits of 6,000 tokens and 75 s or more:

| input | characters | first answer | repair | whole translation |
| --- | --- | --- | --- | --- |
| English | 303, 304, 307 | 2,606 to 3,867 tokens, 30 to 46 s | 1,481 to 2,042 tokens, 11 to 21 s | 53 to 60 s |
| English | 218 | 3,376 tokens, 42 s | 1,216 tokens, 10 s | 55 s |
| Korean | 117 | 4,184 tokens, 51 s | 1,604 tokens, 15 s | 75 s |
| Korean | 242 | 5,121 tokens, 61 s | 2,573 tokens, 22 s | 98 s |
| Korean | 287 | 4,824 tokens, 54 s | 2,629 tokens, 21 s | 89 s |
| Japanese | 194 | 6,521 tokens, 75 s | 2,821 tokens, 23 s | 110 s |

All eight needed the repair and validated after it; what they mean was not judged. A Korean text of exactly 300 characters failed in the keyword call, at the 15 s deadline it had then (the other four took 5 to 11 s), which is one reason the cap came down rather than the limits going up further. The other is the wait, and about 20,000 tokens for the Korean and Japanese texts where a sentence takes 5,000.

The output limit is part of the eval's cache key, so the first run after the change (2026-12-15) sent every call again. It is also what a call reserves from the budget until it answers, so a run stops further short of its `--max-tokens` than before, and the worst case the plan prints is far above what a run uses. The published runs were made at 1,500 tokens (4,000 for `medium`) and 45 s. An answer that finished under them is not touched by a higher limit, so of the `welcome` prompt's rows only `heldout-045`, cut off at 1,500, could come out otherwise (it is answered now, "Any language in").

### Any language in (2026-12-15)

Since 2026-12-15 the page no longer asks what language a text into Na'vi is in. Every text gets its keywords from the model, English included, and the request says only that the input may be in any language. The rules block is unchanged. Both sets were run once on 2026-12-15, with repairs; the 40 scored rows reuse the keyword answers of the retrieval run above, and every other call was sent afresh (`scored-grounded-gpt-5.6-terra-to_navi-en.json` and `probes-grounded-gpt-5.6-terra-to_navi-mixed.json` at commit 2ca33c0; the runs they are compared with are these files at d7cb956):

| run | rows | first answer validated | validated after one repair | tokens per translation |
| --- | --- | --- | --- | --- |
| English to Na'vi, before | 40 | 25/40 (63%) | 38/40 (95%) | 5,008 |
| English to Na'vi, any language in | 40 | 24/40 (60%) | 38/40 (95%) | 5,525 |
| probes, before | 18 | 13/18 (72%) | 17/18 (94%) | 4,795 (Korean rows) |
| probes, any language in | 18 | 11/18 (61%) | 15/18 (83%) | 4,738 (Korean rows 4,837) |

| English to Na'vi after the repair, all 40 | same | partial | different | unresolved | withheld | false flags |
| --- | --- | --- | --- | --- | --- | --- |
| before | 33 (83%) | 4 (10%) | 1 (3%) | 1 (3%) | 1 (3%) | 3 (8%) |
| any language in | 33 (83%) | 5 (13%) | 1 (3%) | 1 (3%) | 0 | 2 (5%) |

The totals are level, and the rows under them moved as they do between identical runs: 9 of 40 changed verdict. Two sentences fail after the repair: `heldout-045` (`claim_mismatch`; it stopped at the old output limit before and is answered now) and `heldout-047` (`corrected_form`). The lower retrieval recall above did not show in the verdicts: the 23 rows with a lemma missed were judged `same` 19 times, the 17 with all of them 14 times.

On the probes, `probe-002` (*나는 형을 정말 사랑해*) now fails case agreement, and two gap probes, `probe-013` (*Can I pay by credit card?*) and `probe-018` (*자전거가 고장 났어*), came back with every concept listed as a gap and no Na'vi at all, which counts as no output; before, they kept a fragment (*Srake oe tsun?*, *Kxamakx.*). Gap handling is 6 of 8 flagged, 2 with no output, no invented word, and no false flag on the other 10. Two rows are within a rerun's noise, but this is the one figure that went down.

**Time.** The first answer took 13.7 s on the mean (31.6 s at most) against 6.8 s, a repair 6.0 s against 4.6 s, and the keyword call adds 3.2 s (6.7 s at most, 78 calls). Together that is about 19 s for an English sentence, where it was 8.4 s. Only the keyword call is the change's own cost: answers were no longer than before, the model wrote them more slowly that day (about 46 output tokens a second over all translation calls, against 67 to 78 on 2026-12-12 and 13).

### A wider keyword prompt (2026-12-16, not used)

The keyword step was tuned on the 116 new `dev` rows. The production prompt found 78%, 78% and 77% of their content lemmas in three runs (`scored-retrieval-dev.json`, `-trial2`, `-trial3`). Its misses were mostly words it left out as function words (*please*, *of course*, *although*), words of another class than the text's (*enviously* listed as *envious*), and synonyms (the dictionary has *strike*, the keyword was *hit*); the rest were idioms. Two wider prompts asked for the first two kinds and for one (B) or up to three (A) other English words for each meaning, one run each:

| keyword prompt | dev | train | dev rows with every content lemma | entries per row, dev mean / max |
| --- | --- | --- | --- | --- |
| production | 358/461 (78%) | 58/65 | 49/116 | 11.4 / 30 |
| B, one synonym | 388/461 (84%) | 59/65 | 64/116 | 17.5 / 46 |
| A, up to three | 397/461 (86%) | 60/65 | 69/116 | 24.7 / 60 |

Prompt A, in full; B has "one other English word the dictionary may use for that meaning here, the closest and plainest." in place of its third point. The production prompt asks for up to three equivalents too, but only "where a word has more than one common English equivalent", and gives 4 keywords a row where A gives 13:

> You list English keywords for looking up a text in a Na'vi dictionary whose entries are glossed in English. The text may be in any language, English included.
>
> The dictionary is small, about 3,000 entries, so it often has a word's meaning under another English word than the text's. Go through the text and, for each word or phrase that carries meaning, give:
>
> - the English word a dictionary would list it under: a verb in its base form without "to", a noun in the singular, an adjective in its plain form, an adverb as it is;
> - the related words of other kinds it is made from or makes, where they are common: for slowly, slow; for sadness, sad; for translator, translate;
> - up to three other English words the dictionary may use for that meaning here: synonyms, and a plainer or more general word.
>
> Words that carry meaning are nouns, verbs, adjectives, adverbs, numbers and names, and also words of manner, degree, time, politeness and contrast (please, perhaps, very, still, again, therefore, however). For a phrase whose meaning is not that of its words, give words for what it means. For a phrase of several words, also give its main words one by one. Write a name as it is spelled in English. If the text has a Na'vi word in it, list that word as it is written. Leave out only pronouns, articles, plain prepositions and helper verbs.

Also matching the glosses' own plurals and endings (`goggle` to "goggles") added 1 to 3 words of 461 and was left out.

Then production and A translated the same 116 rows, once each, with one repair (production: `scored-grounded-gpt-5.6-terra-to_navi-en-dev.json` at commit 2ca33c0; A: `scored-grounded-gpt-5.6-terra-to_navi-en-dev-wide.json`, with the same rows):

| keyword prompt | first answer validated | validated | same / partial / different / unresolved | false flags | tokens per translation |
| --- | --- | --- | --- | --- | --- |
| production | 72/116 | 107/116 (92%) | 95 / 8 / 4 / 9 | 14/116 (12%) | 5,561 |
| A | 72/116 | 100/116 (86%) | 88 / 8 / 3 / 17 | 4/116 (3%) | 5,937 |

A is no better: 9 rows became `same` and 16 stopped being it, which a sign test can't tell from chance (p = 0.23), but nothing here speaks for paying for it. In the 36 rows where it did find more of Frommer's words, `same` went from 24 to 27. What it did do is report fewer gaps that are not there: 12 rows lost a false flag and 2 got one (p = 0.01). The next section gets that without doubling every prompt's entries. Production stays on the narrow prompt, and B was not translated. `test` was not run, since nothing is left to confirm.

### Looking a gap up again (2026-12-16)

The wider keyword prompt's one clear gain was fewer false gaps, so the second look-up is now made only for those. When a first answer lists a concept under `untranslatable`, one small keyword call asks for up to eight English words the dictionary may have it under (`GAP_PREFIX` in `src/lang/keywords.ts`, 10 s deadline, 20 s since it also spells names), and the concept itself is looked up too. What is found goes back with the answer, an entry the request already had included, since the model may have overlooked it. It goes in the same second generation that corrects an error if there is one, so a translation still makes two generations at most. The model is told to use an entry only if it means what the input means, and to leave the concept on the list otherwise.

A concept comes off the list only if the new answer has a word the look-up found, in the reading the model claimed, that the first answer did not have; otherwise it is put back, so a warning is not lost by deleting it. With several gaps, a word the concept's own name finds fills that concept, and any other new word is counted for one of the rest, since which one it was for is not known (`unfilled` in `src/core/pipeline.ts`). The second answer is used if it got further, has fewer errors, or has as many and fewer gaps; one with no words, or one Reykunyu could not check, is never used.

The step was revised four times, on `dev` and the probes. The concept itself was not looked up at first, so *Of course* stayed a gap. Two reviews found ways for a flag to go without its concept being translated. A shorter instruction then let two gap probes take a wrong word: `kxll`, "charge, running attack", for paying by card, and `syep'an`, "lift vine", for the elevator. The table is the last version; a later, stricter check of which gap a word fills changed no answer in any of the three sets. The first answers are the ones of the runs above, replayed, so the difference is the second step alone, one run each:

| set | rows | rows with a gap listed, before | after | same / partial / different / unresolved, before | after | validated, before | after | tokens per translation, before | after |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| dev (tuned on) | 116 | 14 | 5 | 95 / 8 / 4 / 9 | 100 / 6 / 2 / 8 | 107 | 108 | 5,561 | 5,804 |
| held-out + recent | 40 | 2 | 0 | 33 / 5 / 1 / 1 | 34 / 4 / 1 / 1 | 38 | 37 | 5,525 | 5,657 |
| probes | 18 | 8 | 8 | not judged | | 15 | 16 | 4,738 | 5,842 |

Eleven rows lost their gap and none gained one (9 of 116 on `dev`, two-sided sign test p = 0.004, though it was tuned there). Six rows went up to `same` and none went down. The other counts are within what flips between runs: the four versions before this one, differing only in this step, had 97 to 99 `same` and 105 to 107 validated on `dev`, and the three of them run on the 40 scored rows had 35 and 38 there. The scored row that no longer validates, `recent-055`, had an error as well as a gap, and the one second generation filled the gap and left the error. Of the five gaps left on `dev`, two are names.

All 8 gap probes still list their gap. In four runs of the second generation alone, the published one among them, each kept its gap but the elevator, which was the lift vine in one ("Known issues → Open"). `probe-018` (*자전거가 고장 났어*), which had come back empty, now has a word for the breaking down and lists only the bicycle.

A translation with no gap is the same as before. One with a gap takes a keyword call longer, and a second generation where entries are found. `test` was not run; it is still unread.

### Liking, riding and modals (2026-12-17)

Found by putting a sentence from outside the scored set through the site: *I like to fly with my ikran! I am exploring Pandora from the sky so I can see the beauty everywhere.*, which [a LearnNavi forum post](https://forum.learnnavi.org/news-announcements/navi-and-ai-a-big-problem/) uses to test AI translators. Every word of the answers was verified and the grammar was wrong: `hu oeyä ikran` (beside the ikran, not on it), `oel tsun tsive'a` (a modal's subject with an agentive ending) and `new` or `txasunu` misused for *like*. More sentences of the same kinds showed it was common: *Do you like this song?* came back as *Nga pxel fìtìrol?* ("you like, similar to, this song"), and *I love you.* as *Oel ngati txasunu.* The validator cannot see most of this, since it checks words and simple clauses.

The pattern prompt adds four rules to the block, 255 tokens:

- *like* is `sunu` (`txasunu` for loving a thing), with the thing liked as the subject and the person in the dative, and `fwa` for liking to do something; *would like* is `new`; love for a person is `yawne lu`;
- the subject of a modal takes no ending even when the main verb is transitive, while `new` with a thing wanted keeps `-l`;
- after `fte` the modal itself takes ‹iv›;
- `fa` also for what one rides or travels on, `hu` only for company.

The sources are the dictionary's notes on `sunu` and `fte`, the train and `dev` rows with those words, [Horen Lenavi](https://files.learnnavi.org/docs/horen-lenavi.pdf) for the modals, `yawne lu` and `sunu` with `fwa`, and the forum post's own answer for `fa` with a mount. The wording was settled on sentences written for it, over four versions. An early version used `sunu` for *I would like to see the forest* and dropped the `-l` of `new` with a noun, and was reworded. After the last change to each rule, every sentence of these kinds followed its pattern, apart from one *I like you* that came back as *Nga yawne lu oer* (love) and one *Oel new niväk payit* with the `-l` a modal's subject should not have. The probes have two more misses, on the final wording: *나는 새로운 노래를 듣고 싶어* is still *Oel new yivune mipa tìrolit.*, and *나는 형을 정말 사랑해* (I really love my older brother) is *Txasunu oer oeyä tsmukan.* where the rule asks for `yawne lu`. Both validate.

One run each, with the repair and the second look-up. *Before* is the run of the section above:

| set | rows | first answer validated, before | after | validated, before | after | same / partial / different / unresolved, before | after | tokens per translation, before | after |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| held-out + recent | 40 | 24 | 31 | 37 | 38 | 34 / 4 / 1 / 1 | 37 / 2 / 0 / 1 | 5,657 | 5,488 |
| dev | 116 | 72 | 74 | 108 | 102 | 100 / 6 / 2 / 8 | 93 / 6 / 5 / 12 | 5,804 | 6,204 |
| probes | 18 | 11 | 11 | 16 | 17 | not judged | | 5,842 | 6,561 |

**The modal rule shows in the scored rows.** The run before gave a modal's subject the agentive in 3 of the 40 (`heldout-027`, `heldout-044`, `recent-050`) and in 5 `dev` rows (`dev-098`, `dev-103`, `dev-113`, `dev-114`, `dev-134`); this one does in none of the 156. The validator and the judge had passed most of the eight. No scored row is about riding, and one `dev` row is about liking something, so the other rules rest on the sentences written for them.

**`dev` went down.** 13 rows stopped being `same` and 6 became it (two-sided sign test p = 0.17); 10 stopped validating and 4 started (p = 0.18). Part of it is that the *before* run was the one the second look-up was tuned on: the same first answers had 95 `same` and 107 validated with the repair alone. Most rows that changed have nothing to do with the new rules, but the 22 with a modal, `fte`, `sunu`, `yawne`, `fa` or `hu` in either answer fell from 18 to 14 `same` and from 19 to 16 validated. Those 22 were translated once more on both prompts, outside the harness: 18 validated on each, so the validation loss did not repeat. That rerun was not judged, so the drop in `same` is unexplained; it is within what chance gives, but a small loss is not ruled out. Validation hid wrong answers on both sides of it: the new prompt turned *We must help these refugees* into *Fayuturtu zene srung sivi* (the refugees must help), and the old one gave *Hawre' a ngal kxam* for *I like the hat you're wearing*. The gain on the 40 scored rows, 3 `same` up and none down, is within noise too.

On the probes, every gap probe still lists a gap, though the elevator's no longer names the elevator (Known issues). Two of the ten that should list none now do: *older* for 형 (Na'vi `tsmukan` is brother) and the sun's rising. Na'vi to human requests carry the same block and were not run again. `test` was not run; it is still unread.

### Names written by their sound (2026-12-17)

A name the dictionary does not have used to be lost: *Minsu lives in Seoul.* came back as *Kelku si.* with both names flagged, and a name the model wrote anyway (`dev-141`, *Ranu*) was rejected as an unknown word. Na'vi writes foreign names by their sound (Jake is *Tsyeyk*), so the second look-up now also spells the names among what the first answer left out, or wrote in a way the analyzer does not know, and the second generation gets the spelling. Only letters and syllables Forest Na'vi has are taken (an `ì` the model left out is put in), a name with an entry of its own keeps the dictionary's spelling, and the analyzer accepts exactly that spelling where the answer claims a name, bare or with a case ending. It carries a `name` warning, and the page says "Words verified, except names". The rules block and every first request are unchanged, so the first answers below are those of the section above, replayed.

| set | rows | validated, before | after | same / partial / different / unresolved, before | after | rows with a gap listed, before | after | tokens per translation, before | after |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| held-out + recent | 40 | 38 | 38 | 37 / 2 / 0 / 1 | 37 / 2 / 0 / 1 | 0 | 0 | 5,488 | 5,506 |
| dev | 116 | 102 | 103 | 93 / 6 / 5 / 12 | 96 / 4 / 5 / 11 | 6 | 4 | 6,204 | 6,208 |
| probes | 18 | 17 | 16 | not judged | | 10 | 10 | 6,561 | 6,957 |

Two `dev` rows have a name the dictionary lacks, and both have it now: `dev-083` had replaced *Ramu* by "he", and `dev-141` was a draft. No scored row has one. The other `dev` rows that changed are new draws of the same second request or one like it, and so is the probe that stopped validating (`probe-011`, where the second answer kept the misspelled `tswam'a'`). So the runs show that nothing else moved, not how good the spellings are.

That was looked at in 10 sentences written for it, outside the scored set, and the spelling rules were settled on them: an `ì` put in (Cheolsu, Yeonghui, Boris), letters Na'vi lacks replaced (London), hyphens dropped and a family and given name spelled together (Son Heung-min). With those, the names in all ten are taken. One of them, *손흥민은 런던에서 축구를 했어*, still has a case error the model made around the name (`-ìl` with a si-verb), which the page marks. Since the rules were settled on those sentences, 22 names not tried before (8 Korean, 10 in English or Spanish text, 2 Japanese, 2 Vietnamese and Irish) were then put through the look-up once: all 22 got a spelling Na'vi can say. How close each is to the sound was not scored. A spelling is the model's own draw each time: Seoul came out as `Se'ul`, `Seul`, `Sä'ul` and `Soru`. The look-up took up to 10 s with names in it and ran into its 10 s deadline, after which the second answer left the names out and listed them; the deadline is 20 s now, taken from the generation's, which is 110 s.

### Descriptions beside the answer (2026-12-17)

What is still listed under `untranslatable` after the repair, in a validated answer or one with no words (the thing is all the input says), is now put to one more step (`src/core/describe.ts`). A call plans an English description for each part (*cold food box*) and says which parts are things at all, so that an action or a clause is not described. Its words are looked up, and the model writes each description as a Na'vi phrase on its own, told how the dictionary says an airplane (*txawnulsrung a tswayon*, machine that flies). A phrase is kept only if its words pass the check, with no name among them, and another call, shown only the dictionary's meaning of each word and ending and not what the writer meant, reads the words and names the thing, or a name of it the plan gave; a broader word does not count. The page shows it on the gap, which stays listed, as "Could be described in other words as", with the dictionary's first sense of each word in order, a genitive as "of" (*kelku pukä apxay*, home · of book · many). It used to show the reader's own reading, which turned genitives round; that is why the readings quoted below are the reader's. The answer itself is left as it was. The step has 20 s in all (`DESCRIBE_BUDGET_MS`), its calls included, and what is not done by then is dropped.

It was worked out on 48 sentences written for it, outside the scored set, through three designs, each timed with no cache (a run that replays cached calls has its time back, which made the second design look several times better than it was). The first had the model write the whole answer again with the descriptions in it, and had Codex's review find that words of the answer could be lost or changed, roles swapped and a question marker added; with all that guarded against, 3 of 43 things were described, as writing the whole answer again takes 4 to 14 s. The second put each phrase into the answer where the model said it goes, and described 8 of 46, but 3 of the 8 sentences came out broken (a phrase put next to the word it repeats, or into the middle of "one cup"), which the word check passes. The third, this one, shows the phrase beside the answer. A first run of it described 12 of 46 things; Codex's review then found that the reader was shown only the reading of each word the writer had claimed (which let the writer steer it), that a phrase whose tokens did not match its words could still be read, that a genitive could be read backwards (the microwave on `probe-014` as "food tray's heat"), that the time limit did not hold while a response body was still arriving, and that one failed reader dropped every description of a sentence; a second pass found that the reader still saw how the writer spelled the words, so it now gets their meanings alone. With those fixed, on the 48 sentences 14 of 49 things were described: an email as *'upxare a txawnulsrungìl fpawne'* (message that a machine sent), coffee as *naer avawm asom* (dark hot drink), a laptop as *eltu lefngap ahì'i* (small computer), a telescope as *zum a tse'a alìm* (object that sees far away), a submarine as *säkahena a tawng* (vehicle that dives), a vacuum cleaner, a calculator, a toothbrush, an electric fan. Some readings are clumsy or wrong: a hospital as "home of more than three sick people" (the plural ending read out), a library, *kelku pukä apxay*, read backwards as "house's many books", a car as "person's vehicle". Of the 35 others, 15 were left without a phrase that passed the check, 7 were taken for something else and 4 were not things by the plan's account; others ran out of time. The step took 11.6 s on average (median 12.0, at most 19.8) on the 39 sentences that had a thing left out, and such a sentence 27 s in all. It is one run.

On the eval rows the first answers and repairs are those of the section above, replayed, and the answers are unchanged: 38 validated and 37 `same` of the 40 scored rows, 103 and 96 of 116 on `dev`, 16 of the 18 probes. Two probes got a description: `probe-018` (자전거가 고장 났어) the bicycle as *säkahena mune venuä*, shown as "means of transport · two · of foot", and `probe-014` the microwave as *tìsomä syusmung*, "of heat · food tray". A translation into Na'vi took 6,226 tokens on `dev` (6,208 before) and 8,153 on the probes (6,957).


### Brand, company and shop names (2026-12-17)

The look-up that spells names (above) took only people and places, so *스타벅스에서 커피를 마셨다* lost Starbucks to the gap list. It now also takes brands, companies and shops (`GAP_PREFIX` in `src/lang/keywords.ts`, with Starbucks as *Sätapakx* among its examples), and says that a word that is a brand's name only in another sense, an apple one eats, is not a name. Two more changes came out of trying it. The model gave a name alone (*McDonald's*) for a gap listed with words around it (*at McDonald's*), which matched nothing, so a name is now matched to a gap that has it among its words. And the second answer wrote names with a consonant's case ending after a vowel (*Teyvitìit*), which the check rejects, so the repair now lists each name's case forms beside it.

On 10 sentences written for it, outside the scored set, with no cache: Starbucks, Costco, McDonald's, Netflix, Samsung and Apple (the company, in *I bought a new Apple laptop*) were written by their sound and validated, and *I ate an apple* and *사과를 먹었어* kept the fruit (*apple* listed as a gap, as the dictionary has no word for it). *애플 주식을 샀어* listed *Apple stock* as a gap whole, with no name in it. With the look-up's new wording alone, all six were spelled, but only Starbucks and Apple reached a validated answer: Costco and Netflix were left out after a second answer whose case ending failed the check, Samsung's sentence did not validate, and McDonald's stayed listed as *at McDonald's*. Before it, the live page listed Starbucks as a gap. Each sentence was run once with each version.

The rules block did not change, so the scored rows and probes replayed their first answers from the cache, and sent only the calls that changed (the look-up, and a repair whose request was new; an unchanged repair was replayed too): 38 validated and 37 `same` of the 40 scored rows, as before, with one sentence changed (`heldout-023` lost a comma), and 16 of the 18 probes validated, as before. Three probes came out differently, the draws of a second request: `probe-017` now writes the email as *'upxare* ("message") and lists no gap, `probe-015` came back as *Munge.* with the elevator and the floor listed, and `probe-018` lists the bicycle with no description this time. A translation into Na'vi took 5,506 tokens on the scored rows (5,506) and 7,925 on the probes (8,153). `dev` was not run again.

### People and places described (2026-12-19)

*Paul Frommer is a linguist* listed the linguist as a gap with nothing beside it: the plan answered that a linguist is not a thing, as its definition named only objects, buildings, food, materials and messages. It now also takes a kind of person by their work or role and a kind of place by what is done there, describes a person by what they do (*person who heals teeth*) and a place by what is done there, and leaves out a rule or practice of a society (a tax, a law, an election) as it left out actions and clauses; the reader is told it may be reading a thing, a kind of person or a place. A first wording left out "an idea or arrangement among people", which took *password* for one in 1 of 3 calls, and was narrowed. The rules block and every translation request are unchanged.

The plan call alone, on 17 parts in a short sentence each, six calls per part on the old wording and on the final one (none from the cache): *pilot*, *dentist* and *software engineer* were things in 0 of 6 calls and are in 6, 6 and 5; *university* and *hospital* already were, as buildings, in every call, and still are; eight things (*password*, *bicycle*, *elevator*, *email*, *coffee*, *laptop*, *microwave*, *ticket*) were things in every call of both; *taxes*, *democracy*, *homework* and *election* in none of either. Five calls more on the final wording before those six gave the same, but for *password* and *software engineer* in 4 of 5.

Whole translations of 20 sentences written for it (8 with a person by their work, 6 with a place, 2 things, 4 rules or ideas), outside the scored set and its ledger, once on the old wording and twice on the first new one: 1, 2 and 5 described. The old run described coffee alone; the new runs added the dentist as *tute a zeyko sre'it* ("person · that · heal · tooth") in both, and the pilot as *fyawìntxuyu a tswayon* ("guide · that · fly"), the museum as *kelku ayuä atxanlal* and the library as *pxaya pukä kelku* in one; a traced run outside these described the hospital as *kelku a zeyko*. None of the four rules or ideas was described in any run. The rest fell at the later steps as before: a factory written as *kelku tìtxulayä* was read as "building", a broader word, and a pilot written as *tswusayon a tute*, with the participle's `a` standing apart, failed the check. A sentence took 17 s on average before and 22 and 23 s after (most at most 48 s), as more gaps go through the step. On the eval rows, replayed with only the description calls sent again, no answer changed; of the probes, `probe-015` (the elevator) was described as before, while `probe-011` (password) and `probe-018` (bicycle), described in the run before, were not this time: traced again, the password was planned and described in one of two runs, and the bicycle was planned as a thing in both and lost at the phrase. One run each; descriptions vary between runs (Known issues).

The literal reading shown under a description cut a gloss at its first comma before dropping what parentheses add, so `'u`, "thing (object, fact, abstraction)", showed as "thing (object"; it now drops the parentheses first.

### Adjectives without a (2026-12-19)

Found on the site, outside the scored set: an English sentence about the Na'vi language came back as *... Na'vi lu zäfi lì'fya, slä ke lu hapxìtu lì'fyayä ayrr soaiä.*, shown as "Words verified", where an adjective on a noun needs its `a` (`zäfia lì'fya` or `lì'fya azäfi`). The rules block says so, but its next example, *With lu it takes none: utral lu lor*, may be what the model followed, as the sentence has `lu`. The validator now has an `attributive` rule (README, "Attributive rule"), so such a sentence is sent back for repair and, if it stays, is shown with the error marked. The validator change alone leaves first requests as they were; only a sentence the rule now flags sends a repair it did not send before. The rules block was then changed too (below).

The exemptions (`kea`, `le-` and `kel-` adjectives on either side of the noun, Frommer's own *lesnonrra tute* among the references; clauses inside `san ... sìk` and after a relative `a`) came from train and dev references: before them, 3 of dev's 116 of Frommer's sentences were flagged, and after them none of the 176 train, dev, held-out and recent references are (held-out and recent counted as totals only). A review found one more on dev, with claims: `nìfe'` claimed as `fe'` with `nì-` is an adjective reading, so adverbs made with `nì-` are let be. The current results, re-checked without claims through the live analyzer and with no model call: none of the 39 held-out and recent sentences and none of the 17 probes are flagged, and 2 of dev's 109 sentences, both validated before, are: `hì'i a sälatemit` (`dev-100`) and `pxay a ayhelkut` (`dev-152`), an adjective's `a` written apart, which the judge had called `same`. That is what a rerun on the old prompt would send for repair; the runs below are on the new one.

Six live calls of the site's sentence (*Na'vi was created by linguist Paul Frommer for James Cameron's film Avatar. It is a constructed language, not a member of any natural language family.*, reconstructed from the answer), three before the message gave both forms and three after, outside the harness and its ledger: three validated, none with a bare adjective (*Lì'fya lu zäfi*, *Lì'fya zäfi lu*, with `zäfi` as what `lu` says), and two ended with an adjective's `a` written apart (`zäfi a lì'fya`, `yrr a lì'fya`; `yrr a lì'fyayä`) that the repair did not mend. So the model wrote the `a` apart as often as it left it out, and a repair told so did not reliably fix it: the rules block showed the `a` joined but never said where it is written. Other errors in those calls were not this rule's: `rel arusikx` (film) claimed in a way matching no parse (two calls), and the names of Paul Frommer and James Cameron listed as gaps instead of written (two calls).

**The attributive prompt.** The rules block's adjective rule now says the `a` is written on the adjective, never on the noun and never apart, that only an adjective that is itself what `lu` says goes without it, and that one on a noun after `lu` still takes it (*Na'vi lu lì'fya alor*). A first wording, *joined to it as one word*, was measured and dropped: the model read *it* as the noun and wrote `a'awpo`, `asonit` and `akungur` (`dev-119`, `dev-128`, `dev-097`). That accounts for at most 2 to 4 of the 12 first answers fewer on `dev` (an `a`-initial word failing in 4 rows, against 2 before and 1 on the final wording) and for none on the 40, where both wordings landed on 24; the rest is read as noise, like everything below. On the final wording, the site's sentence, eight live calls across it and those three `dev` sentences gave one `a` on a noun (`tìtxula alì'fya`) and none written apart. One run of each set, with the repair, no call replayed from before (the cache of the earlier runs was not on this machine; the second wording's runs replayed keyword and judge calls from the first's). *Before* is "Brand, company and shop names", whose final sentences the new rule flags in 2 `dev` rows and no other:

| set | rows | first answer validated: before / first wording / final | validated: before / first / final | same / partial / different / unresolved: before / final | first answers with an `attributive` error: first / final | tokens per translation: before / final |
| --- | --- | --- | --- | --- | --- | --- |
| held-out + recent | 40 | 31 / 24 / 24 | 38 / 38 / 37 | 37 / 2 / 0 / 1, 38 / 0 / 1 / 1 | 0 / 0 | 5,506 / 6,212 |
| dev | 116 | 75 / 63 / 70 | 103 / 99 / 102 | 96 / 4 / 5 / 11, 97 / 6 / 3 / 10 | 2 / 0 | 6,226 / 6,336 |
| probes | 18 | 11 / 10 / 16 | 16 / 15 / 17 | not judged | 0 / 0 | 7,925 / 7,575 |

Nothing here is outside run-to-run noise. On `dev`, 11 rows became `same` and 10 stopped being it, and 7 started validating and 8 stopped. The 40 scored rows had no adjective error to fix before. Their first answers validated 24 under both wordings, against 31 on the pattern prompt's run and 24 or 25 on every prompt before it; one run each cannot say whether the pattern prompt's 31 was its own or a high draw. What the change is for shows only where adjectives are: no final answer of either wording has an `attributive` error, against 2 in the run before, and the first answers that did fail (most often a word the analyzer does not know, ‹iv› put after the verb in `sariv`, `sliv`, `waniv` among them) fail as before. The reworded rule adds 54 tokens to the block (OpenAI's input token count of the block alone, 2,838 against 2,892).

### A larger model (2026-12-27)

`gpt-6.1-sol` for every call a translation makes, against `gpt-5.6-terra`, same settings (effort `low`), judge `gpt-5.6-terra` for both, both on the attributive prompt. Terra's are the runs of "Adjectives without a", the probes' with the description calls of "People and places described"; sol's are `eval/results/scored-grounded-gpt-6.1-sol-to_navi-en.json`, `...-dev.json` and `probes-grounded-gpt-6.1-sol-to_navi-mixed.json`, one run each (these files at commit a7cd6ed; they now hold the runs of "Doubled negation" below).

| set | rows | first answer validated, terra / sol | validated, terra / sol | same / partial / different / unresolved, terra | sol | false flags, terra / sol | tokens per translation, terra / sol |
| --- | --- | --- | --- | --- | --- | --- | --- |
| held-out + recent | 40 | 24 / 34 | 37 / 39 | 38 / 0 / 1 / 1 | 38 / 1 / 0 / 1 | 0 / 3 | 6,212 / 4,775 |
| dev | 116 | 70 / 96 | 102 / 114 | 98 / 5 / 2 / 11 | 105 / 3 / 1 / 7 | 4 / 0 | 6,336 / 4,778 |
| probes | 18 | 16 / 15 | 17 / 17 | not judged | | 0 / 0 | 7,000 / 6,915 |

What is measured is fewer broken words: on `dev` 14 rows started validating and 2 stopped (two-sided sign test p = 0.004), and 22 first answers needed a repair against terra's 52. The meaning is not shown to be better: 11 rows became `same` and 4 stopped being it (p = 0.12), and the 40 scored rows have 38 on both. The verdicts are the current judge's ("The judge"); the earlier one gave 97 and 103 on `dev` (p = 0.24), 38 and 37 on the 40. Judging again changed 19 verdicts, none of them on an answer that doubles its negation, so these differences, the lower p included, are the judge answering differently a second time and not an effect of the new rule. All 8 gap probes named their gap (7 on terra). A first generation took 6.0 s on average on `dev`, 12.5 s at most, against 9.1 s and 23.2 s; sol's rows were sent six at a time, terra's one by one. The rows were sent by a parallel copy of the harness's loop, on its cache and ledger, and the result files are the harness's own replay of them.

The day before, the two were compared on the pattern prompt (sol's runs at commit 9bb8426, not in `eval/results/`; terra's are those of "Brand, company and shop names" and, for `dev`, "Descriptions beside the answer"): `dev` went from 103 to 114 validated and from 96 to 109 `same`, 15 rows up and 2 down. The 40 scored rows had 37 `same` on both. Those verdicts are the earlier judge's. So the gain in validation came twice and the size of the gain in meaning did not.

Outside the set, on the attributive prompt: Na'vi to English on the first 20 held-out rows scored a mean chrF of 72.5, against terra's 68.9 on the older prompt. A Korean text of 169 characters and a Japanese one of 152 both validated, with first generations of 29 and 31 s and 19,857 and 15,570 tokens in all, three to four times a sentence's.

`gpt-6.2-sol`, which no complimentary pool covers, was tried on the pattern prompt on every fourth `dev` row (29): 25 `same` against 24 for `gpt-6.1-sol` and 23 for terra, 29 / 29 / 25 validated, for about $0.37 at list price with 11 other texts, most of them long. That is no measurable gain over `gpt-6.1-sol`.

### Doubled negation (2026-12-29, what production sends)

Na'vi negates twice: a clause with `kea` (no), `kawtu` (no one), `ke'u` (nothing) or `kawkrr` (never) has `ke` before its verb too (`rä'ä` in a command). Frommer does so in all seven train and dev rows that have such a word (*ke lu kea kxeyey*, `dev-110`; *ke takuk kawkrr*, `dev-096`). In a si-verb the `ke` stands between the noun and `si`: *kea kem leyewla rä'ä si* (`dev-115`), and the dictionary's own *kawtu sngum ke si*, *po tìkangkem ke si fìtrr* and *a lesar ke si*; neither source has it before the noun. The rules block glossed `kea` as "no, none, before a noun" and said nothing of the verb, and a sentence in the site's logs came back without the `ke`, validated. `gpt-5.6-terra` and `gpt-6.2-sol` left it out as well.

The negation prompt adds one rule with five examples, and a sentence on `ke` and `rä'ä` to the rule on si-verbs. On `gpt-6.1-sol`, one run each:

| sentences | attributive prompt | negation prompt |
| --- | --- | --- |
| 14 written to try it (12 English, 1 Korean, 1 Japanese): without `ke` | 14 | 0 |
| `dev-128`, `dev-147`: without `ke` | 2 | 0 |
| `dev-115`, a si-verb: `rä'ä` before the noun | 1 | 0 |
| 5 more with a si-verb, 1 of them among the 14: `ke` or `rä'ä` before the noun | not run, but for the one of the 14, which had no `ke` | 0 |

Two earlier wordings were tried on such sentences and changed: the first did not say where the `ke` goes, and one answer put it last (*Lu oer kea tstal ke*, I don't have a knife); the second said directly before the verb, which gave *ke txopu si* for *txopu ke si*. So the rule was worded with these sentences in view, and they show that it works, not how often it will. Three sentences that need no second negative (*The river is not deep*, *Don't run here*, *Everyone knows my brother*), tried on the second wording, got none.

What it does to everything else, one run each, the attributive prompt's from "A larger model":

| set | rows | first answer validated, attributive / negation | validated | same / partial / different / unresolved, attributive | negation | false flags | tokens per translation |
| --- | --- | --- | --- | --- | --- | --- | --- |
| held-out + recent | 40 | 34 / 36 | 39 / 39 | 38 / 1 / 0 / 1 | 36 / 2 / 1 / 1 | 3 / 1 | 4,775 / 4,630 |
| dev | 116 | 96 / 96 | 114 / 114 | 105 / 3 / 1 / 7 | 106 / 2 / 2 / 6 | 0 / 1 | 4,778 / 4,910 |
| probes | 18 | 15 / 13 | 17 / 17 | not judged | | 0 / 0 | 6,915 / 7,375 |

Nothing here is outside run-to-run noise: on the 40, two rows stopped being `same` and none became it (p = 0.50); on `dev` five became it and four stopped; on the probes one first answer started validating and three stopped (p = 0.63). One run each cannot rule out a small loss. The second wording, run once on the 40 and on 79 `dev` rows, had 35 and 71 `same`, against 38 and 71 for the same rows before. The verdicts would not show the gain either, since the judge takes a sentence without the `ke` as negative ("The judge"). All 8 gap probes named their gap. A first generation took 7.8 s on average on `dev`, 18.6 s at most, against 6.0 s and 12.5 s on the attributive prompt two days before, and one probe's took 62 s; the runs do not tell the prompt's share from the load of the day. As before, the rows were sent several at a time by a copy of the harness's loop and the result files are the harness's own replay.

### Prompt size, cache and tokens

The rules block is about 3,180 tokens on the negation prompt, which production sends (`gpt-6.1-sol`'s cache write). It was 2,993 on the attributive prompt (the pattern prompt's 2,939 and the 54 the reworded adjective rule adds, "Adjectives without a"). It was 2,939 on the pattern prompt, 2,684 on the `welcome` prompt (2,598 on the `kame` one, 2,531 on the `surface` one, 2,449, 8 KB, on the older one). It is above OpenAI's 1,024-token minimum, so with the explicit breakpoint the block is cached per model: luna's first request wrote it (`cache_write_tokens` 2,449) and every later one read it; terra reported no cache write at all on 2026-12-12 or 2026-12-13, every generation reading the block from the cache from the first request on, the newer prompts' 2,531, 2,598 and 2,684 tokens included (the reason is not visible from here). The judge's own prompt and the Korean keyword prompt are under 1,024 tokens and are never cached.

| direction | model | generations | prompt mean / max | tokens per translation | generation wall time, mean / max |
| --- | --- | --- | --- | --- | --- |
| English to Na'vi | terra | 39 | 3,066 / 3,263 | 3,624 | 6.8 s / 15.4 s |
| English to Na'vi | terra, kame | 38 | 2,979 / 3,177 | 3,513 | 6.2 s / 14.8 s |
| English to Na'vi | terra, surface | 40 | 2,912 / 3,110 | 3,494 | 7.1 s / 16.0 s |
| English to Na'vi | terra, older 1 | 39 | 2,827 / 3,028 | 3,367 | 6.9 s / 15.4 s |
| English to Na'vi | terra, older 2 | 39 | 2,832 / 3,028 | 3,383 | 7.4 s / 17.1 s |
| English to Na'vi | luna | 40 | 2,830 / 3,028 | 3,511 | 6.7 s / 12.9 s |
| Korean to Na'vi (probes) | terra | 14 | | 3,731 | 5.5 s / 11.9 s (all probes) |
| Korean to Na'vi (probes) | terra, kame | 14 | | 3,647 | 5.2 s / 10.9 s (all probes) |
| Korean to Na'vi (probes) | terra, surface | 14 | | 3,593 | 6.2 s / 17.3 s (all probes) |
| Korean to Na'vi (probes) | terra, older | 14 | | 3,544 | 6.3 s / 12.2 s (all probes) |
| Korean to Na'vi (probes) | luna | 14 | | 3,656 | 5.4 s / 10.8 s (all probes) |
| Na'vi to English | terra | 40 | 2,748 / 2,831 | 2,823 | 2.2 s / 4.6 s |
| Na'vi to English | luna | 40 | 2,748 / 2,831 | 2,925 | 2.6 s / 5.4 s |
| Na'vi to Korean | terra | 28 | 2,793 / 2,868 | 2,901 | 2.6 s / 4.6 s |
| Na'vi to Korean | luna | 28 | 2,793 / 2,868 | 2,992 | 2.7 s / 4.3 s |

Prompt is the generation's input, cached or not; tokens per translation is every call a translation makes (the Korean keyword call and the generation, input and output, not the judge), over the generations that answered (a call at the output limit reports no usage). Unlabelled English and Korean to Na'vi rows are the `welcome` prompt; luna and the Na'vi to human rows are the older one. About 2,700 of every prompt is the cached rules block (2,600 on the `kame` prompt, 2,530 on the `surface` prompt, 2,450 on the older); the retrieved entries and examples are a few hundred tokens. Luna writes more output than terra (about 140 tokens more per English to Na'vi translation, 100 more from Na'vi), so it uses slightly more tokens per translation. At list price its generations cost a sixth to an eighth of terra's (Na'vi to English $0.013 against $0.080, probes $0.016 against $0.121), which does not matter inside the complimentary pool. Latency is about the same: within half a second on the mean in every direction, luna's slowest call faster to Na'vi and slower from it.

The sizes above are without the repair and before the pattern prompt. On the pattern prompt, repairs and second look-ups included, a translation into Na'vi on terra averaged 5,506 tokens on the 40 scored rows, 6,226 on `dev` (as in "Descriptions beside the answer", the last `dev` run) and 7,925 on the probes ("Brand, company and shop names"). Terra's pool is 10M tokens a day on the Launch tier, which the account reached on 2026-12-17: about 1,300 to 1,800 a day. `gpt-6.1-sol`, production's model since 2026-12-27, is in the 1M pool: at its 4,630 to 7,375 tokens ("Doubled negation"), about 135 to 215 a day.

Translations a day the 2.5M complimentary pool (the Build tier's, the account's until 2026-12-17) covers without a repair, at these sizes, counting cached input as spent (OpenAI does not say whether it counts). Terra's two directions into Na'vi are on the `welcome` prompt; the rest are on the older one, whose rules block was about 240 tokens shorter:

| direction | terra | luna |
| --- | --- | --- |
| English to Na'vi | about 690 | about 710 |
| Korean to Na'vi | about 670 | about 680 |
| Na'vi to English | about 890 | about 850 |
| Na'vi to Korean | about 860 | about 840 |

If cached input did not count, an English to Na'vi translation on terra would cost about 940 tokens and the pool would cover about 2,700. The pool is shared with every other project and model on the account, so the real figure is lower.

**Spend.** This script's ledger for 2026-12-12 (UTC, `.cache/llm/ledger-2026-12-12.json`) holds 1,006,119 reported tokens plus two reservations never reconciled (23,058: the two generations that stopped at the output limit, `heldout-021` and trial 2's `recent-055`), 1,029,177 in all, under the 2,000,000 budget the runs were given. By run: baseline rescore 14,999; terra English to Na'vi 151,691, Na'vi to English 112,933, Na'vi to Korean 86,537, probes 58,540; luna English to Na'vi 158,235 (luna 140,444 + terra judge 17,791), Na'vi to English 116,985, Na'vi to Korean 90,450 (luna 83,789 + terra judge 6,661), probes 63,417; terra trial 2 152,332. Then the `surface` prompt's runs, with `--max-tokens 1400000`: terra English to Na'vi 152,597 (generations and judge; 13 judge calls replayed from the cache, where a candidate came back identical) and probes 59,520 (the Korean keyword calls replayed), bringing the ledger to 1,218,236 reported plus the same 23,058 open, 1,241,294 in all. Reproducing the `structure` error took 13 more generations through the pipeline, outside the eval script and its ledger: 40,455 tokens. Then the `kame` prompt's runs, with `--max-tokens 1500000`: terra English to Na'vi 148,299 reported (11 judge calls replayed) plus 24,036 held open for its two generations at the output limit, and probes 60,252 (the Korean keyword calls replayed), bringing the ledger to 1,426,787 reported plus 47,094 open, 1,473,881 in all. The live check of the `kame` rule (8 English to Na'vi translations through the pipeline, outside the ledger) took 24,963 tokens. Each run's own `usage` is in its result file. On 2026-12-13 the `welcome` prompt's runs, with `--max-tokens 600000`, took 154,486 (English to Na'vi; 14 judge calls replayed) and 61,772 (probes; the Korean keyword calls replayed), 216,258 reported plus 12,332 held open for the generation at the output limit. Settling the two rules' wording live took about 80 more translations through the pipeline, outside the ledger: roughly 250,000 tokens at the sizes above. The same day's repair runs sent only the repairs and the verdicts on changed sentences, 59,125 (English to Na'vi) and 18,371 (probes); the `medium` run took 236,575 and its rescore 13,050, which brings the ledger to 543,379 reported plus the same 12,332 open. The pattern prompt's three runs on 2026-12-17 took 226,652, 111,815 and 737,316, with `--max-tokens 1200000`, 1,075,783 in all; trying the wording and the 22 rows took 172 more translations outside the ledger, production's included, roughly 1,000,000 tokens at the sizes above. For 2026-12-11 (the first grounded runs and the trials before them) the ledger holds 747,637 reported tokens plus 94,639 in open reservations.

### Known issues

Each changes a prompt, a retrieval result or the validator, so each needs a re-measure of the grounded runs.

Fixed since the checkpoint, the first two in the `surface`-prompt runs above, the third from the `kame`-prompt runs on, the two after it in the `welcome`-prompt runs, and the last on 2026-12-31:

- **English words that are also Na'vi headwords.** Retrieval now skips the headword match for an input word that is also a keyword some gloss has as a sense, so *Which way is the river?* brings `fya'o` and no Na'vi `way` ("song"); `law`, `win`, `man`, `run`, `few` and `set` typed into English text are likewise read as English. (`to`, `ha`, `ma` and `na` were never retrieved: the rules block names them.) A Na'vi word that no gloss has as a sense still matches (`kame`, `torùk`, `tsahìk`), and one whose own entry is glossed with it (`ikran`, `Eywa`) comes in through its keyword. English words that a gloss holds only inside a longer sense (`pay`, `say`, `key`, `lie`) still bring the Na'vi entry of that spelling; skipping on any gloss hit would have caught them, but would also have dropped `toruk`, `tsahìk`, `palulukan` and `Na'vi` typed into English text. Recall did not change on any split.
- **A `structure` error on a short form.** Live on 2026-12-12, *I see you, my friend.* came back as *Oel tse'a ngati, ma eylan oeyä.* with a `structure` error, shown as not verified. The live output's tokens were not logged, so the cause is inferred: Reykunyu reads `eylan` only as the short plural of `'eylan` (friends), and a token spelled `'eylan`, the dictionary form, does not spell the sentence. Replaying that claim against the sentence gives this exact error, while the surface `eylan` with lemma `'eylan` and `ay-` validates; and in the five live runs before the change the model always spelled that token `'eylan` (there matching sentences that also wrote `'eylan`). The rules block now says a token's `surface` is copied letter for letter from the sentence, lenited and short as it stands (`eylan`, not `'eylan`), gives `eylan` beside `sute` as a short plural that claims `ay-`, and says a singular keeps its first sound (`ma 'eylan`). In five runs of that input before the change and five after, none had the error again; one later run wrote `oeyä eylan` for the singular, its token now spelled `eylan` too, so it failed as `claim_mismatch` on that word (hint `'eylan ay-`) instead. No eval row had a `structure` error on any prompt.
- **`tse'a` for the greeting.** The same input, *I see you, my friend.*, came back with `tse'a` (physical sight), where the famous greeting *I See you* is *Oel ngati kameie*, with `kame` (see into, understand) and ‹ei›. The rules block now says `kame` is seeing as understanding or knowing someone, the greeting written either way or said to a person, and `tse'a` physical sight (*I see the river*, *I can see you over there*); it adds 67 tokens. Live after the change, *I see you, my friend.* (twice), *I see you.* (twice) and *I See you, my brother.* (twice) all came back as *Oel ngati kameie* with or without the address, and *I can see you from the hill.* and *I see the river.* with `tse'a`; all eight validated. No eval row is about seeing (no train, held-out or recent row of Frommer's uses either verb), so the eval runs above cannot measure it.
- **`zola'u nìprrte'` for *You're welcome*.** Found by using the site on 2026-12-13, not from an eval row: *You're welcome.* came back as *Zola'u nìprrte'.*, the welcome for someone who arrives, where the answer to thanks is *Nìprrte'.* ("gladly"). Retrieval could only lead there: `welcome` is a gloss of that phrase alone, and the dictionary's note that `nìprrte'` answers thanks is not in `lexicon.json` (nor would it help, since the entry isn't retrieved). The rules block now tells the two apart, and its greeting rule says a bare *I see you* in any language is the greeting, since the page's shortened examples *Te veo.*, *Ich sehe dich.* and *Eu vejo você.* came back with `tse'a` in some runs. The two add 86 tokens. Live, 11 of 11 answers to thanks in English, Korean, Spanish, German and Japanese came back as *Nìprrte'* and *Welcome!* and *어서 오세요.* kept *Zola'u nìprrte'* (9 of the 11 and both welcomes before the greeting rule's last rewording); on the final wording 16 of 16 bare *I see you* in five languages came back as *Oel ngati kameie.*, and *I see the river.*, *Veo el río.* and *I can see you from the hill.* kept `tse'a`.
- **A phrase entry claimed word by word.** The same sentence was shown as not verified: Reykunyu reads `zola'u nìprrte'` as one phrase entry, and the model's claims describe two words, so they named no parse of the unit (`claim_mismatch`). The validator now accepts a phrase entry the sentence spells exactly when more than one claim covers it, whatever lemmas those claims give, so for a phrase it no longer checks that the model meant those words; a single claim for the whole phrase must still name it. The case rule then reads the sentence around the phrase without seeing a verb inside it (`tìng syawn`), as it already did for a phrase claimed whole, so its `passed` or `failed` there rests on the other words. This was recorded above as a known limit on a held-out row (`heldout-040`, *Eywa ngahu*) and left alone; it was changed for the sentence seen on the site, and it does move that row (see "Human to Na'vi").
- **Words in quotation marks or brackets, and *who* with a case ending.** Found on 2026-12-30 with sentences written to try the site, no eval row among them. Reykunyu drops `.,!?:;` around a word and nothing else, so `"Oe` and `tayätxaw."` came back as unknown words; the marks are now left out of the lookup and kept in the sentence. It lists `tupe` and `pesu` bare only, so *Tupel tspamang ioangit?* (Who killed the animal?) was shown as not verified, although Frommer calls `tupel` canonical (naviteri.org, April 2026) and Horen Lenavi gives `pesuä` (3.4.1.1); the adapter now reads their five cases. The plural and gendered forms (`supel`, `tutampel`) and an adposition or `-sì` written on the word (`pesuhu`, with whom) are still unknown to it, and single quotation marks are still read as the tìftang. No Na'vi sentence of the set, `test` counted without being read, has such a mark. Nor has any saved answer in `eval/results/` a mark or such a form, so no result changes.

Open:

- **A missing `ke` still validates.** The rules block now asks for `ke` beside `kea`, `kawtu`, `kawkrr` and the rest ("Doubled negation" above), and no sentence tried since lacks it, but the validator does not check it and the judge does not mark it, so one that did would be shown with its words verified.
- **‹iv› put at the end of the verb.** In 2 or 3 of terra's 40 rows on each prompt the model wrote the subjunctive after the verb (`welcome`: `pengiv`, `vewngiv`, `kllwiv`; `kame`: `pengiv`, `kllwiv`; `surface`: `pengiv`, `huslewiv`, `kllwiv`; older: `pengiv`, `vewngiv`, `tsuniv`) instead of at the first infix position (`piveng`, `kllwivo`, `huslivew`; `vivewng`, `tsivun`). The rules block explains the dots but shows ‹iv› placed in no example; one example (`kame` → `kivame`) is the likely fix. The pattern prompt shows `tsun` → `tsivun`, which did not settle it: its `dev` run had `zivza'u` (for `ziva'u`, `dev-108`) and `tsivezivo` (`vezivo`, `dev-117`) in final answers, where the run before had both right. The rerun of those two rows had them right again.
- **`new` with a clause.** The rules block keeps `-l` for `new` with "a thing wanted", but wanting someone else to do something takes it too, with `futa` (*oel new futa nga srew*, I want you to dance; Horen Lenavi 6.8.4). Nothing in the block says so, and no sentence tried covers it.
- **`eylan` for the singular.** The model sometimes writes `eylan` (friends) for *my friend*, likely from Na'viteri's sign-off *ma eylan*; the fix above makes it a word-level `claim_mismatch` with a hint instead of a `structure` error, and since 2026-12-13 that error sends the answer back. If the model then only claims the plural it was shown, the sentence validates while it still says "friends", as with `recent-051` ("One repair").
- **Words the rules block covers, for recall.** The block's word list holds headwords only (`src/lang/covered.ts`). Derived pronouns the block names (`ayoe`, `ayoeng`, `moe`, `aynga`, `fo`) are not headwords; in the recorded analyses Reykunyu gives them the lemmas `oe`, `nga` and `po`, so recall counts them correctly today, but a pronoun Reykunyu lemmatizes on its own would be counted as a content word. Related, and seen in the misses: the clause marker `fyawa` (2 rows) and the pronoun `pum` (1) are neither in the block nor retrieved.
- **Genitive of nouns in -ia.** The block gives `-yä` after a vowel and `-ä` after a consonant, o or u; whether it needs the `-ia → -iä` case is unchecked.
- **Form order beats sense in ranking.** Among a keyword's exact matches, the word as typed ranks before its lighter forms, so `hunting` puts the nouns `tìtaron` and `tìtusaron` (hunting) ahead of the verb `taron` (hunt), which a sentence like *they were hunting* needs.
- **More synonyms in the keywords find more entries but do not translate better ("A wider keyword prompt" above).** What is left to gain is in idioms, which no keyword names (*coming down* for rain, *How good is her Na'vi?*), and in how the model uses the entries it has, not in finding more of them. The 55 `test` rows are still unread and unused.
- **Names, rare cases.** Two names spelled alike in one sentence (Sean and Shawn, both `Syon`) count as both written when one is. A name whose spelling is turned down can be dropped by the second answer without being listed, as before. A name that is a dictionary word letter for letter (*Lu*, and `lu` "be") is read as that word unless the model lists it; one that only looks like a form of another (*Son*, and `son`, "duties", from `tson`) is looked up. And a name is accepted without the lenition `mì` asks for, as any other word is. A gap is matched to a name regardless of capitals, so where one sentence lists both the fruit as *apple* and the company as *Apple*, writing the company takes the fruit off the list too.
- **Descriptions.** Most things are still not described, and a thing is described in one sentence and not in the next, as the plan, the phrase and the reader are draws. The reader is the same model as the writer, and a broad description can pass where the reader happens to name the right thing (a car as "person's vehicle"). The reader can read a genitive backwards (a library as "house's many books") and still name the thing; the page shows the dictionary's meanings in order, not that reading. A description is never put into the sentence. The eval replays cached calls at once, so a run can have more of the 20 s than production would.
- **A near word for a thing Na'vi has no word for.** Looking a gap up again can offer one, and the model sometimes takes it: in one of four runs *Take the elevator* became *Munge syep'anit*, with `syep'an` ("lift vine"), and the elevator was no longer listed as missing; the pattern prompt's one probe run did the same (*Munge syep'anit ne yì.*, listing only *tenth*). Every word of it is verified, so nothing on the page shows it.
- **A keyword matches a gloss that negates it.** `hit` stands in one gloss only, that of `hupx` ("miss, not hit a target"), so the keyword brings the opposite word. The model then either says "he will miss" with it, which is right, or puts it after *not be able to*, which reverses the meaning: `heldout-044` (*... so he will not be able to hit the hexapede*) came back as *ke tsayun hivupx* in luna's run and in some of terra's, the ones at commits a28079d and b230144 among them (one first answer, replayed). It validates there, as did the site's on 2026-12-15, so the page shows it as "Words verified". The word Frommer used, `takuk`, is glossed "strike, beat, slap" and comes in only when the keyword step also gives `strike`; it did in those two runs, and the model still took `hupx`. The pattern prompt's run took `takuk` (*po ke tsayun tivakuk yerikit*), one draw with nothing changed that bears on it. A likely fix is to skip or rank last a match whose sense has "not" before the keyword; having `takuk` in the list may not be enough.
- **An affix standing alone passes as a word.** The site answered `recent-058` on 2026-12-15 with *Sawtutel ay sä'ekoti kawkrr tìftang sayi.*, where `ay` should be joined to the noun (`aysä'ekoti`), and showed its words as verified. Reykunyu has entries for affixes (`aff:pre:len`, `aff:in`, `aff:suf`), so a loose `ay` gets exact parses, and a claim with the lemma `ay` and no affixes matches them (replayed against the validator: no error). A likely fix is to leave `aff:` parses out of the ones `checkTokens` accepts; `a`, which is also a particle, keeps its other parse.

The last two were found on scored rows, so they are recorded here and not tuned against: a fix needs its case from train rows or from inputs outside the scored set.

## Limits

- Small n: 28 held-out and 12 recent rows, 18 probes. A difference of one or two rows moves a rate by several points.
- One reference per sentence: Frommer's English is one good translation, not the only one, and chrF against it penalizes a correct paraphrase.
- The judge is `gpt-5.6-terra`, the same model that produced terra's candidates (luna's and `gpt-6.1-sol`'s are judged by terra too, so a leaning to its own output would favour terra in "A larger model"). It judges the Na'vi direction from the analyzer's parse rather than its own reading of Na'vi, which limits how much it can favour its own output, but it is still a model judging its own family's work; the hand-read under the baseline above is the check on it.
- Korean to Na'vi has no meaning score, only validation and gap handling on the probes.
- Input in any language but English and Korean is not measured, and since 2026-12-15 nothing stops it. Spanish, French, German, Portuguese, Japanese and Chinese (added 2026-12-13) are not measured in either direction. The check when they were added was 3 everyday sentences into Na'vi and 2 of Na'vi out per language, outside the harness and its ledger (96,568 tokens, and 61,856 to run the 18 into Na'vi again on the final retrieval): all 30 came back `validated`, which says the words were verified, not that the meaning was. Adding them left English and Korean requests byte for byte the same.
- The validator checks words, simple-clause case marking and the `a` of an adjective beside a noun. `validated` means the words were verified, not the meaning.
- A reported gap (`untranslatable`) means retrieval and the model found no verified equivalent, not that Na'vi has no word: retrieval finds 76% of the content lemmas Frommer used for held-out and recent rows, and a miss is invisible to the validator.
- The repair, the effort comparison and "Any language in" are one run each, on the same 40 rows as everything else.
- Rows are unstable between runs. Two trials of the same grounded config differed in validation on 13 of 40 rows while their totals differed by one; seven grounded runs of these sentences under six prompt versions validated 17, 28, 23, 24, 25, 24 and 25. A difference of a few rows between configs is not evidence, and the judge's `partial`/`different` split moved on 8 of 21 rows when the same candidates were judged twice.
