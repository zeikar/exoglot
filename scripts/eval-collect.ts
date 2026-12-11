// Prints candidate Na'vi/English pairs from given Na'viteri posts for hand review.
// Usage: npm run eval:collect -- <post-url>...
// Each post is fetched once and kept under .cache/naviteri/; nothing is written into eval/.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const cacheDir = new URL('../.cache/naviteri/', import.meta.url);
const PAUSE_MS = 3000;
const GENERIC_UA = 'Mozilla/5.0 (compatible; personal-research-script)';

const entities: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&nbsp;': ' ',
  '&#8217;': '’',
  '&#8216;': '‘',
  '&#8220;': '“',
  '&#8221;': '”',
  '&#8211;': '–',
  '&#8212;': '—',
};

function decode(text: string): string {
  return text
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&[a-z]+;|&#\d+;/g, (m) => entities[m] ?? m);
}

function cachePath(url: string): URL {
  return new URL(`${createHash('sha256').update(url).digest('hex').slice(0, 16)}.html`, cacheDir);
}

async function fetchPost(url: string): Promise<{ html: string; fromCache: boolean }> {
  const path = cachePath(url);
  if (existsSync(path)) return { html: readFileSync(path, 'utf8'), fromCache: true };
  const res = await fetch(url, { headers: { 'User-Agent': GENERIC_UA } });
  if (res.status !== 200) throw new Error(`${url} answered ${res.status}`);
  const html = await res.text();
  mkdirSync(cacheDir, { recursive: true });
  writeFileSync(path, html);
  return { html, fromCache: false };
}

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

function postDate(html: string): string {
  const m = /class="entry-date">([A-Za-z]+) (\d+), (\d{4})</.exec(html);
  if (!m) throw new Error('no entry-date found');
  const month = MONTHS.indexOf(m[1]!) + 1;
  if (month === 0) throw new Error(`unknown month ${m[1]}`);
  return `${m[3]}-${String(month).padStart(2, '0')}-${m[2]!.padStart(2, '0')}`;
}

function entryContent(html: string): string {
  const start = html.indexOf('<div class="entry-content">');
  const end = html.indexOf('<!-- .entry-content -->');
  if (start < 0 || end < 0) throw new Error('no entry-content found');
  return html.slice(start, end);
}

// A candidate is a paragraph whose first line is Na'vi (bold or plain) and a later line holds a
// quoted or parenthesised English translation. Review each against the post before keeping it.
function candidates(content: string): Array<{ navi: string; en: string }> {
  const out: Array<{ navi: string; en: string }> = [];
  for (const p of content.match(/<p[\s\S]*?<\/p>/g) ?? []) {
    const lines = decode(
      p
        // The "Tìng mikyun" audio links sit inside the sentence paragraphs.
        .replace(/<a[^>]*\.mp3[^>]*>[\s\S]*?<\/a>/g, '')
        .replace(/<br\s*\/?>/g, '\n')
        .replace(/<[^>]+>/g, ''),
    )
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length < 2) continue;
    const en = lines.slice(1).join(' ');
    if (/^[‘’'(“"]/.test(en)) out.push({ navi: lines[0]!, en });
  }
  return out;
}

const urls = process.argv.slice(2);
if (urls.length === 0) throw new Error('give at least one post URL');

for (const [i, url] of urls.entries()) {
  const { html, fromCache } = await fetchPost(url);
  const post_date = postDate(html);
  for (const c of candidates(entryContent(html))) {
    console.log(JSON.stringify({ post_url: url, post_date, ...c }));
  }
  if (!fromCache && i < urls.length - 1) await new Promise((r) => setTimeout(r, PAUSE_MS));
}
