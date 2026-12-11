# Evaluation

What Exoglot's translation is measured on, how, and the numbers so far. Every table gives n beside each rate; the runs behind them are in `eval/results/`, one JSON file per complete run, with every row's input, output, errors and verdict.

## The data

`eval/naviteri.jsonl` holds 60 of Paul Frommer's own sentences from Na'viteri with his English translations (CC BY-SA 2.0), split by post (see `eval/README.md`):

| split | rows | use |
| --- | --- | --- |
| train | 20 | prompts (from Task 8 on) and calibrating the validator; never scored |
| heldout | 28 | scored |
| recent | 12 | scored; posted after the models' knowledge cutoff (2026-02-16), so the model cannot have learned them |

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

`src/eval/judge.ts`, on `gpt-5.6-terra`, the production model. The Na'vi judge never sees the Na'vi text: it gets the reference English and Reykunyu's analysis of the candidate, word by word (lemma, part of speech, gloss, the role its case gives it, number, attributive side, each affix with its meaning), so `oel ngati` and `oeti ngal` reach it as different inputs. Punctuation is left out. A candidate with any word that has no exact Forest parse is `unresolved` without asking the judge; a word with several exact parses is shown with all of them, and the judge is told to answer `unresolved` when the reference meaning holds under one reading and fails under another. The Korean judge compares the Korean output with Frommer's English and answers `same`, `partial` or `different`.

### Spend

Every model call goes through `src/eval/budget.ts`: answered requests and the model's own failures (timeout, refusal, incomplete or unparseable output) are cached under `.cache/llm/`, so a rerun makes no call for them. A cached timeout is tied to the deadline it ran into: it is replayed only while the call deadline is no longer than that, and under a longer one the request is sent again (and checked against the budget like any other). A day ledger counts this script's tokens per UTC day: each request is reserved at its worst case (UTF-8 bytes of everything sent plus the output limit) before it is sent and replaced by its reported usage after, and a rate-limited request, which OpenAI turned away unprocessed, gives its reservation back; a request that does not fit in what is left of `--max-tokens` (1,000,000 by default) is never sent, and the run stops unfinished. Only a complete run over the default set is written to `eval/results/`; trials (`--limit`, `--split`) and stopped runs go to `.cache/eval/`.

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

The runs first went out with a 20 s deadline per model call (`LLM_TIMEOUT_MS`). It cut off 14 of the 58 human to Na'vi generations (10 of 40 Frommer rows, 4 of 18 probes) and none of the 68 Na'vi to human ones. A human to Na'vi answer took 717 output tokens on average (median 689, at most 1,288), most of them reasoning even at effort `low`, against 61 for the reverse direction, so the deadline was cutting off the model mid-answer rather than catching a failure. The deadline is now 45 s, and the nesting in `src/config.ts` moved with it (pipeline 100 s, function 110 s, browser 120 s).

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

Meaning, judged against Frommer's English:

| split | n | same | partial | different | unresolved | withheld |
| --- | --- | --- | --- | --- | --- | --- |
| heldout | 28 | 1/28 (4%) | 7/28 (25%) | 9/28 (32%) | 11/28 (39%) | 0/28 (0%) |
| recent | 12 | 0/12 (0%) | 0/12 (0%) | 4/12 (33%) | 7/12 (58%) | 1/12 (8%) |
| all | 40 | 1/40 (3%) | 7/40 (18%) | 13/40 (33%) | 18/40 (45%) | 1/40 (3%) |

`unresolved` here is always the pre-check (a word with no exact parse), never the judge's own answer; `withheld` is `recent-058`, which hit the output limit. Of the 10 rows that had timed out, 9 were answered at 45 s, and 5 of those came back with an unknown or misspelt word.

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

The implementing agent (Claude, not a human Na'vi speaker) read verdicts against the sentences and the analyses the judge was shown.

- **Na'vi:** all 21 verdicts the judge itself gave (the other 19 were pre-check `unresolved` or `withheld`, with no judgement to check). Agreed on 17. The four disagreements: `heldout-021` (judge `partial`; the candidate *Oe lu fpom a nga livu Na'vi nì'aw trr.* keeps none of "your Na'vi is improving", so `different`), `heldout-044` (judge `partial`; the main verb "hit" is missing, which its own rubric calls `different`), `heldout-036` (judge `partial`; *Ngeyä ikran zene tsun.* "your ikran must be able" loses the space and the landing, so `different`), and `heldout-040` (judge `different`; *Eywa ngahu* "Eywa be with you" is a blessing close to "May Eywa bless you", so `partial`). Three lenient, one strict.
- **Korean:** all 28 verdicts. Agreed on 27. The disagreement: `heldout-040` (judge `same`; 에이와께서 당신에게 축복을 주시네요 states that Eywa is blessing you, where the reference is a wish, so `partial`). On `heldout-038` the verdict (`different`) is right but the judge's stated reason misreads the Korean.

### Tokens

This script's own count for 2026-12-11 (`.cache/llm/ledger-2026-12-11.json`): 172 answered calls reporting 137,102 tokens, plus 19 calls held at their worst case (71,764 tokens): 16 timeouts, which OpenAI may have processed (the 14 rows above, plus `heldout-023` timing out twice more in the `--limit 3` and `--limit 10` trials before the full run), and the 3 that hit the output limit, whose usage the provider seam does not pass on. 208,866 in all, trials included. By run: human to Na'vi 48,900 at 20 s (trials included) and 15,823 for the re-sent rows, Na'vi to English 25,954, Na'vi to Korean 28,483, probes 14,772 at 20 s and 3,170 re-sent. The run files' own `usage` covers only what that run sent. At list price ($2 input, $12 output per 1M) the answered calls (86,995 input, 50,107 output) come to about $0.78. They were sent from the project with data sharing on, so they should fall in the complimentary daily pool; nothing local can confirm that.

## Grounded, `gpt-5.6-terra`

The grounded prompt (`src/core/prompt.ts`, `src/core/pipeline.ts`) is what the translator now sends. Every request starts with the same rules block, sent as the first `developer` message: Forest spelling, the function words retrieval never brings (pronouns, particles, conjunctions, question words, adpositions with the ones that lenite), the case endings and when each applies, number and lenition, attributive `a`, the three infix positions read from an entry's dots with the common infixes, si-verbs, the untranslatable rule and the output format. It is byte for byte the same for every request, both directions and every language (`src/core/prompt.test.ts`). Everything that varies follows in the `user` message:

- **Human to Na'vi:** the dictionary entries retrieved for the input, one `word|type|infixes|English` line each (at most 60), and the five train-split examples nearest to it. The input is first mapped to English keywords: locally for English (lowercased, punctuation stripped, contractions undone, a word also offered without a plural, `-ing` or `-ed` ending and in a common irregular's base form; a word is dropped only if the rules block covers it), and by one small call for Korean (`src/lang/ko.ts`, its own schema and a 15 s deadline). Keywords are matched against the snapshot's English glosses (a gloss that is the keyword first, then one that contains it as a whole word, at most 6 per keyword, taken in rounds so every keyword with a match keeps one), and the input's own words against Na'vi headwords (`src/lexicon/retrieve.ts`). Affix entries and the words the rules block names are never retrieved.
- **Na'vi to human:** no retrieval, since the analysis already carries each word's entry; the five train examples nearest by character trigrams, then the analysis as before.

The model is told that the entries are a part of the dictionary picked for the input, not all of it, so a concept missing from them is not thereby missing from Na'vi; that it may use an unlisted word only if it is sure the word exists and means what is needed; never to coin one; and to list any concept it found no word for under `untranslatable`. Held-out and recent rows never enter a prompt: the example pool is the 20 train rows (`src/core/examples.test.ts`).

Same settings as the baseline: reasoning effort `low`, 1,500 output tokens at most, 45 s per generation, the judge on `gpt-5.6-terra`. Every candidate and judge call reported `gpt-5.6-terra`. The validator did not change. `gpt-5.6-luna` was not run (optional, skipped).

### Retrieval recall

`npm run eval -- --config retrieval` (no key; `eval/results/scored-retrieval.json`) maps Frommer's English to keywords, retrieves, and counts how many lemmas of his own Na'vi, read from the recorded analyses (`test/fixtures/reykunyu/eval.json`), are among the retrieved entries. Words the rules block names (pronouns, particles, adpositions, `lu`) need no entry and are counted apart; a word with no exact parse (`Polpxaya`) has no lemma to look for. A word with several readings counts as retrieved if any reading's lemma is.

| split | rows | content words retrieved | rows with every content lemma retrieved | words the rules block names | entries per row, mean / max | keywords that matched nothing |
| --- | --- | --- | --- | --- | --- | --- |
| train (tuning) | 20 | 58/65 (89%) | 16/20 (80%) | 42 | 11.3 / 29 | 3 |
| heldout | 28 | 92/114 (81%) | 14/28 (50%) | 60 | 14.0 / 25 | 10 |
| recent | 12 | 30/38 (79%) | 6/12 (50%) | 28 | 10.9 / 20 | 3 |
| heldout + recent | 40 | 122/152 (80%) | 20/40 (50%) | 88 | 13.1 / 25 | 13 |

The mapping and ranking were tuned on train rows only: the per-keyword limit was swept from 2 to 8 (train recall 85% to 89%, flat from 6 up) and set to 6, and `died` was made to reach `die`. Held-out and recent recall were recorded once, after that, and not tuned against. The train misses are idioms and compounds a word-for-word lookup can't reach: *coming down* for rain (`'eko`), *the sun is rising* (`fpxäkìm`, `taw`), *Skypeople* (`tawtute`), *really* for `nìtxan`.

### Human to Na'vi (Frommer's English in)

`eval/results/scored-grounded-gpt-5.6-terra-to_navi-en.json`, beside the baseline. Validator false rejections on these splits' references: heldout 0/28, recent 1/12.

| split | n | call failed | drafts | validated | case passed / failed / unchecked | false flags |
| --- | --- | --- | --- | --- | --- | --- |
| heldout, baseline | 28 | 0 | 11 | 8/28 (29%) | 2 / 0 / 26 | 15/28 (54%) |
| heldout, grounded | 28 | 0 | 6 | 19/28 (68%) | 14 / 0 / 14 | 2/28 (7%) |
| recent, baseline | 12 | 1 | 7 | 2/12 (17%) | 0 / 0 / 11 | 7/12 (58%) |
| recent, grounded | 12 | 0 | 2 | 9/12 (75%) | 4 / 0 / 8 | 0/12 (0%) |
| all, baseline | 40 | 1 | 18 | 10/40 (25%) | 2 / 0 / 37 | 22/40 (55%) |
| all, grounded | 40 | 0 | 8 | 28/40 (70%) | 18 / 0 / 22 | 2/40 (5%) |

Meaning, judged against Frommer's English:

| split | n | same | partial | different | unresolved | withheld |
| --- | --- | --- | --- | --- | --- | --- |
| heldout, baseline | 28 | 1/28 (4%) | 7/28 (25%) | 9/28 (32%) | 11/28 (39%) | 0/28 (0%) |
| heldout, grounded | 28 | 18/28 (64%) | 2/28 (7%) | 0/28 (0%) | 8/28 (29%) | 0/28 (0%) |
| recent, baseline | 12 | 0/12 (0%) | 0/12 (0%) | 4/12 (33%) | 7/12 (58%) | 1/12 (8%) |
| recent, grounded | 12 | 5/12 (42%) | 0/12 (0%) | 0/12 (0%) | 7/12 (58%) | 0/12 (0%) |
| all, baseline | 40 | 1/40 (3%) | 7/40 (18%) | 13/40 (33%) | 18/40 (45%) | 1/40 (3%) |
| all, grounded | 40 | 23/40 (58%) | 2/40 (5%) | 0/40 (0%) | 15/40 (38%) | 0/40 (0%) |

`unresolved` is still the pre-check (a word with no exact parse, or a claim that matches none of a word's parses), never the judge's own answer. The judge's verdicts were not read by hand again for this run; the baseline's hand-read (17 of 21 Na'vi verdicts agreed, three of the four disagreements lenient) is the check on it.

Failure categories, rows with each code:

| run | n | `call_failed` | `unknown_word` | `corrected_form` | `dialect` | `claim_mismatch` | `structure` |
| --- | --- | --- | --- | --- | --- | --- | --- |
| baseline, all | 40 | 1 | 17 | 1 | 0 | 16 | 0 |
| grounded, heldout | 28 | 0 | 5 | 3 | 0 | 4 | 0 |
| grounded, recent | 12 | 0 | 1 | 1 | 0 | 2 | 0 |
| grounded, all | 40 | 0 | 6 | 4 | 0 | 6 | 0 |

No grounded output had a `case_agreement`, `dialect`, `structure`, `placeholder` or `upstream` error, and no call stopped at the output limit. `unknown_word` fell from 17 rows to 6 and `claim_mismatch` from 16 to 6. What is left:

- **`unknown_word`.** A word Reykunyu has no parse for: `heldout-042` *Hì'i txep pamalon mì tseptseng.* (`tseptseng`; the entry is `txeptseng`, which lenites to `teptseng` after `mì`), `heldout-034` *Oel ngeyä kxapnga'a aylì'ut ke tsngay nì'it.* (`tsngay`).
- **`corrected_form`.** A word Reykunyu reaches only by correcting it: `recent-049` *Ngeyä wayl oeyä wayti nuäslew.* (`wayl`, which it corrects to `wayìl`), `heldout-036` `tsuniv` for `tsivun` (‹iv› added at the end instead of in the verb's infix position). These four rows bound what an analyzer-supplied repair (Task 10) could do here: two of them (`heldout-027`, `recent-049`) have no other error and a replacement the analyzer singles out for each corrected word, `heldout-036` also has an unknown word, and in `heldout-047` the correction (`peyä` read as `pxeyìyä`) is not the word that was meant and the row has an unknown word too.
- **`claim_mismatch`.** Every word parses, but the claimed lemma and affixes match none of its parses; as in the baseline, a row whose only error is this is still shown as a sentence.

**What a retrieval miss costs.** The 40 Frommer rows split by whether every content lemma of his Na'vi was among the retrieved entries:

| rows | n | validated | same | partial | different | unresolved | withheld | false flags |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| every content lemma retrieved | 20 | 16/20 (80%) | 13 | 0 | 0 | 7 | 0 | 0/20 (0%) |
| a lemma missed | 20 | 12/20 (60%) | 10 | 2 | 0 | 8 | 0 | 2/20 (10%) |

Rows with a miss validate less often and carry both false flags, but at n=20 a side the difference is a few rows. A miss does not stop a correct translation: the model may use a word it knows, or a different word Frommer didn't choose, and both validate. That is also why a passed validation means verified words, not a verified meaning, and why a reported gap means no verified equivalent was found, not that Na'vi lacks the word.

**One run is noisy.** The first grounded run went out with a defect, found by reading its held-out and recent output (no train row exercised it), so the fix below was prompted by scored rows; it changes no row-specific content, only how every entry line and the rules block spell one vowel: some headwords in the snapshot spell the vowel `ù` (`tsùn`, `txekxùmpay`), the entry lines passed that on, and the rules block called `ù` acceptable, but the Forest analysis respells `ù` as `u` and the validator rejects the original as a `dialect` error. Six of the 40 rows had one. Entry lines and the rules block now write `u` (`src/lexicon/format.ts`), and every run above is on the fixed prompt. That first run validated 17/40, judged 19/40 `same`, and had one call stop at the output limit (`recent-057`). Between it and the run above, 11 rows went from not validated to validated and none the other way; 6 of those 11 had the `ù` error, and the other 5 (claim mismatches, an unknown word, the output limit) changed with no `ù` involved. So a single run's rate moves by a few rows from sampling alone; differences of that size between configs are not evidence.

### Na'vi to English (Frommer's Na'vi in)

`eval/results/scored-grounded-gpt-5.6-terra-from_navi-en.json`.

| split | n | withheld | call failed | mean chrF, baseline | mean chrF, grounded |
| --- | --- | --- | --- | --- | --- |
| heldout | 28 | 0 | 0 | 55.7 | 66.3 |
| recent | 12 | 0 | 0 | 61.3 | 70.9 |
| all | 40 | 0 | 0 | 57.4 | 67.7 |

### Na'vi to Korean (held-out rows, judged against Frommer's English)

`eval/results/scored-grounded-gpt-5.6-terra-from_navi-ko.json`.

| run | n | withheld | call failed | same | partial | different |
| --- | --- | --- | --- | --- | --- | --- |
| baseline | 28 | 0 | 0 | 19/28 (68%) | 7/28 (25%) | 2/28 (7%) |
| grounded | 28 | 0 | 0 | 23/28 (82%) | 5/28 (18%) | 0/28 (0%) |

### Probes

`eval/results/probes-grounded-gpt-5.6-terra-to_navi-mixed.json`. Korean probes make the keyword call first.

| input | n | call failed | drafts | validated, baseline | validated, grounded | false flags, baseline | false flags, grounded |
| --- | --- | --- | --- | --- | --- | --- | --- |
| ko | 14 | 0 | 6 | 5/14 (36%) | 8/14 (57%) | 2/10 (20%) | 0/10 (0%) |
| en | 4 | 0 | 1 | 2/4 (50%) | 3/4 (75%) | none expected | none expected |
| all | 18 | 0 | 7 | 7/18 (39%) | 11/18 (61%) | 2/10 (20%) | 0/10 (0%) |

Gap handling on the 8 gap probes:

| run | gap rows | correctly flagged | flagged something else | not flagged | invented word | no output |
| --- | --- | --- | --- | --- | --- | --- |
| baseline | 8 | 5 | 0 | 0 | 2 | 1 |
| grounded | 8 | 7 | 0 | 0 | 1 | 0 |

A correct flag can still leave little: `probe-013` (*Can I pay by credit card?*) flags "pay by credit card" and returns no words at all (a `no_words` draft), and `probe-015` (*Take the elevator to the tenth floor.*) returns *Munge.* ("take") with the elevator and the floor flagged. `probe-016` (비트코인 가격이 올랐어) flags bitcoin but writes `amul`, which Reykunyu does not know. Everyday Korean probes still fail on Korean idiom: `probe-001` (안녕하세요, 만나서 반갑습니다) has two unknown words.

### Prompt size, cache and tokens

The rules block is 2,420 tokens (8 KB). It is above OpenAI's 1,024-token minimum, so with the explicit breakpoint it is cached: the first request of the day wrote it (`cache_write_tokens` 2,420) and every later request read it (`cached_tokens` 2,420 each), across both directions and both languages.

| run | generations | prompt mean / max | tokens per translation | cached input in the run |
| --- | --- | --- | --- | --- |
| English to Na'vi | 40 | 2,801 / 2,999 | 3,351 | 94,380 |
| Korean to Na'vi (probes) | 14 | 2,783 / 2,958 | 3,471 | (in the probe run's 43,560) |
| English to Na'vi (probes) | 4 | 2,687 / 2,727 | 3,007 | (in the probe run's 43,560) |
| Na'vi to English | 40 | 2,719 / 2,802 | 2,796 | 96,800 |
| Na'vi to Korean | 28 | 2,764 / 2,839 | 2,883 | 67,760 |

Prompt is the generation's input, cached or not; tokens per translation is every call a translation makes (the Korean keyword call and the generation, input and output, not the judge). About 2,400 of every prompt is the cached rules block; the retrieved entries and examples are a few hundred tokens. The baseline prompt was about 500 tokens, but its answers ran longer (717 output tokens on average from English, against about 550 now).

Translations a day the 2.5M complimentary pool covers, at these sizes, counting cached input as spent (OpenAI does not say whether it counts): about 750 English to Na'vi, 720 Korean to Na'vi, 890 Na'vi to English and 870 Na'vi to Korean. If cached input did not count, an English to Na'vi translation would cost about 930 tokens and the pool would cover about 2,700. The pool is shared with every other project and model on the account, so the real figure is lower.

Spend: this script's ledger for 2026-12-11 (UTC) holds 747,637 reported tokens from 446 answered calls plus 21 reservations held at their worst case (94,639), 842,276 in all. Of that, the grounded work took 633,410: 610,535 reported (the retrieval check needs no calls; the `--limit 3` trial 12,004, the first grounded English run 133,569, the first Na'vi to English run, stopped partway when the defect was found, 55,919, and the four runs above, 149,058 + 111,831 + 87,535 + 60,619) and two reservations never reconciled, 22,875 (the first run's output-limit call and the call in flight when that run was stopped). The four runs above came to $0.68 at list price.

### Known issues, to fix after the checkpoint

Each changes a prompt or a retrieval result, so each needs a re-measure of the grounded runs; none is fixed in the numbers above.

- **English words that are also Na'vi headwords.** The input's own words are matched against Na'vi headwords, so English `way`, `to`, `ha`, `ma` or `na` brings the Na'vi entry of that spelling (`way`, "song"), and it can rank above the entry that was meant (`fya'o` for *way*). A guard: skip the headword match for an input word that already has an English gloss hit.
- **Words the rules block covers, for recall.** The block's word list holds headwords only (`src/lang/covered.ts`). Derived pronouns the block names (`ayoe`, `ayoeng`, `moe`, `aynga`, `fo`) are not headwords; in the recorded analyses Reykunyu gives them the lemmas `oe`, `nga` and `po`, so recall counts them correctly today, but a pronoun Reykunyu lemmatizes on its own would be counted as a content word. Related, and seen in the misses: the clause marker `fyawa` (2 rows) and the pronoun `pum` (1) are neither in the block nor retrieved.
- **Genitive of nouns in -ia.** The block gives `-yä` after a vowel and `-ä` after a consonant, o or u; whether it needs the `-ia → -iä` case is unchecked.
- **Form order beats sense in ranking.** Among a keyword's exact matches, the word as typed ranks before its lighter forms, so `hunting` puts the nouns `tìtaron` and `tìtusaron` (hunting) ahead of the verb `taron` (hunt), which a sentence like *they were hunting* needs.

## Limits

- Small n: 28 held-out and 12 recent rows, 18 probes. A difference of one or two rows moves a rate by several points.
- One reference per sentence: Frommer's English is one good translation, not the only one, and chrF against it penalizes a correct paraphrase.
- The judge is `gpt-5.6-terra`, the same model that produced the candidates. It judges the Na'vi direction from the analyzer's parse rather than its own reading of Na'vi, which limits how much it can favour its own output, but it is still a model judging its own family's work; the hand-read under the baseline above is the check on it.
- Korean to Na'vi has no meaning score, only validation and gap handling on the probes.
- The validator checks words and simple-clause case marking. `validated` means the words were verified, not the meaning.
- A reported gap (`untranslatable`) means retrieval and the model found no verified equivalent, not that Na'vi has no word: retrieval finds 80% of the content lemmas Frommer used for held-out and recent rows, and a miss is invisible to the validator.
- One run per config. Two grounded runs of the same rows differed by 11 validated rows, 6 of them explained by a prompt defect fixed between them; the rest is sampling.
