# Exoglot

Language beyond Earth.

Exoglot translates between English or Korean and Na'vi. A language model writes the translation from a dictionary-grounded prompt, then a validator checks every Na'vi word and the sentence's case marking against [Reykunyu](https://reykunyu.lu), and the result comes with a per-word breakdown. "Validated" means the words were verified, not that the meaning was checked.

Exoglot is an unofficial fan project. It is not affiliated with, endorsed by or sponsored by the makers of Avatar or their rights holders. "Na'vi" is used descriptively, as the name of the language.

Text you enter is sent to OpenAI and shared with it to improve its models. Do not enter anything private.

## Data

The lexicon in `data/` is a snapshot of Reykunyu's `words.json` (CC BY-NC-SA 3.0), with a trimmed copy for lookup; `data/SNAPSHOT.json` records the download date, entry count and SHA-256. Refresh it with `npm run build:lexicon`, which replaces the files and leaves older snapshots to git history. The non-commercial term means no ads and no paid tier while this data is used.

## Credits

- Paul Frommer, who created the Na'vi language.
- [Reykunyu](https://reykunyu.lu), whose dictionary and analyzer back the validation.
- [Fwew](https://github.com/fwew), the Na'vi dictionary project Reykunyu's data builds on.

## Licenses

- Code: MIT (see `LICENSE`).
- `data/` and `test/fixtures/reykunyu/`: Reykunyu data, CC BY-NC-SA 3.0.
- `eval/`: examples from Na'viteri, CC BY-SA 2.0.
