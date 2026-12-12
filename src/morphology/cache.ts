import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { normalize } from '../core/normalize.ts';
import { fwewResponse, mapResponse, type FwewResponse, type ResponseSource } from './reykunyu.ts';
import type { Analysis, Morphology } from './types.ts';

// In-memory and bounded, for the function. A failure is returned but never stored.
export class LruMorphology implements Morphology {
  private readonly entries = new Map<string, Analysis>();
  private readonly inner: Morphology;
  private readonly capacity: number;

  constructor(inner: Morphology, capacity: number) {
    this.inner = inner;
    this.capacity = capacity;
  }

  async analyze(sentence: string): Promise<Analysis> {
    const key = normalize(sentence);
    const hit = this.entries.get(key);
    if (hit) {
      // Map keeps insertion order, so re-inserting marks the entry most recently used.
      this.entries.delete(key);
      this.entries.set(key, hit);
      return hit;
    }
    const analysis = await this.inner.analyze(key);
    if (analysis.ok) {
      this.entries.set(key, analysis);
      if (this.entries.size > this.capacity) this.entries.delete(this.entries.keys().next().value!);
    }
    return analysis;
  }
}

const responseFile = z.record(z.string(), fwewResponse);

export function readResponses(file: string | URL): Map<string, FwewResponse> {
  if (!existsSync(file)) return new Map();
  return new Map(Object.entries(responseFile.parse(JSON.parse(readFileSync(file, 'utf8')))));
}

// One sentence per line: a third the size of indented JSON, and a re-recording diffs by sentence.
// Written beside the target and renamed over it, so a crash never leaves half a file.
export function writeResponses(file: string | URL, responses: Map<string, FwewResponse>): void {
  const lines = [...responses].map(([sentence, response]) => `${JSON.stringify(sentence)}: ${JSON.stringify(response)}`);
  const temp = `${file instanceof URL ? fileURLToPath(file) : file}.${process.pid}.tmp`;
  writeFileSync(temp, `{\n${lines.join(',\n')}\n}\n`);
  renameSync(temp, file);
}

// One JSON file of trimmed responses keyed by the normalized sentence, for eval runs and tests.
// Without a live source it replays only: a sentence it has no record of throws instead of
// reaching the network. New responses are kept in memory until `flush()`, which the caller runs
// at the end of a run (and between rows, if it wants less to refetch after a crash). A failure,
// including a response whose units don't line up with the sentence, is returned but never stored.
export function diskCache(file: string | URL, live: ResponseSource | null) {
  const responses = readResponses(file);
  let dirty = false;
  const source: ResponseSource = async (sentence) => {
    const hit = responses.get(sentence);
    if (hit) return { ok: true, response: hit };
    if (!live) throw new Error(`no recorded Reykunyu response for "${sentence}" in ${file}`);
    const fetched = await live(sentence);
    if (!fetched.ok) return fetched;
    const mapped = mapResponse(sentence, fetched.response);
    if (!mapped.ok) return mapped;
    responses.set(sentence, fetched.response);
    dirty = true;
    return fetched;
  };
  const flush = () => {
    if (dirty) writeResponses(file, responses);
    dirty = false;
  };
  return { source, flush };
}
