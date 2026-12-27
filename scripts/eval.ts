// Runs the eval. `--config reference` needs no key; `retrieval` (the keyword call) and `grounded` read
// OPENAI_API_KEY from the environment (loading .env.local first, if it exists) and never writes it.
// The ungrounded baseline ran at commit 24778a1, before the grounded prompt replaced its prompt;
// its results stay in eval/results/.
//
//   --set scored|probes        scored: held-out + recent for --target en, held-out for --target ko
//   --config reference|retrieval|grounded
//                              retrieval also runs the train rows, the split its mapping was tuned on
//   --model <id>               the candidate model (default: the production model)
//   --direction to_navi|from_navi
//   --target en|ko             the human language of a scored run
//   --split dev|test           the rows for tuning retrieval and the keyword prompt, and the rows kept
//                              unread to confirm it with; each has result files of its own (`-dev`)
//   --split train|heldout|recent
//                              an ad hoc subset; the result goes under .cache/eval/ (train: retrieval only)
//   --limit <n>                the first n rows; the result goes under .cache/eval/
//   --max-tokens <n>           the day's budget for this script's own spend (default 1,000,000)
//   --trial <n>                a repeat of a retrieval or grounded run (2 on), with its own cache entries and
//                              its own result file, `-trial<n>`
//   --rescore <result file>    judge a saved human to Na'vi run's candidates again with the current
//                              judge, making no generation, and rewrite its verdicts and metrics
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { MAX_OUTPUT_TOKENS, MODEL, RETRIEVAL_CAP } from '../src/config.ts';
import { EXAMPLE_COUNT, examplePool } from '../src/core/examples.ts';
import { generate as callOpenAI, LlmError } from '../src/core/llm.ts';
import { normalize } from '../src/core/normalize.ts';
import { SCHEMA_NAME as TRANSLATION_SCHEMA, typedKeywords } from '../src/core/pipeline.ts';
import { rulesBlock } from '../src/core/prompt.ts';
import { createBudget, DEFAULT_MAX_TOKENS, REQUEST_OVERHEAD, runRows, Uncached, type Budget, type RunUsage, type TimedSeam } from '../src/eval/budget.ts';
import { coverage } from '../src/eval/coverage.ts';
import { loadNaviteri, loadProbes } from '../src/eval/dataset.ts';
import { JUDGE_MODEL, KOREAN_PREFIX, NAVI_PREFIX } from '../src/eval/judge.ts';
import { latency, type ToNaviRecord } from '../src/eval/metrics.ts';
import { referenceReport, retrievalReport, runReport, type ReferenceRecord, type RetrievalRecord } from '../src/eval/report.ts';
import { attempt, hasUsableResult, rejudge, tapModels, workRow, type Row, type RunSpec } from '../src/eval/run.ts';
import { GAP_PREFIX, keywords as findKeywords, KEYWORD_SCHEMA_NAME } from '../src/lang/keywords.ts';
import { promptLine, type LexiconEntry } from '../src/lexicon/format.ts';
import { retrieve } from '../src/lexicon/retrieve.ts';
import { diskCache } from '../src/morphology/cache.ts';
import { fetchFwew, ReykunyuMorphology } from '../src/morphology/reykunyu.ts';
import { validate } from '../src/validate/index.ts';

const root = new URL('../', import.meta.url);
const path = (p: string) => new URL(p, root).pathname;

const REYKUNYU_PAUSE_MS = 1000;
const RATE_LIMIT_RETRIES = 3;
const RATE_LIMIT_PAUSE_MS = 20_000;
// List prices per 1M tokens (platform.openai.com/docs/models, read 2026-12-11; sol's 2026-12-26). Cache writes are
// billed at 1.25x the uncached input rate.
const PRICES: Record<string, { input: number; cached: number; output: number }> = {
  'gpt-6.1-sol': { input: 2, cached: 0.1, output: 10 },
  'gpt-5.6-terra': { input: 2, cached: 0.2, output: 12 },
  'gpt-5.6-luna': { input: 0.2, cached: 0.02, output: 1.2 },
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const fail = (message: string): never => {
  console.error(message);
  process.exit(1);
};

// --- Options.

const { values } = parseArgs({
  options: {
    set: { type: 'string', default: 'scored' },
    config: { type: 'string' },
    model: { type: 'string', default: MODEL },
    direction: { type: 'string' },
    target: { type: 'string', default: 'en' },
    split: { type: 'string' },
    limit: { type: 'string' },
    'max-tokens': { type: 'string', default: String(DEFAULT_MAX_TOKENS) },
    trial: { type: 'string', default: '1' },
    rescore: { type: 'string' },
  },
});
const oneOf = <T extends string>(name: string, value: string | undefined, allowed: readonly T[]): T =>
  allowed.includes(value as T) ? (value as T) : fail(`--${name} must be one of ${allowed.join(', ')} (got ${value ?? 'nothing'})`);
const positive = (name: string, value: string): number =>
  /^[1-9]\d*$/.test(value) ? Number(value) : fail(`--${name} must be a positive integer (got ${value})`);

const set = oneOf('set', values.set, ['scored', 'probes'] as const);
const rescoreFile = values.rescore ?? null;
const config = rescoreFile ? ('rescore' as const) : oneOf('config', values.config, ['reference', 'retrieval', 'grounded'] as const);
// Runs on Frommer's English and Na'vi, no probes and no translation.
const scoredOnly = config === 'reference' || config === 'retrieval';
const model = values.model;
const target = oneOf('target', values.target, ['en', 'ko'] as const);
const split = values.split === undefined ? null : oneOf('split', values.split, ['train', 'heldout', 'recent', 'dev', 'test'] as const);
const limit = values.limit === undefined ? null : positive('limit', values.limit);
const maxTokens = positive('max-tokens', values['max-tokens']);
const trial = positive('trial', values.trial);
if (trial > 1 && config !== 'grounded' && config !== 'retrieval') fail('--trial repeats a retrieval or grounded run');
// The example picker draws on train, so a train row would be shown its own answer.
if (split === 'train' && config === 'grounded') fail('train rows are the prompt\'s examples; they are never translated here');
const direction =
  scoredOnly || set === 'probes' || config === 'rescore'
    ? ('to_navi' as const)
    : oneOf('direction', values.direction, ['to_navi', 'from_navi'] as const);
if (scoredOnly && set === 'probes') fail(`the ${config} config runs on the scored set only: probes have no Na'vi`);
if (set === 'probes' && split !== null) fail('--split picks scored rows; probes have no splits');
if (set === 'probes' && values.direction === 'from_navi') fail('probes run human to Na\'vi only');
if (set === 'scored' && !scoredOnly && direction === 'to_navi' && target === 'ko') {
  fail("Korean to Na'vi has no reference translations; it is covered by the probes (--set probes)");
}

// --- Rows.

function plannedRows(): Row[] {
  const scoredSplits =
    split !== null ? [split] : config === 'retrieval' ? ['train', 'heldout', 'recent'] : target === 'ko' && config !== 'reference' ? ['heldout'] : ['heldout', 'recent'];
  let rows: Row[] =
    set === 'scored'
      ? loadNaviteri()
          .filter((r) => scoredSplits.includes(r.split))
          .map((r): Row => ({ kind: 'naviteri', id: r.id, group: r.split, data: r }))
      : loadProbes().map((r): Row => ({ kind: 'probe', id: r.id, group: r.lang, data: r }));
  if (limit !== null) rows = rows.slice(0, limit);
  return rows;
}
const rows = plannedRows();
// A set of its own, so a run over all of it is complete.
const ownSet = split === 'dev' || split === 'test';
const full = limit === null && (split === null || ownSet);
const suffix = `${ownSet ? `-${split}` : ''}${trial > 1 ? `-trial${trial}` : ''}`;

// --- Reykunyu, through the disk cache, with a pause before each uncached call.

mkdirSync(path('.cache/'), { recursive: true });
const reykunyuCache = diskCache(path('.cache/reykunyu.json'), async (sentence) => {
  await sleep(REYKUNYU_PAUSE_MS);
  return fetchFwew(sentence);
});
const morphology = new ReykunyuMorphology(reykunyuCache.source);
// Frommer's own Na'vi, from the recorded analyses: retrieval recall never calls Reykunyu.
const references = new ReykunyuMorphology(diskCache(path('test/fixtures/reykunyu/eval.json'), null).source);
const spec: RunSpec = { direction, target, model, morphology, references };

// The test rows stay unread, so only their totals are published; the rows go under .cache/eval/.
function writeResult(name: string, finished: boolean, body: object): void {
  if (split !== 'test') return writeFile(name, full && finished, finished, body);
  writeFile(name, false, finished, body);
  if (full && finished) writeFile(name, true, finished, { ...body, records: undefined });
}

function writeFile(name: string, published: boolean, finished: boolean, body: object): void {
  const dir = path(published ? 'eval/results/' : '.cache/eval/');
  mkdirSync(dir, { recursive: true });
  const file = `${dir}${name}.json`;
  // Beside the destination, then renamed over it, so an interruption never leaves partial JSON.
  writeFileSync(`${file}.${process.pid}.tmp`, `${JSON.stringify(body, null, 2)}\n`);
  renameSync(`${file}.${process.pid}.tmp`, file);
  console.log(
    published
      ? `\nWrote ${file}`
      : `\nWrote ${file} (${!finished ? 'an unfinished run' : split === 'test' ? 'the test rows, not to be read' : 'a partial run: --limit or --split'})`,
  );
}

// --- Reference: Frommer's own Na'vi through the validator.

async function runReference(): Promise<void> {
  const records: ReferenceRecord[] = [];
  try {
    for (const row of rows) {
      if (row.kind !== 'naviteri') return fail(`${row.id}: the reference config runs on Na'viteri rows only`);
      const navi = row.data.navi;
      const v = await validate(morphology, navi);
      reykunyuCache.flush();
      if (!v.ok) return fail(`${row.id}: Reykunyu could not check "${navi}": ${v.failure.reason}: ${v.failure.detail}`);
      const { errors, warnings, caseCheck, allExact } = v;
      records.push({ id: row.id, group: row.group, navi, errors, warnings, caseCheck, allExact });
    }
  } finally {
    reykunyuCache.flush();
  }
  const { summary, lines } = referenceReport(records, split !== 'test');
  console.log(`\n${lines.join('\n')}`);
  writeResult(`scored-reference${suffix}`, true, { set, config, ...(split ? { split } : {}), rows: rows.length, summary, records });
}

// --- Retrieval: Frommer's English through the keyword call and retrieval, no translation.

async function runRetrieval(): Promise<void> {
  requireKey();
  const budget = createBudget({ dir: path('.cache/llm/'), maxTokens, seam: callOpenAI, trial });
  const generate = tapModels(retrying(budget.generate), []);
  const { records, stop } = await runRows(rows, async (row): Promise<RetrievalRecord> => {
    if (row.kind !== 'naviteri') return fail(`${row.id}: the retrieval config runs on Na'viteri rows only`);
    const reference = await validate(references, row.data.navi);
    if (!reference.ok) return fail(`${row.id}: no recorded analysis of "${row.data.navi}": ${reference.failure.detail}`);
    // As the pipeline does it: normalized input, the model's keywords, then retrieval.
    const input = normalize(row.data.en);
    // A failed call finds nothing, so its row stays in the count with every lemma missed.
    const call = await attempt(() => findKeywords(input, { generate, model }));
    if (call.failure) console.log(`  ${row.id}: the keyword call failed (${call.failure.kind})`);
    const keywords = call.value ?? [];
    const { entries, unmatched } = retrieve(keywords, typedKeywords(keywords, input));
    return {
      id: row.id,
      group: row.group,
      en: row.data.en,
      ...(call.failure ? { failure: call.failure } : {}),
      keywords: keywords.map((k) => k.word),
      unmatched,
      entries: entries.length,
      retrieved: entries.map((e) => e.word),
      coverage: coverage(reference, entries),
    };
  });
  if (stop) console.log(`\nStopped after ${records.length} of ${rows.length} rows: ${stop.message}`);
  const { summary, lines } = retrievalReport(records);
  console.log(`\n${lines.join('\n')}`);
  const usage = budget.usage();
  printUsage(usage, budget);
  // Another model's keywords go to a file of their own, beside the production model's.
  // The files without a model in their name are terra's, production's model when they were made.
  writeResult(`scored-retrieval${model === 'gpt-5.6-terra' ? '' : `-${model}`}${suffix}`, stop === null, { set, config, model, ...(split ? { split } : {}), rows: records.length, ...(stop ? { stop: stop.message } : {}), summary, usage, records });
  budget.release();
  if (stop) process.exitCode = 2;
}

// --- LLM configs.

// A rate limit is retried here, after a pause; each retry is a new request to the budget.
function retrying(seam: TimedSeam): TimedSeam {
  return async (request) => {
    for (let attempt = 0; ; attempt++) {
      try {
        return await seam(request);
      } catch (error) {
        if (!(error instanceof LlmError) || error.kind !== 'rate_limit' || attempt >= RATE_LIMIT_RETRIES) throw error;
        console.log(`  rate limited; retry ${attempt + 1} of ${RATE_LIMIT_RETRIES} in ${RATE_LIMIT_PAUSE_MS / 1000} s`);
        await sleep(RATE_LIMIT_PAUSE_MS);
      }
    }
  };
}

// A judge call whose candidate is not known yet is counted at the largest the limits allow:
// its fixed part plus a candidate as long as the generation's output limit. A token is at most
// 4 bytes of UTF-8 text; the Na'vi judge reads an analysis instead, taken at up to 8 bytes for
// each token of the sentence it describes.
const BYTES_PER_TOKEN = 4;
const ANALYSIS_BYTES_PER_TOKEN = 8;

// A generation waits on its row's keywords, so it is counted at the largest the limits
// allow: the rules block, the cap's worth of the longest entry lines, the longest examples and
// the input, at a byte a token.
const longest = (xs: number[], n: number) => xs.sort((a, b) => b - a).slice(0, n).reduce((a, b) => a + b, 0);
let entriesBound: number | null = null;
function longestEntries(): number {
  const lexicon = () => JSON.parse(readFileSync(path('data/lexicon.json'), 'utf8')) as LexiconEntry[];
  return (entriesBound ??= longest(lexicon().map((e) => Buffer.byteLength(promptLine(e)) + 1), RETRIEVAL_CAP));
}
let groundedBound: number | null = null;
function generationBound(row: Row): number {
  if (groundedBound === null) {
    const lines = longestEntries();
    const examples = longest(examplePool().map((e) => Buffer.byteLength(`English: ${e.en}\nNa'vi: ${e.navi}\n\n`)), EXAMPLE_COUNT);
    // 512 bytes for the content's own framing and the language note.
    groundedBound = Buffer.byteLength(rulesBlock()) + lines + examples + 512 + REQUEST_OVERHEAD + MAX_OUTPUT_TOKENS;
  }
  return groundedBound + Buffer.byteLength(row.kind === 'probe' ? row.data.text : row.data.en);
}

// Before a run: what the calls not in the cache would need, beside what is left today.
async function planningEstimate(budget: Budget): Promise<void> {
  const judgeBound = (row: Row): number => {
    if (row.kind !== 'naviteri' || (direction === 'from_navi' && target === 'en')) return 0;
    const prefix = direction === 'to_navi' ? NAVI_PREFIX : KOREAN_PREFIX;
    const candidate = (direction === 'to_navi' ? ANALYSIS_BYTES_PER_TOKEN : BYTES_PER_TOKEN) * MAX_OUTPUT_TOKENS;
    return Buffer.byteLength(prefix + row.data.en) + candidate + REQUEST_OVERHEAD + MAX_OUTPUT_TOKENS;
  };
  let known = 0;
  let knownTokens = 0;
  let dependent = 0;
  let dependentTokens = 0;
  try {
    for (const row of rows) {
      try {
        await workRow(row, budget.cachedOnly, spec);
      } catch (error) {
        if (!(error instanceof Uncached)) throw error;
        known++;
        knownTokens += error.worstCase;
        const name = error.request.schemaName;
        // A generation into Na'vi may be sent back once: the same prompt with the answer, what was
        // found wrong with it (taken as no longer than the answer), the entries looked up again for
        // what it left out and the instructions (2 KB). The keyword call for those comes before it.
        // An uncached call that is itself the repair is counted so too, which only overstates it.
        // The judge of the answer is counted wherever it is still to come, after a description call
        // too; the description calls themselves (src/core/describe.ts) are not, as the budget checks
        // each call it makes.
        const isGaps = error.request.prefix === GAP_PREFIX;
        const generation = name === TRANSLATION_SCHEMA ? error.worstCase : name === KEYWORD_SCHEMA_NAME ? generationBound(row) : 0;
        const repair = direction === 'to_navi' && generation > 0 ? generation + 2 * BYTES_PER_TOKEN * MAX_OUTPUT_TOKENS + longestEntries() + 2048 : 0;
        const gaps = repair > 0 && !isGaps ? Buffer.byteLength(GAP_PREFIX + (row.kind === 'probe' ? row.data.text : row.data.en)) + (BYTES_PER_TOKEN + 1) * MAX_OUTPUT_TOKENS + REQUEST_OVERHEAD : 0;
        const describing = ['plan', 'phrases', 'guess'].includes(name);
        const bound = gaps + repair + (generation > 0 || describing ? judgeBound(row) : 0) + (name === KEYWORD_SCHEMA_NAME && !isGaps ? generation : 0);
        if (bound > 0) {
          dependent++;
          dependentTokens += bound;
        }
      }
    }
  } finally {
    reykunyuCache.flush();
  }
  const n = (x: number) => x.toLocaleString('en-US');
  console.log(`Plan: ${rows.length} rows, ${set} set, ${config}, ${model}, ${direction}, target ${set === 'probes' ? 'per probe' : target}.`);
  console.log(`  uncached calls with a known prompt: ${known}, worst case ${n(knownTokens)} tokens`);
  console.log(`  rows with calls whose prompt depends on an answer (a judge, a generation, a repair): ${dependent}, up to ${n(dependentTokens)} tokens, not counting the description of what is left out`);
  console.log(`  left of today's budget (UTC ${new Date().toISOString().slice(0, 10)}): ${n(budget.left())} of ${n(maxTokens)}`);
}

function cost(usage: Record<string, RunUsage>): number | null {
  let dollars = 0;
  for (const [id, u] of Object.entries(usage)) {
    const price = Object.entries(PRICES).find(([prefix]) => id.startsWith(prefix))?.[1];
    if (!price) return null;
    dollars += (u.uncachedInput * price.input + u.cachedInput * price.cached + u.cacheWrite * price.input * 1.25 + u.output * price.output) / 1e6;
  }
  return dollars;
}

function requireKey(): void {
  if (existsSync(path('.env.local'))) process.loadEnvFile(path('.env.local'));
  if (!process.env.OPENAI_API_KEY) fail('OPENAI_API_KEY is not set (only the reference config needs none)');
}

function printUsage(usage: Record<string, RunUsage>, budget: Budget): number | null {
  const dollars = cost(usage);
  console.log('\nTokens this run (input = uncached + cached + cache writes):');
  for (const [id, u] of Object.entries(usage)) {
    console.log(
      `  ${id}: ${u.sent} sent, ${u.fromCache} from the cache; uncached input ${u.uncachedInput}, cached input ${u.cachedInput}, cache writes ${u.cacheWrite}, output ${u.output}, total ${u.total}`,
    );
  }
  console.log(`  at list price: ${dollars === null ? 'no price listed for a model' : `$${dollars.toFixed(4)}`} (free within the shared-data daily pool)`);
  console.log(`  left of today's budget: ${budget.left().toLocaleString('en-US')}`);
  return dollars;
}

// --- Rescore: a saved human to Na'vi run judged again; its candidates and generation usage stay.

async function runRescore(file: string): Promise<void> {
  requireKey();
  const saved = JSON.parse(readFileSync(file, 'utf8')) as { direction: string; target: string; records: ToNaviRecord[] } & Record<string, unknown>;
  if (saved.direction !== 'to_navi') fail(`${file}: only a human to Na'vi run has Na'vi verdicts to rescore`);
  const budget = createBudget({ dir: path('.cache/llm/'), maxTokens, seam: callOpenAI });
  const { records, stop } = await (async () => {
    try {
      return await runRows(saved.records, async (record) => {
        const again = await rejudge(record, retrying(budget.generate), morphology);
        reykunyuCache.flush();
        if (again.judged) console.log(`  ${record.id}: ${record.judged?.verdict ?? '-'} -> ${again.judged.verdict}`);
        return again;
      });
    } finally {
      reykunyuCache.flush();
    }
  })();
  if (stop) console.log(`\nStopped after ${records.length} of ${saved.records.length} rows: ${stop.message}`);
  const { metrics, lines } = runReport(records, 'to_navi', 'en');
  console.log(`\n${lines.join('\n')}`);
  const usage = budget.usage();
  printUsage(usage, budget);
  // A stopped or unusable rescore writes nothing: its input is the saved run.
  if (stop !== null || !hasUsableResult(records)) {
    console.log('\nNo usable rescore: the saved run is untouched.');
    budget.release();
    process.exitCode = 2;
    return;
  }
  // The run's own usage stays as it was; the judge calls of the rescore are recorded beside it.
  const body = { ...saved, judgeModel: JUDGE_MODEL, metrics, latency: latency(records), records, rescored: { date: new Date().toISOString(), usage } };
  writeFileSync(`${file}.${process.pid}.tmp`, `${JSON.stringify(body, null, 2)}\n`);
  renameSync(`${file}.${process.pid}.tmp`, file);
  console.log(`\nWrote ${file}`);
  budget.release();
}

async function runModel(): Promise<void> {
  requireKey();
  const budget = createBudget({ dir: path('.cache/llm/'), maxTokens, seam: callOpenAI, trial });

  await planningEstimate(budget);

  const { records, stop } = await (async () => {
    try {
      return await runRows(rows, async (row) => {
        const record = await workRow(row, retrying(budget.generate), spec);
        reykunyuCache.flush();
        const outcome = record.result ? record.result.status : `failed (${record.failure?.kind})`;
        const repaired = record.direction === 'to_navi' && record.repair ? `, repair ${record.repair.outcome}` : '';
        const verdict = record.judged ? `, ${record.judged.verdict}` : '';
        const score = record.direction === 'from_navi' && record.chrf !== null ? `, chrF ${record.chrf.toFixed(1)}` : '';
        console.log(`  ${row.id}: ${outcome}${repaired}${verdict}${score}`);
        return record;
      });
    } finally {
      reykunyuCache.flush();
    }
  })();

  if (stop) console.log(`\nStopped after ${records.length} of ${rows.length} rows: ${stop.message}`);
  const { metrics, lines } = runReport(records, direction, target);
  console.log(`\n${lines.join('\n')}`);
  const times = latency(records);
  const secs = (ms: number | null) => (ms === null ? '-' : `${(ms / 1000).toFixed(1)} s`);
  console.log('\nWall time per answered call (replayed calls keep their original time):');
  for (const [call, l] of Object.entries(times)) {
    if (l.n > 0) console.log(`  ${call}: n=${l.n}, mean ${secs(l.meanMs)}, max ${secs(l.maxMs)}`);
  }
  const usage = budget.usage();
  const dollars = printUsage(usage, budget);

  const name = `${set}-${config}-${model}-${direction}-${set === 'probes' ? 'mixed' : target}${suffix}`;
  const finished = stop === null && hasUsableResult(records);
  if (stop === null && !finished) console.log('\nEvery call failed: nothing is published (eval/results/ untouched).');
  writeResult(name, finished, {
    set,
    config,
    model,
    judgeModel: JUDGE_MODEL,
    direction,
    target: set === 'probes' ? 'mixed' : target,
    ...(trial > 1 ? { trial } : {}),
    planned: rows.length,
    finished,
    stop: stop?.message ?? null,
    usage,
    costAtListPrice: dollars,
    metrics,
    latency: times,
    records,
  });
  budget.release();
  if (stop || !finished) process.exitCode = 2;
}

if (rescoreFile) await runRescore(rescoreFile);
else if (config === 'reference') await runReference();
else if (config === 'retrieval') await runRetrieval();
else await runModel();
