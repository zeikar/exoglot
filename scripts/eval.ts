// Runs the eval. `--config reference` and `--config retrieval` need no key; `grounded` reads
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
//   --split heldout|recent     an ad hoc subset; the result goes under .cache/eval/
//   --limit <n>                the first n rows; the result goes under .cache/eval/
//   --max-tokens <n>           the day's budget for this script's own spend (default 1,000,000)
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { MAX_OUTPUT_TOKENS, MODEL, RETRIEVAL_CAP } from '../src/config';
import { EXAMPLE_COUNT, examplePool } from '../src/core/examples';
import { generate as callOpenAI, LlmError } from '../src/core/llm';
import { normalize } from '../src/core/normalize';
import { SCHEMA_NAME as TRANSLATION_SCHEMA } from '../src/core/pipeline';
import { rulesBlock } from '../src/core/prompt';
import { createBudget, DEFAULT_MAX_TOKENS, REQUEST_OVERHEAD, runRows, Uncached, type Budget, type RunUsage, type TimedSeam } from '../src/eval/budget';
import { coverage } from '../src/eval/coverage';
import { loadNaviteri, loadProbes } from '../src/eval/dataset';
import { JUDGE_MODEL, KOREAN_PREFIX, NAVI_PREFIX } from '../src/eval/judge';
import { latency } from '../src/eval/metrics';
import { referenceReport, retrievalReport, runReport, type ReferenceRecord, type RetrievalRecord } from '../src/eval/report';
import { workRow, type Row, type RunSpec } from '../src/eval/run';
import { englishKeywords } from '../src/lang/en';
import { KEYWORD_SCHEMA_NAME } from '../src/lang/ko';
import { promptLine, type LexiconEntry } from '../src/lexicon/format';
import { retrieve } from '../src/lexicon/retrieve';
import { diskCache } from '../src/morphology/cache';
import { fetchFwew, ReykunyuMorphology } from '../src/morphology/reykunyu';
import { validate } from '../src/validate';

const root = new URL('../', import.meta.url);
const path = (p: string) => new URL(p, root).pathname;

const REYKUNYU_PAUSE_MS = 1000;
const RATE_LIMIT_RETRIES = 3;
const RATE_LIMIT_PAUSE_MS = 20_000;
// List prices per 1M tokens (platform.openai.com/docs/models, read 2026-12-11). Cache writes are
// billed at 1.25x the uncached input rate.
const PRICES: Record<string, { input: number; cached: number; output: number }> = {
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
  },
});
const oneOf = <T extends string>(name: string, value: string | undefined, allowed: readonly T[]): T =>
  allowed.includes(value as T) ? (value as T) : fail(`--${name} must be one of ${allowed.join(', ')} (got ${value ?? 'nothing'})`);
const positive = (name: string, value: string): number =>
  /^[1-9]\d*$/.test(value) ? Number(value) : fail(`--${name} must be a positive integer (got ${value})`);

const set = oneOf('set', values.set, ['scored', 'probes'] as const);
const config = oneOf('config', values.config, ['reference', 'retrieval', 'grounded'] as const);
const keyless = config === 'reference' || config === 'retrieval';
const model = values.model;
const target = oneOf('target', values.target, ['en', 'ko'] as const);
const split = values.split === undefined ? null : oneOf('split', values.split, ['heldout', 'recent'] as const);
const limit = values.limit === undefined ? null : positive('limit', values.limit);
const maxTokens = positive('max-tokens', values['max-tokens']);
const direction =
  keyless || set === 'probes'
    ? ('to_navi' as const)
    : oneOf('direction', values.direction, ['to_navi', 'from_navi'] as const);
if (keyless && set === 'probes') fail(`the ${config} config runs on the scored set only: probes have no Na'vi`);
if (set === 'probes' && values.direction === 'from_navi') fail('probes run human to Na\'vi only');
if (set === 'scored' && !keyless && direction === 'to_navi' && target === 'ko') {
  fail("Korean to Na'vi has no reference translations; it is covered by the probes (--set probes)");
}

// --- Rows.

function plannedRows(): Row[] {
  const scoredSplits =
    config === 'retrieval' ? ['train', 'heldout', 'recent'] : target === 'ko' && config !== 'reference' ? ['heldout'] : ['heldout', 'recent'];
  let rows: Row[] =
    set === 'scored'
      ? loadNaviteri()
          .filter((r) => scoredSplits.includes(r.split) && (split === null || r.split === split))
          .map((r): Row => ({ kind: 'naviteri', id: r.id, group: r.split, data: r }))
      : loadProbes().map((r): Row => ({ kind: 'probe', id: r.id, group: r.lang, data: r }));
  if (limit !== null) rows = rows.slice(0, limit);
  return rows;
}
const rows = plannedRows();
const full = limit === null && split === null;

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

function writeResult(name: string, finished: boolean, body: object): void {
  const published = full && finished;
  const dir = path(published ? 'eval/results/' : '.cache/eval/');
  mkdirSync(dir, { recursive: true });
  const file = `${dir}${name}.json`;
  writeFileSync(file, `${JSON.stringify(body, null, 2)}\n`);
  console.log(
    published
      ? `\nWrote ${file}`
      : `\nWrote ${file} (${finished ? 'a partial run: --limit or --split' : 'an unfinished run'}; eval/results/ untouched)`,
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
  const { summary, lines } = referenceReport(records);
  console.log(`\n${lines.join('\n')}`);
  writeResult('scored-reference', true, { set, config, rows: rows.length, summary, records });
}

// --- Retrieval: Frommer's English through the English mapping and retrieval, no model call.

async function runRetrieval(): Promise<void> {
  const records: RetrievalRecord[] = [];
  for (const row of rows) {
    if (row.kind !== 'naviteri') return fail(`${row.id}: the retrieval config runs on Na'viteri rows only`);
    const reference = await validate(references, row.data.navi);
    if (!reference.ok) return fail(`${row.id}: no recorded analysis of "${row.data.navi}": ${reference.failure.detail}`);
    // As the pipeline does it: normalized input, the English adapter's keywords, then retrieval.
    const input = normalize(row.data.en);
    const keywords = englishKeywords(input);
    const { entries, unmatched } = retrieve(keywords, input);
    records.push({
      id: row.id,
      group: row.group,
      en: row.data.en,
      keywords: keywords.map((k) => k.word),
      unmatched,
      entries: entries.length,
      retrieved: entries.map((e) => e.word),
      coverage: coverage(reference, entries),
    });
  }
  const { summary, lines } = retrievalReport(records);
  console.log(`\n${lines.join('\n')}`);
  writeResult('scored-retrieval', true, { set, config, rows: rows.length, summary, records });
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

// A Korean row's generation waits on its keywords, so it is counted at the largest the limits
// allow: the rules block, the cap's worth of the longest entry lines, the longest examples and
// the input, at a byte a token.
let groundedBound: number | null = null;
function koreanGenerationBound(row: Row): number {
  if (groundedBound === null) {
    const lexicon = JSON.parse(readFileSync(path('data/lexicon.json'), 'utf8')) as LexiconEntry[];
    const longest = (xs: number[], n: number) => xs.sort((a, b) => b - a).slice(0, n).reduce((a, b) => a + b, 0);
    const lines = longest(lexicon.map((e) => Buffer.byteLength(promptLine(e)) + 1), RETRIEVAL_CAP);
    const examples = longest(examplePool().map((e) => Buffer.byteLength(`English: ${e.en}\nNa'vi: ${e.navi}\n\n`)), EXAMPLE_COUNT);
    // 512 bytes for the content's own framing and the language note.
    groundedBound = Buffer.byteLength(rulesBlock()) + lines + examples + 512 + REQUEST_OVERHEAD + MAX_OUTPUT_TOKENS;
  }
  return groundedBound + Buffer.byteLength(row.kind === 'probe' ? row.data.text : '');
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
        const bound = name === TRANSLATION_SCHEMA ? judgeBound(row) : name === KEYWORD_SCHEMA_NAME ? koreanGenerationBound(row) : 0;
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
  console.log(`  calls whose prompt depends on an answer (a judge, a Korean generation): ${dependent}, up to ${n(dependentTokens)} tokens`);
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

async function runModel(): Promise<void> {
  if (existsSync(path('.env.local'))) process.loadEnvFile(path('.env.local'));
  if (!process.env.OPENAI_API_KEY) fail('OPENAI_API_KEY is not set (the reference and retrieval configs need none)');
  const budget = createBudget({ dir: path('.cache/llm/'), maxTokens, seam: callOpenAI });

  await planningEstimate(budget);

  const { records, stop } = await (async () => {
    try {
      return await runRows(rows, async (row) => {
        const record = await workRow(row, retrying(budget.generate), spec);
        reykunyuCache.flush();
        const outcome = record.result ? record.result.status : `failed (${record.failure?.kind})`;
        const verdict = record.judged ? `, ${record.judged.verdict}` : '';
        const score = record.direction === 'from_navi' && record.chrf !== null ? `, chrF ${record.chrf.toFixed(1)}` : '';
        console.log(`  ${row.id}: ${outcome}${verdict}${score}`);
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
  const dollars = cost(usage);
  console.log('\nTokens this run (input = uncached + cached + cache writes):');
  for (const [id, u] of Object.entries(usage)) {
    console.log(
      `  ${id}: ${u.sent} sent, ${u.fromCache} from the cache; uncached input ${u.uncachedInput}, cached input ${u.cachedInput}, cache writes ${u.cacheWrite}, output ${u.output}, total ${u.total}`,
    );
  }
  console.log(`  at list price: ${dollars === null ? 'no price listed for a model' : `$${dollars.toFixed(4)}`} (free within the shared-data daily pool)`);
  console.log(`  left of today's budget: ${budget.left().toLocaleString('en-US')}`);

  const name = `${set}-${config}-${model}-${direction}-${set === 'probes' ? 'mixed' : target}`;
  writeResult(name, stop === null, {
    set,
    config,
    model,
    judgeModel: JUDGE_MODEL,
    direction,
    target: set === 'probes' ? 'mixed' : target,
    planned: rows.length,
    finished: stop === null,
    stop: stop?.message ?? null,
    usage,
    costAtListPrice: dollars,
    metrics,
    latency: times,
    records,
  });
  budget.release();
  if (stop) process.exitCode = 2;
}

if (config === 'reference') await runReference();
else if (config === 'retrieval') await runRetrieval();
else await runModel();
