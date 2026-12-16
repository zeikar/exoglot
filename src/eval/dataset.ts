import { readFileSync } from 'node:fs';
import { z } from 'zod';

const evalDir = new URL('../../eval/', import.meta.url);

const naviteriRow = z.object({
  id: z.string().min(1),
  post_url: z.url(),
  post_date: z.iso.date(),
  navi: z.string().min(1),
  en: z.string().min(1),
  dialect: z.literal('forest'),
  split: z.enum(['train', 'heldout', 'recent', 'dev', 'test']),
  attribution: z.string().min(1),
});

const probeRow = z.object({
  id: z.string().min(1),
  lang: z.enum(['en', 'ko']),
  text: z.string().min(1),
  expect_gap: z.boolean(),
  gap_terms: z.array(z.string().min(1)).optional(),
});

export type NaviteriRow = z.infer<typeof naviteriRow>;
export type ProbeRow = z.infer<typeof probeRow>;

function loadJsonl<T>(file: string, schema: z.ZodType<T>): T[] {
  const lines = readFileSync(new URL(file, evalDir), 'utf8').split('\n').filter(Boolean);
  return lines.map((line, i) => {
    const parsed = schema.safeParse(JSON.parse(line));
    if (!parsed.success) throw new Error(`eval/${file} line ${i + 1}: ${parsed.error.message}`);
    return parsed.data;
  });
}

export const loadNaviteri = (): NaviteriRow[] => loadJsonl('naviteri.jsonl', naviteriRow);
export const loadProbes = (): ProbeRow[] => loadJsonl('probes.jsonl', probeRow);
