// Snapshots Reykunyu's words.json into data/. Run with `npm run build:lexicon`.
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { USER_AGENT, REYKUNYU_URL } from '../src/config.ts';
import { trimEntry, type LexiconEntry, type RawEntry } from '../src/lexicon/format.ts';

const source = `${REYKUNYU_URL}/words.json`;
const dataDir = new URL('../data/', import.meta.url);

const res = await fetch(source, { headers: { 'User-Agent': USER_AGENT } });
if (res.status !== 200) throw new Error(`${source} answered ${res.status}`);
const body = Buffer.from(await res.arrayBuffer());
const words: unknown = JSON.parse(body.toString('utf8'));
if (!Array.isArray(words)) throw new Error(`${source} did not return an array`);

const lexicon: LexiconEntry[] = [];
for (const raw of words as RawEntry[]) {
  const entry = trimEntry(raw);
  if (entry) lexicon.push(entry);
}

mkdirSync(dataDir, { recursive: true });
writeFileSync(new URL('reykunyu-words.json', dataDir), body);
writeFileSync(new URL('lexicon.json', dataDir), JSON.stringify(lexicon) + '\n');
writeFileSync(
  new URL('SNAPSHOT.json', dataDir),
  JSON.stringify(
    {
      source,
      downloaded: new Date().toISOString().slice(0, 10),
      entries: words.length,
      lexiconEntries: lexicon.length,
      sha256: createHash('sha256').update(body).digest('hex'),
      dialect:
        'words.json has no dialect field, so no entry is dropped as Reef-only. Reef material appears only in source citations and translations.',
      trimmed: 'lexicon.json leaves out unofficial entries and entries with no English translation.',
    },
    null,
    2,
  ) + '\n',
);
console.log(`downloaded ${words.length} entries, wrote ${lexicon.length} to data/lexicon.json`);
