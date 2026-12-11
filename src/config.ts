// Constants shared by the server and the UI. Nothing here is a secret.

export const MODEL = 'gpt-5.6-terra';
export const REASONING_EFFORT = 'low';
export const MAX_OUTPUT_TOKENS = 1500;

export const INPUT_CAP = 300;
export const RETRIEVAL_CAP = 60;

// Time budgets nest: the Korean keyword call, one generation and one Reykunyu call fit inside
// the pipeline deadline (20 + 20 + 5 = 45 s < 50 s),
// the function's max duration is above it, and the browser's timeout is above the function's.
export const LLM_TIMEOUT_MS = 20_000;
export const REYKUNYU_TIMEOUT_MS = 5_000;
export const PIPELINE_DEADLINE_MS = 50_000;
export const FUNCTION_MAX_DURATION_S = 60;
export const BROWSER_TIMEOUT_MS = 65_000;

export const ALLOWED_ORIGINS = [
  'https://zeikar.dev',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
] as const;

// Models' documented knowledge cutoff; eval rows published after it are the "recent" split.
export const KNOWLEDGE_CUTOFF = '2026-02-16';

export const REYKUNYU_URL = 'https://reykunyu.lu';
export const USER_AGENT = 'Exoglot (https://github.com/zeikar/exoglot)';
