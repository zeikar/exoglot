// A fake seam and a fake clock: nothing here reaches the network.
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { LlmError, type GenerateRequest, type Generation } from '../core/llm.ts';
import { BudgetStop, createBudget, runRows, Uncached, worstCase, type Budget, type Seam } from './budget.ts';

const schema = z.object({ text: z.string() });
const request = (content: string, model = 'gpt-5.6-terra'): GenerateRequest<{ text: string }> => ({
  model,
  prefix: 'Stable rules.',
  content,
  schema,
  schemaName: 'echo',
});
const WORST = worstCase(request('row 1'));
const USAGE = { uncachedInput: 100, cachedRead: 20, cacheWrite: 10, output: 30 };
const SPENT = 160;

// Answers every request with its own content, unless told to fail; records what the ledger held
// at the moment of each call.
function fakeSeam(dir: string, date = '2026-12-11') {
  const calls: string[] = [];
  const ledgerAtCall: unknown[] = [];
  let failNext: Error | null = null;
  const seam: Seam = async <T,>(r: GenerateRequest<T>): Promise<Generation<T>> => {
    calls.push(r.content);
    ledgerAtCall.push(JSON.parse(readFileSync(join(dir, `ledger-${date}.json`), 'utf8')));
    if (failNext) {
      const error = failNext;
      failNext = null;
      throw error;
    }
    return { output: r.schema.parse({ text: r.content }), model: `${r.model}-2026-11-01`, usage: USAGE };
  };
  const failOnce = (error: Error = new Error('connection dropped')) => {
    failNext = error;
  };
  return { seam, calls, ledgerAtCall, failOnce };
}

let clock = new Date('2026-12-11T10:00:00Z');
const open: Budget[] = [];
function setup(maxTokens = 1_000_000, dir = mkdtempSync(join(tmpdir(), 'budget-'))) {
  const fake = fakeSeam(dir, clock.toISOString().slice(0, 10));
  const budget = createBudget({ dir, maxTokens, seam: fake.seam, now: () => clock });
  open.push(budget);
  return { dir, budget, ...fake };
}
const ledger = (dir: string, date = '2026-12-11') => JSON.parse(readFileSync(join(dir, `ledger-${date}.json`), 'utf8'));

afterEach(() => {
  for (const b of open.splice(0)) b.release();
  clock = new Date('2026-12-11T10:00:00Z');
});

describe('the response cache', () => {
  it('keys a repeat trial apart, never sending the trial, and replays it in turn', async () => {
    const { dir, budget, calls } = setup();
    await budget.generate(request('row 1'));
    budget.release();
    const sentRequests: GenerateRequest<unknown>[] = [];
    const trial = (n: number) => {
      const fake = fakeSeam(dir);
      const b = createBudget({ dir, maxTokens: 1_000_000, seam: (r) => (sentRequests.push(r), fake.seam(r)), now: () => clock, trial: n });
      open.push(b);
      return { b, fake };
    };
    const one = trial(1);
    await one.b.generate(request('row 1'));
    expect(one.fake.calls).toEqual([]);
    one.b.release();
    const two = trial(2);
    await two.b.generate(request('row 1'));
    expect(two.fake.calls).toEqual(['row 1']);
    expect(JSON.stringify(sentRequests[0])).not.toContain('trial');
    two.b.release();
    const again = trial(2);
    await again.b.generate(request('row 1'));
    expect(again.fake.calls).toEqual([]);
    expect(calls).toEqual(['row 1']);
  });

  it('serves a second identical call from the cache and adds nothing to the ledger', async () => {
    const { dir, budget, calls } = setup();
    const first = await budget.generate(request('row 1'));
    const second = await budget.generate(request('row 1'));
    expect(second).toEqual(first);
    expect(first.ms).toEqual(expect.any(Number));
    expect(calls).toEqual(['row 1']);
    expect(ledger(dir)).toEqual({ used: SPENT, sent: 1, open: {} });
    expect(budget.usage()).toEqual({
      'gpt-5.6-terra': { uncachedInput: 100, cachedInput: 20, cacheWrite: 10, output: 30, total: SPENT, sent: 1, fromCache: 1 },
    });
  });

  it("keeps the model's own failure as the outcome, but not a rate limit", async () => {
    const { budget, calls, failOnce } = setup();
    failOnce(new LlmError('incomplete', 'response incomplete: max_output_tokens'));
    await expect(budget.generate(request('row 1'))).rejects.toMatchObject({ kind: 'incomplete' });
    await expect(budget.generate(request('row 1'))).rejects.toMatchObject({ kind: 'incomplete' });
    await expect(budget.cachedOnly(request('row 1'))).rejects.toMatchObject({ kind: 'incomplete' });
    failOnce(new LlmError('rate_limit', 'slow down'));
    await expect(budget.generate(request('row 2'))).rejects.toMatchObject({ kind: 'rate_limit' });
    await budget.generate(request('row 2'));
    expect(calls).toEqual(['row 1', 'row 2', 'row 2']);
  });

  it('replays a cached timeout only under a deadline no longer than the one it ran into', async () => {
    const { budget, calls, failOnce } = setup();
    const at = (timeoutMs?: number) => ({ ...request('row 1'), ...(timeoutMs === undefined ? {} : { timeoutMs }) });
    failOnce(new LlmError('timeout', 'no response within 1000 ms'));
    await expect(budget.generate(at(1000))).rejects.toMatchObject({ kind: 'timeout' });
    await expect(budget.generate(at(1000))).rejects.toMatchObject({ kind: 'timeout' });
    await expect(budget.generate(at(500))).rejects.toMatchObject({ kind: 'timeout' });
    expect(calls).toEqual(['row 1']);
    // Under the config's longer deadline it is a miss: planned as uncached, then sent.
    await expect(budget.cachedOnly(at())).rejects.toBeInstanceOf(Uncached);
    await expect(budget.generate(at())).resolves.toMatchObject({ output: { text: 'row 1' } });
    expect(calls).toEqual(['row 1', 'row 1']);
  });

  it('sends again for a different model id or prompt', async () => {
    const { budget, calls } = setup();
    await budget.generate(request('row 1'));
    await budget.generate(request('row 1', 'gpt-5.6-luna'));
    await budget.generate(request('row 2'));
    expect(calls).toEqual(['row 1', 'row 1', 'row 2']);
  });
});

describe('the day ledger', () => {
  it('holds the reservation while the request is out and the reported usage after it', async () => {
    const { dir, budget, ledgerAtCall } = setup();
    await budget.generate(request('row 1'));
    const during = ledgerAtCall[0] as { used: number; open: Record<string, number> };
    expect(during.used).toBe(0);
    expect(Object.values(during.open)).toEqual([WORST]);
    expect(ledger(dir)).toEqual({ used: SPENT, sent: 1, open: {} });
  });

  it('never sends a request whose worst case is above what is left', async () => {
    const { dir, budget, calls } = setup(WORST - 1);
    await expect(budget.generate(request('row 1'))).rejects.toBeInstanceOf(BudgetStop);
    expect(calls).toEqual([]);
    expect(existsSync(join(dir, 'ledger-2026-12-11.json'))).toBe(false);
  });

  it('carries over between runs on one UTC date and starts empty on the next', async () => {
    const first = setup();
    await first.budget.generate(request('row 1'));
    first.budget.release();
    const second = setup(1_000_000, first.dir);
    expect(second.budget.left()).toBe(1_000_000 - SPENT);
    await second.budget.generate(request('row 2'));
    expect(ledger(first.dir)).toMatchObject({ used: 2 * SPENT, sent: 2 });
    second.budget.release();

    clock = new Date('2026-12-12T00:00:01Z');
    const third = setup(1_000_000, first.dir);
    expect(third.budget.left()).toBe(1_000_000);
  });

  it('keeps the reservation of an attempt that fails without usage, and checks its retry again', async () => {
    // Room for one worst case and the reported usage of another, not for two worst cases.
    const { dir, budget, calls, failOnce } = setup(WORST + SPENT + WORST - 1);
    await budget.generate(request('row 1'));
    failOnce();
    await expect(budget.generate(request('row 2'))).rejects.toThrow('connection dropped');
    expect(Object.values(ledger(dir).open)).toEqual([WORST]);
    await expect(budget.generate(request('row 2'))).rejects.toBeInstanceOf(BudgetStop);
    expect(calls).toEqual(['row 1', 'row 2']);
  });

  it('releases the reservation of a rate-limited request, which was turned away unprocessed', async () => {
    const { dir, budget, failOnce } = setup();
    failOnce(new LlmError('rate_limit', 'slow down'));
    await expect(budget.generate(request('row 1'))).rejects.toMatchObject({ kind: 'rate_limit' });
    expect(ledger(dir)).toEqual({ used: 0, sent: 0, open: {} });
  });

  it('counts a reservation an earlier process left open', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'budget-'));
    writeFileSync(join(dir, 'ledger-2026-12-11.json'), JSON.stringify({ used: 0, sent: 0, open: { killed: WORST } }));
    const { budget, calls } = setup(2 * WORST - 1, dir);
    expect(budget.left()).toBe(WORST - 1);
    await expect(budget.generate(request('row 1'))).rejects.toBeInstanceOf(BudgetStop);
    expect(calls).toEqual([]);
  });
});

describe('the lock', () => {
  it('refuses a second process while the first holds it, and names the lock', async () => {
    const { dir } = setup();
    const second = fakeSeam(dir);
    expect(() => createBudget({ dir, maxTokens: 1_000_000, seam: second.seam, now: () => clock })).toThrow(
      new RegExp(`${join(dir, 'lock')}.*delete that file`),
    );
    expect(second.calls).toEqual([]);
  });

  it('releases the lock on SIGINT or SIGTERM, and stops listening once released', () => {
    const before = ['SIGINT', 'SIGTERM'].map((sig) => process.listenerCount(sig));
    const { budget } = setup();
    expect(['SIGINT', 'SIGTERM'].map((sig) => process.listenerCount(sig))).toEqual(before.map((n) => n + 1));
    budget.release();
    expect(['SIGINT', 'SIGTERM'].map((sig) => process.listenerCount(sig))).toEqual(before);
  });

  it('is free again once released', () => {
    const { dir, budget } = setup();
    budget.release();
    expect(existsSync(join(dir, 'lock'))).toBe(false);
    setup(1_000_000, dir);
  });
});

describe('runRows', () => {
  it('leaves the run unfinished when the judge call of the last row does not fit', async () => {
    // Each answered call leaves SPENT in the ledger. After three, what is left is below a worst
    // case, so the last row's generation is answered and its judge call is the one that stops.
    const { budget, calls } = setup(WORST + 2 * SPENT);
    const rows = ['row 1', 'row 2'];
    const { records, stop } = await runRows(rows, async (row) => {
      const generation = await budget.generate(request(row));
      const verdict = await budget.generate(request(`judge ${generation.output.text}`));
      return verdict.output.text;
    });
    expect(calls).toEqual(['row 1', 'judge row 1', 'row 2']);
    expect(records).toEqual(['judge row 1']);
    expect(stop).toBeInstanceOf(BudgetStop);
  });

  it('lets any other error through', async () => {
    await expect(runRows([1], async () => Promise.reject(new Error('bug')))).rejects.toThrow('bug');
  });
});

describe('the planning seam', () => {
  it('serves cached answers, reports uncached ones with their worst case, and sends nothing', async () => {
    const { dir, budget, calls } = setup(1);
    // With a budget of 1 token nothing could be sent; planning must not stop on that.
    const err = await budget.cachedOnly(request('row 1')).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Uncached);
    expect((err as Uncached).worstCase).toBe(WORST);
    expect(calls).toEqual([]);
    expect(existsSync(join(dir, 'ledger-2026-12-11.json'))).toBe(false);
  });

  it('counts a cached call as free', async () => {
    const { budget, calls } = setup();
    await budget.generate(request('row 1'));
    await expect(budget.cachedOnly(request('row 1'))).resolves.toMatchObject({ output: { text: 'row 1' } });
    expect(calls).toEqual(['row 1']);
  });
});
