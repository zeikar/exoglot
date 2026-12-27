// Constants shared by the server and the UI. Nothing here is a secret.

export const MODEL = 'gpt-6.1-sol';
export const REASONING_EFFORT = 'low';
// Reasoning included. On gpt-5.6-terra a sentence took about 700, but a text near the input cap up to 6,500
// (docs/EVAL.md, "Long inputs"), and an answer cut off at the limit is lost whole.
export const MAX_OUTPUT_TOKENS = 10_000;

export const INPUT_CAP = 200;
export const RETRIEVAL_CAP = 60;

// Time budgets nest: the keyword call, a generation, the look-up of its gaps, its repair and the three
// Reykunyu calls (the first answer is checked again once its names are known) fit inside the pipeline
// deadline (25 + 110 + 5 + 20 + 5 + 50 + 5 = 220 s < 225 s), the function's max duration is above it,
// and the browser's timeout is above the function's.
// gpt-5.6-terra wrote about 85 tokens a second, so a text near the input cap needed 30 to 75 s;
// gpt-6.1-sol took 13 to 31 s on eight long ones.
export const LLM_TIMEOUT_MS = 110_000;
// The keyword call every translation into Na'vi makes: a short list, not a translation. Near the
// input cap it took up to 11 s.
export const KEYWORD_TIMEOUT_MS = 25_000;
// The keyword call for what the first answer left out: a few words, and names to spell, which took up
// to 10 s. Past it the answer stands as it is.
export const GAP_TIMEOUT_MS = 20_000;
// The second generation, asked only when the first one's words or cases did not check out, or the
// dictionary has more entries for what it left out.
export const REPAIR_TIMEOUT_MS = 50_000;
export const REYKUNYU_TIMEOUT_MS = 5_000;
// Describing what is still left out comes after all of these, and has this long in all, every call
// in it included; what is not done by then is dropped and the answer stands as it was.
export const DESCRIBE_BUDGET_MS = 20_000;
export const PIPELINE_DEADLINE_MS = 225_000;
// Must stay within the Vercel plan's function duration limit (300 s on Hobby), and match vercel.json.
export const FUNCTION_MAX_DURATION_S = 235;
export const BROWSER_TIMEOUT_MS = 240_000;

export const ALLOWED_ORIGINS = [
  'https://zeikar.dev',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
] as const;

// gpt-5.6-terra's documented knowledge cutoff, which the "recent" split was made with: its rows were
// published after it. gpt-6.1-sol's is 2026-04-30, so it may have seen the 4 of 12 from 2026-04-06.
export const KNOWLEDGE_CUTOFF = '2026-02-16';

export const REYKUNYU_URL = 'https://reykunyu.lu';
export const USER_AGENT = 'Exoglot (https://github.com/zeikar/exoglot)';
