# CLAUDE.md

Exoglot translates any language into Na'vi and Na'vi into English, Korean and six more (`src/lang/`): an LLM writes from a dictionary-grounded prompt, and Reykunyu's analyzer checks every Na'vi word. README.md covers what it does, how to run it and how it is deployed; docs/EVAL.md holds every measured number and the open quality issues ("Known issues → Open").

## Shipping

Pushing to `main` ships both halves: GitHub Actions builds the UI to Pages (`https://zeikar.dev/exoglot/`), and Vercel's Git integration redeploys the API (`https://exoglot.vercel.app/api/translate`). `OPENAI_API_KEY` exists only in Vercel's Production environment; never write a key to a file. A per-IP WAF rule (10 requests / 60 s on `POST /api/translate`) is managed with `vercel firewall`, not in the repo.

## Rules that keep the numbers honest

- `src/validate/` and the Reykunyu mapping in `src/morphology/` are not changed in response to held-out or recent eval rows. Retrieval and prompt tuning use the train and dev splits only; `test` rows are never read, only scored as totals to confirm a finished change.
- The rules block (`rulesBlock()` in `src/core/prompt.ts`) is sent byte for byte the same on every request so OpenAI caches it. Any change to it, to retrieval, or to the schema changes every request, so the published results no longer describe the code: re-measure `gpt-5.6-terra` grounded English → Na'vi and the probes, then label the runs in docs/EVAL.md (current prompt vs previous ones). A change to `repairContent()` alone leaves the first answers as they are (the eval replays them from its cache, once a run has been made at the current output limit), so only the repairs, and the judge on the sentences they change, are sent again.
- Single rows flip between identical runs (about 13 of 40), so a one- or two-row change is noise; say so instead of calling it a gain.
- UI copy never overclaims: "Words verified" means every word has an exact parse, not that the meaning was checked; a gap is "No verified equivalent found", never "Na'vi has no word".

## Eval spend

`npm run eval` (model configs) draws on OpenAI's complimentary daily token pool, which is org-wide and shared with production traffic (10M a day on the Launch tier, since 2026-12-17; reset at 00:00 UTC). Its ledger counts only eval calls, so always cap a run with `--max-tokens`. English → Na'vi plus the probes costs about 340k tokens, repairs included, and the `dev` split about 740k more.

## Code conventions

- Relative imports carry `.ts` extensions (`tsconfig` is NodeNext): Vercel compiles each file with `tsc` and runs plain Node ESM, so an extensionless import crashes in production while passing locally.
- `speech/` and `web/public/speech/` are GPL-3.0-or-later (eSpeak NG); the rest of the code is MIT. The page reaches the voice only through worker messages (`web/src/speech.ts`): never import those files into the app or copy eSpeak code out of them. `espeak.js` and `espeak.wasm` are built by `speech/build.sh`; rebuild and commit them with any change to `ph_navi`, `glue.c` or the pinned commit.
- Unit tests never touch the network. Reykunyu answers come from recorded fixtures (`scripts/record-fixtures.ts`); the model is a fake seam.
- The UI imports only types, `src/config.ts`, `src/core/normalize.ts` and `src/lang/names.ts` from `src/`, so no zod, rules text or provider SDK lands in the bundle; `grep -rilE 'OPENAI_API_KEY|api\.openai\.com' dist` must print nothing.
- Branding: no Avatar film imagery or look-alikes (blue-skinned people, jungles, floating mountains, bioluminescent plants, Papyrus). "Na'vi" is used descriptively; the footer keeps the non-affiliation notice.
