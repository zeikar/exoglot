// Constants shared by the server and the UI. Nothing here is a secret.

export const MODEL = 'gpt-5.6-terra';
export const REASONING_EFFORT = 'low';
export const MAX_OUTPUT_TOKENS = 1500;

export const INPUT_CAP = 300;
export const RETRIEVAL_CAP = 60;

// Time budgets nest: the keyword call, a generation, its repair and the two Reykunyu calls that
// check them fit inside the pipeline deadline (15 + 45 + 5 + 25 + 5 = 95 s < 100 s),
// the function's max duration is above it, and the browser's timeout is above the function's.
// A human to Na'vi answer averaged 717 output tokens, mostly reasoning, and a 20 s call
// deadline cut off a quarter of them (docs/EVAL.md).
export const LLM_TIMEOUT_MS = 45_000;
// The keyword call every language but English makes: a short list, not a translation.
export const KEYWORD_TIMEOUT_MS = 15_000;
// The second generation, asked only when the first one's words or cases did not check out.
export const REPAIR_TIMEOUT_MS = 25_000;
export const REYKUNYU_TIMEOUT_MS = 5_000;
export const PIPELINE_DEADLINE_MS = 100_000;
// Must stay within the Vercel plan's function duration limit (checked at the ship task).
export const FUNCTION_MAX_DURATION_S = 110;
export const BROWSER_TIMEOUT_MS = 120_000;

export const ALLOWED_ORIGINS = [
  'https://zeikar.dev',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
] as const;

// Models' documented knowledge cutoff; eval rows published after it are the "recent" split.
export const KNOWLEDGE_CUTOFF = '2026-02-16';

export const REYKUNYU_URL = 'https://reykunyu.lu';
export const USER_AGENT = 'Exoglot (https://github.com/zeikar/exoglot)';
