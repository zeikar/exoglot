import { existsSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { diskCache, LruMorphology } from './cache.ts';
import type { Fetched, FwewResponse } from './reykunyu.ts';
import type { Analysis, Morphology } from './types.ts';

const response = (word: string): FwewResponse => [{ tìpawm: word, "sì'eyng": [], aysämok: [] }];
const failure: Fetched & Analysis = { ok: false, failure: { reason: 'network', detail: 'down' } };

// Counts calls per sentence; fails every sentence listed in `down`.
function counting(down: string[] = []): Morphology & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    async analyze(sentence) {
      calls.push(sentence);
      return down.includes(sentence) ? failure : { ok: true, units: [] };
    },
  };
}

describe('LruMorphology', () => {
  it('evicts the least recently used sentence', async () => {
    const inner = counting();
    const lru = new LruMorphology(inner, 2);
    await lru.analyze('a');
    await lru.analyze('b');
    await lru.analyze('a'); // a is now the most recent, so c evicts b
    await lru.analyze('c');
    await lru.analyze('a');
    await lru.analyze('b');
    expect(inner.calls).toEqual(['a', 'b', 'c', 'b']);
  });

  it('keys by the normalized sentence', async () => {
    const inner = counting();
    const lru = new LruMorphology(inner, 2);
    await lru.analyze('oel  ngati kameie ');
    await lru.analyze('oel ngati kameie');
    expect(inner.calls).toEqual(['oel ngati kameie']);
  });

  it('does not store a failure', async () => {
    const inner = counting(['a']);
    const lru = new LruMorphology(inner, 2);
    expect(await lru.analyze('a')).toEqual(failure);
    await lru.analyze('a');
    expect(inner.calls).toEqual(['a', 'a']);
  });
});

describe('diskCache', () => {
  const tempFile = () => join(mkdtempSync(join(tmpdir(), 'exoglot-')), 'responses.json');
  const live = async (s: string): Promise<Fetched> => ({ ok: true, response: response(s) });

  it('keeps a live response until flush, then replays it from the file', async () => {
    const file = tempFile();
    const cache = diskCache(file, live);
    expect(await cache.source('kame')).toEqual({ ok: true, response: response('kame') });
    expect(existsSync(file)).toBe(false);
    cache.flush();
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ kame: response('kame') });
    expect(readdirSync(dirname(file))).toEqual(['responses.json']);
    expect(await diskCache(file, null).source('kame')).toEqual({ ok: true, response: response('kame') });
  });

  it('throws on a miss in replay-only mode', async () => {
    await expect(diskCache(tempFile(), null).source('kame')).rejects.toThrow(/no recorded Reykunyu response/);
  });

  it('does not store a failure', async () => {
    const file = tempFile();
    const cache = diskCache(file, async () => failure);
    expect(await cache.source('kame')).toEqual(failure);
    cache.flush();
    await expect(diskCache(file, null).source('kame')).rejects.toThrow();
  });

  it('does not store a response whose units miss part of the sentence', async () => {
    const file = tempFile();
    const cache = diskCache(file, async () => ({ ok: true, response: response('oel') }));
    expect(await cache.source('oel ngati')).toMatchObject({ ok: false, failure: { reason: 'shape' } });
    cache.flush();
    await expect(diskCache(file, null).source('oel ngati')).rejects.toThrow();
  });
});
