// Records Reykunyu's analyses of the test cases and the eval sentences into test/fixtures/reykunyu/.
// Run with `npm run fixtures:record`; it replaces both files. With `-- --new` it only adds the
// ones that have no recording yet.
import { readFileSync } from 'node:fs';
import { normalize, withoutMarks } from '../src/core/normalize.ts';
import { loadNaviteri } from '../src/eval/dataset.ts';
import { readResponses, writeResponses } from '../src/morphology/cache.ts';
import { fetchFwew, mapResponse, type FwewResponse } from '../src/morphology/reykunyu.ts';
import type { Unit } from '../src/morphology/types.ts';

const dir = new URL('../test/fixtures/reykunyu/', import.meta.url);
const PAUSE_MS = 2000;

function describe(unit: Unit): string {
  const text = unit.tokens.join(' ');
  if (unit.kind === 'punctuation') return `${text}[punct]`;
  if (unit.parses.length === 0) return `${text}[?]`;
  const p = unit.parses.find((q) => q.exact) ?? unit.parses[0]!;
  const respelled = unit.respelled === null ? '' : ` respelled ${unit.respelled}`;
  return `${text}[${p.lemma}:${p.pos}${p.exact ? '' : ` ~${p.corrected}`}${respelled}]`;
}

// What the adapter asks for, and so what a recording is looked up by.
const asked = (line: string) => withoutMarks(normalize(line));

let sent = 0;
async function record(sentences: string[], unread = new Set<string>()): Promise<Map<string, FwewResponse>> {
  const out = new Map<string, FwewResponse>();
  for (const line of sentences) {
    const text = asked(line);
    if (sent++ > 0) await new Promise((r) => setTimeout(r, PAUSE_MS));
    const fetched = await fetchFwew(text);
    if (!fetched.ok) throw new Error(`"${text}": ${fetched.failure.reason}: ${fetched.failure.detail}`);
    const analysis = mapResponse(text, fetched.response);
    if (!analysis.ok) throw new Error(`"${text}": ${analysis.failure.detail}`);
    console.log(unread.has(line) ? '(a test row)' : analysis.units.map(describe).join(' '));
    out.set(text, fetched.response);
  }
  return out;
}

const casesFile = new URL('cases.json', dir);
const cases = readFileSync(new URL('cases.txt', dir), 'utf8').split('\n').filter(Boolean);
const evalFile = new URL('eval.json', dir);
const rows = loadNaviteri();
const sentences = rows.map((r) => r.navi);
const unread = new Set(rows.filter((r) => r.split === 'test').map((r) => r.navi));
if (process.argv.includes('--new')) {
  for (const [file, lines] of [[casesFile, cases], [evalFile, sentences]] as const) {
    const recorded = readResponses(file);
    const added = await record(lines.filter((s) => !recorded.has(asked(s))), unread);
    if (added.size > 0) writeResponses(file, new Map([...recorded, ...added]));
  }
} else {
  writeResponses(casesFile, await record(cases));
  writeResponses(evalFile, await record(sentences, unread));
}
