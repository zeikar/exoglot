# Evaluation data

Two files, both JSON Lines, loaded and typed by `src/eval/dataset.ts`.

## naviteri.jsonl

Paul Frommer's own example sentences and his English translations, collected
from Na'viteri (CC BY-SA 2.0, see `LICENSE`). Fields:

| field | meaning |
| --- | --- |
| `id` | unique row id |
| `post_url` | the post the sentence comes from |
| `post_date` | the post's date as the page shows it (`YYYY-MM-DD`) |
| `navi` | Frommer's Na'vi, as the post gives it |
| `en` | Frommer's English, as the post gives it |
| `dialect` | always `forest` in v1 |
| `split` | `train`, `heldout` or `recent` |
| `attribution` | credit line |

Splits are by post: every row of a post shares one split.

- `train`: examples for prompts and for calibrating the validator.
- `heldout`: scored, never in a prompt, never used to tune the validator.
- `recent`: scored, never in a prompt; the post is dated after the models'
  documented knowledge cutoff (`KNOWLEDGE_CUTOFF` in `src/config.ts`,
  2026-02-16), so the model cannot have learned it.

Only held-out and recent rows are scored. The recent split is as large as the
blog allows: Na'viteri had two posts with full example sentences after the
cutoff when this set was collected (2026-04-06 and 2026-09-30).

### How rows were collected

`npm run eval:collect -- <post-url>...` fetches each post once (cached under
`.cache/naviteri/`, a pause between requests) and prints candidate pairs; it
writes nothing into `eval/`. The rows were then chosen by hand from the
printed candidates and checked against the posts' text. There was no blog-wide
crawl: 13 posts supply the rows, picked from the `source` links Reykunyu's dictionary
gives for its entries, plus the blog's feed to find the recent ones.

Kept: a single complete sentence of Frommer's with the English translation he
gives directly beside it. Left out: guest material and quotes from others,
lyrics and poems, translations that offer two readings (`OR`), sentences whose
translation carries a parenthetical note, two-sentence examples, sentences the
post later calls non-standard, and anything marked as Reef dialect.

Both texts are copied exactly, with two mechanical changes:

- the typographic apostrophe (U+2019) in `navi` is replaced by `'`, since
  Na'viteri writes the glottal stop with it and the dictionary and validator
  use `'`. `en` keeps its apostrophes as they are;
- the quotation marks that enclose each translation in the post are removed.

Nothing was written, fixed or translated by this project. Sentences keep any
quirk the post has (a missing full stop, an unusual spelling).

## probes.jsonl

The project's own text, not from Na'viteri. Fields: `id`, `lang` (`en` or
`ko`), `text`, `expect_gap`, and for gap probes `gap_terms`.

- 10 everyday Korean sentences Na'vi can express (`expect_gap` false). They test
  the validator pass rate and the false-flag rate.
- 8 inputs, 4 English and 4 Korean, each built around one modern concept Na'vi
  plausibly has no word for (password, Wi-Fi, credit card, microwave oven,
  elevator, Bitcoin, email, bicycle). `expect_gap` is true, and `gap_terms` are
  the few words, in either language, by which a flag may name the concept.

Probes have no reference translation: they measure validation and gap
handling, not meaning.

## Use

Held-out and recent rows never enter a prompt. Only `train` rows are offered to
the example picker.
