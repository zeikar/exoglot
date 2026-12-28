// The eval's own spend, kept under a daily budget. The eval script wraps the provider seam with
// this, so every call a run makes (generation, judging, each retry) passes through it: answered
// requests (and the model's own failures) come from a disk cache, and an uncached one is sent
// only if its worst case fits in what is left of the day's budget. Nothing here can promise a
// free run (the pool is shared with other projects and OpenAI's own count can lag); it only
// keeps this script's count.
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { MAX_OUTPUT_TOKENS, REASONING_EFFORT } from '../config.ts';
import { deadlineOf, LlmError, type GenerateRequest, type Generation, type LlmErrorKind, type Usage } from '../core/llm.ts';

export type Seam = <T>(request: GenerateRequest<T>) => Promise<Generation<T>>;

// An answer with the wall time of the call that produced it, kept in the cache beside it; null
// for an entry cached before the time was recorded.
export type Answer<T> = Generation<T> & { ms: number | null };
export type TimedSeam = <T>(request: GenerateRequest<T>) => Promise<Answer<T>>;

// Half of the daily free pool production's model has: the pool is shared, and once an eval has used it
// up, visitors' translations are billed until 00:00 UTC.
export const DEFAULT_MAX_TOKENS = 500_000;

// Framing tokens per request beyond the text itself (roles, message boundaries), set high.
export const REQUEST_OVERHEAD = 64;

// The request was not sent: its worst case does not fit in what is left today.
export class BudgetStop extends Error {
  readonly worstCase: number;
  readonly left: number;

  constructor(worstCase: number, left: number) {
    super(`budget stop: a request needing up to ${worstCase} tokens does not fit in the ${left} left today (UTC)`);
    this.name = 'BudgetStop';
    this.worstCase = worstCase;
    this.left = left;
  }
}

// Thrown by the planning seam for a request the cache does not hold; nothing was sent.
export class Uncached extends Error {
  readonly request: GenerateRequest<unknown>;
  readonly worstCase: number;

  constructor(request: GenerateRequest<unknown>, worstCase: number) {
    super('not in the cache');
    this.name = 'Uncached';
    this.request = request;
    this.worstCase = worstCase;
  }
}

// Per model, since the candidate and the judge may be priced differently.
export interface RunUsage {
  uncachedInput: number;
  cachedInput: number;
  cacheWrite: number;
  output: number;
  total: number;
  // Requests sent and answered, and requests served from the cache.
  sent: number;
  fromCache: number;
}
const emptyUsage = (): RunUsage => ({ uncachedInput: 0, cachedInput: 0, cacheWrite: 0, output: 0, total: 0, sent: 0, fromCache: 0 });

const totalOf = (u: Usage) => u.uncachedInput + u.cachedRead + (u.cacheWrite ?? 0) + u.output;

// Everything the provider receives that shapes the answer, so a change in any of it is a new key.
function sent(request: GenerateRequest<unknown>) {
  return {
    model: request.model,
    prefix: request.prefix,
    content: request.content,
    schemaName: request.schemaName,
    schema: z.toJSONSchema(request.schema),
    effort: REASONING_EFFORT,
    maxOutput: MAX_OUTPUT_TOKENS,
  };
}

// Deliberately high: a byte-level tokenizer never makes more tokens than the text has UTF-8 bytes.
export function worstCase(request: GenerateRequest<unknown>): number {
  const { prefix, content, schemaName, schema } = sent(request);
  return Buffer.byteLength(prefix + content + schemaName + JSON.stringify(schema)) + REQUEST_OVERHEAD + MAX_OUTPUT_TOKENS;
}

const cached = z.union([
  z.object({
    model: z.string(),
    output: z.unknown(),
    usage: z.object({ uncachedInput: z.number(), cachedRead: z.number(), cacheWrite: z.number().nullable(), output: z.number() }),
    ms: z.number().optional(),
  }),
  z.object({
    failure: z.object({
      kind: z.enum(['refusal', 'incomplete', 'schema', 'timeout']),
      message: z.string(),
      // The deadline a timeout ran into; the cache key leaves it out, since it shapes no answer.
      timeoutMs: z.number().optional(),
    }),
  }),
]);

// The model's own outcome on this input under the production limits, so it is kept as the
// row's final outcome and a rerun replays it. A rate limit or a provider error is the
// infrastructure's, and a rerun tries again. A timeout holds only for its deadline: under a
// longer one the request is sent again.
const FINAL_FAILURES = new Set<LlmErrorKind>(['refusal', 'incomplete', 'schema', 'timeout']);

const ledgerFile = z.object({
  used: z.number(),
  sent: z.number(),
  // Reservations not yet replaced by reported usage, by request id.
  open: z.record(z.string(), z.number()),
});
type Ledger = z.infer<typeof ledgerFile>;

function writeAtomic(file: string, text: string): void {
  const temp = `${file}.${process.pid}.tmp`;
  writeFileSync(temp, text);
  renameSync(temp, file);
}

export interface BudgetOptions {
  dir: string;
  maxTokens: number;
  seam: Seam;
  now?: () => Date;
  // A repeat of a run whose answers are already cached: from 2 on, part of the cache key (never
  // sent), so the trial gets fresh answers and can be replayed in turn.
  trial?: number;
}

export interface Budget {
  // Cached, checked against the budget and written to the ledger.
  generate: TimedSeam;
  // Serves cached answers and throws `Uncached` for anything else; never sends.
  cachedOnly: TimedSeam;
  // What is left of today's budget after reconciled usage and open reservations.
  left(): number;
  usage(): Record<string, RunUsage>;
  release(): void;
}

export function createBudget({ dir, maxTokens, seam, now = () => new Date(), trial = 1 }: BudgetOptions): Budget {
  const responses = join(dir, 'responses');
  mkdirSync(responses, { recursive: true });

  // One spending process at a time, so two runs can't both fit into the same remainder.
  const lock = join(dir, 'lock');
  try {
    writeFileSync(lock, JSON.stringify({ pid: process.pid, started: now().toISOString() }), { flag: 'wx' });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    throw new Error(
      `another eval run holds the lock ${lock} (${readFileSync(lock, 'utf8')}). ` +
        'If no eval is running, a killed run left it behind: delete that file and start again.',
    );
  }
  let held = true;
  // Ctrl-C or a kill signal exits through here, so the lock goes with the process; only a
  // process killed outright (SIGKILL) leaves it behind.
  const onSignal = (signal: NodeJS.Signals) => {
    release();
    process.exit(signal === 'SIGINT' ? 130 : 143);
  };
  const release = () => {
    if (!held) return;
    held = false;
    process.off('exit', release);
    process.off('SIGINT', onSignal);
    process.off('SIGTERM', onSignal);
    unlinkSync(lock);
  };
  process.once('exit', release);
  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);

  const day = () => now().toISOString().slice(0, 10);
  const ledgerPath = (date: string) => join(dir, `ledger-${date}.json`);
  const readLedger = (date: string): Ledger =>
    existsSync(ledgerPath(date)) ? ledgerFile.parse(JSON.parse(readFileSync(ledgerPath(date), 'utf8'))) : { used: 0, sent: 0, open: {} };
  const writeLedger = (date: string, ledger: Ledger) => writeAtomic(ledgerPath(date), `${JSON.stringify(ledger, null, 2)}\n`);
  const leftIn = (ledger: Ledger) => maxTokens - ledger.used - Object.values(ledger.open).reduce((a, b) => a + b, 0);

  const run: Record<string, RunUsage> = {};
  const usageOf = (model: string) => (run[model] ??= emptyUsage());

  // Trial 1 keeps the key it always had, so earlier runs stay cached.
  const keyOf = (request: GenerateRequest<unknown>) =>
    createHash('sha256')
      .update(JSON.stringify(trial > 1 ? { ...sent(request), trial } : sent(request)))
      .digest('hex');
  const cachePath = (key: string) => join(responses, `${key}.json`);

  // The cached answer, or the cached failure to replay, or null for a miss: no entry, or a
  // timeout recorded under a shorter deadline than this request's.
  function fromCache<T>(request: GenerateRequest<T>, key: string): Answer<T> | LlmError | null {
    if (!existsSync(cachePath(key))) return null;
    const hit = cached.parse(JSON.parse(readFileSync(cachePath(key), 'utf8')));
    if (!('failure' in hit)) {
      return { output: request.schema.parse(hit.output), model: hit.model, usage: hit.usage, ms: hit.ms ?? null };
    }
    const { kind, message, timeoutMs } = hit.failure;
    if (kind === 'timeout' && (timeoutMs === undefined || deadlineOf(request) > timeoutMs)) return null;
    return new LlmError(kind, message);
  }

  const generate: TimedSeam = async <T,>(request: GenerateRequest<T>): Promise<Answer<T>> => {
    const key = keyOf(request);
    const hit = fromCache(request, key);
    if (hit) {
      usageOf(request.model).fromCache++;
      if (hit instanceof LlmError) throw hit;
      return hit;
    }
    const need = worstCase(request);
    const date = day();
    const before = readLedger(date);
    const left = leftIn(before);
    if (need > left) throw new BudgetStop(need, left);
    // Reserved before sending, and left in place if no usage comes back: OpenAI may still have
    // processed the request, so the worst case keeps counting.
    const id = randomUUID();
    writeLedger(date, { ...before, open: { ...before.open, [id]: need } });

    let answer: Generation<T>;
    const started = performance.now();
    try {
      answer = await seam(request);
    } catch (error) {
      if (error instanceof LlmError && FINAL_FAILURES.has(error.kind)) {
        const timeoutMs = error.kind === 'timeout' ? deadlineOf(request) : undefined;
        writeAtomic(cachePath(key), `${JSON.stringify({ failure: { kind: error.kind, message: error.message, timeoutMs } })}\n`);
      }
      // A 429 means the request was turned away before any work, so its reservation goes. Any
      // other failure keeps it: a timeout or a dropped connection may still have been processed.
      if (error instanceof LlmError && error.kind === 'rate_limit') {
        const after = readLedger(date);
        const open = { ...after.open };
        delete open[id];
        writeLedger(date, { ...after, open });
      }
      throw error;
    }
    const ms = Math.round(performance.now() - started);

    const total = totalOf(answer.usage);
    const after = readLedger(date);
    const open = { ...after.open };
    delete open[id];
    writeLedger(date, { used: after.used + total, sent: after.sent + 1, open });
    writeAtomic(cachePath(key), `${JSON.stringify({ model: answer.model, output: answer.output, usage: answer.usage, ms })}\n`);
    const mine = usageOf(request.model);
    mine.uncachedInput += answer.usage.uncachedInput;
    mine.cachedInput += answer.usage.cachedRead;
    mine.cacheWrite += answer.usage.cacheWrite ?? 0;
    mine.output += answer.usage.output;
    mine.total += total;
    mine.sent++;
    return { ...answer, ms };
  };

  const cachedOnly: TimedSeam = async (request) => {
    const hit = fromCache(request, keyOf(request));
    if (!hit) throw new Uncached(request, worstCase(request));
    if (hit instanceof LlmError) throw hit;
    return hit;
  };

  return { generate, cachedOnly, left: () => leftIn(readLedger(day())), usage: () => structuredClone(run), release };
}

// Rows one at a time; a budget stop ends the run there, leaving it unfinished. Any other error
// is the row's own to record, so `work` catches what it can turn into a failed row.
export async function runRows<Row, Rec>(
  rows: readonly Row[],
  work: (row: Row) => Promise<Rec>,
): Promise<{ records: Rec[]; stop: BudgetStop | null }> {
  const records: Rec[] = [];
  for (const row of rows) {
    try {
      records.push(await work(row));
    } catch (error) {
      if (error instanceof BudgetStop) return { records, stop: error };
      throw error;
    }
  }
  return { records, stop: null };
}
