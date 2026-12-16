// The tables an eval run prints, as Markdown lines, beside the numbers they show.
import type { Direction } from '../core/types.ts';
import type { Validation } from '../validate/types.ts';
import type { Coverage } from './coverage.ts';
import {
  byCoverage,
  byGroup,
  fromNaviMetrics,
  recall,
  repairStats,
  tokenStats,
  toNaviMetrics,
  type CallFailure,
  type Count,
  type CoverageSide,
  type FromNaviRecord,
  type GroundingRecord,
  type RunRecord,
  type ToNaviRecord,
} from './metrics.ts';

export const pct = ({ k, of }: Count) => (of === 0 ? `${k}/0` : `${k}/${of} (${((100 * k) / of).toFixed(0)}%)`);

export type ReferenceRecord = Pick<Validation, 'errors' | 'warnings' | 'caseCheck' | 'allExact'> & {
  id: string;
  group: string;
  navi: string;
};

// Frommer's own Na'vi through the validator: every rejection is a false rejection.
// `listRejected` off leaves the sentences out, for rows that are not to be read.
export function referenceReport(records: ReferenceRecord[], listRejected = true) {
  const lines = [
    "Reference: Frommer's Na'vi through the validator (every rejection is a false rejection)",
    '',
    '| split | n | rejected (any error) | not all words exact | case passed | case failed | case unchecked | warnings |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
  ];
  const summary = [...new Set(records.map((r) => r.group)), 'all'].map((g) => {
    const rs = records.filter((r) => g === 'all' || r.group === g);
    const s = {
      group: g,
      n: rs.length,
      rejected: rs.filter((r) => r.errors.length > 0).length,
      notExact: rs.filter((r) => !r.allExact).length,
      case: {
        passed: rs.filter((r) => r.caseCheck === 'passed').length,
        failed: rs.filter((r) => r.caseCheck === 'failed').length,
        unchecked: rs.filter((r) => r.caseCheck === 'unchecked').length,
      },
      warned: rs.filter((r) => r.warnings.length > 0).length,
    };
    lines.push(
      `| ${g} | ${s.n} | ${pct({ k: s.rejected, of: s.n })} | ${s.notExact} | ${s.case.passed} | ${s.case.failed} | ${s.case.unchecked} | ${s.warned} |`,
    );
    return s;
  });
  const rejected = listRejected ? records.filter((r) => r.errors.length > 0) : [];
  if (rejected.length > 0) lines.push('', 'Falsely rejected:');
  for (const r of rejected) {
    lines.push(`- ${r.id} (${r.group}) ${r.navi}`);
    for (const e of r.errors) lines.push(`    ${e.code}: ${e.message}${e.hint ? ` [hint: ${e.hint}]` : ''}`);
  }
  return { summary, lines };
}

// `--config retrieval`: Frommer's English through the keyword call and retrieval, no translation.
export interface RetrievalRecord extends GroundingRecord {
  id: string;
  group: string;
  en: string;
  // Set when the keyword call failed: nothing was retrieved.
  failure?: CallFailure;
  retrieved: string[];
  coverage: Coverage;
}

const recallHeader = [
  '| group | rows | content words retrieved | rows fully covered | words the rules block names | entries mean / max | unmatched keywords |',
  '| --- | --- | --- | --- | --- | --- | --- |',
];
const recallLine = (g: string, groundings: GroundingRecord[]) => {
  const r = recall(groundings);
  return `| ${g} | ${r.rows} | ${pct(r.content)} | ${pct(r.fullyCovered)} | ${r.rules} | ${r.meanEntries.toFixed(1)} / ${r.maxEntries} | ${r.unmatchedKeywords} |`;
};

export function retrievalReport(records: RetrievalRecord[]) {
  const groups = [...new Set(records.map((r) => r.group))];
  const lines = ['Retrieval recall: the lemmas of Frommer\'s Na\'vi among the entries retrieved for his English (train and dev are the tuning splits)', '', ...recallHeader];
  // The two published scored splits also get a line together.
  const both = groups.includes('heldout') && groups.includes('recent');
  const summary = Object.fromEntries(
    [...groups, ...(both ? ['scored'] : [])].map((g) => {
      const rs = records.filter((r) => (g === 'scored' ? r.group !== 'train' : r.group === g));
      lines.push(recallLine(g === 'scored' ? 'heldout + recent' : g, rs));
      return [g, recall(rs)];
    }),
  );
  return { summary, lines };
}

const sideLine = (label: string, s: CoverageSide) => {
  const v = s.verdicts;
  return `| ${label} | ${s.n} | ${pct(s.validated)} | ${v.same} / ${v.partial} / ${v.different} / ${v.unresolved} / ${v.withheld} | ${pct(s.falseFlags)} |`;
};

function groundingLines(records: ToNaviRecord[]): string[] {
  const grounded = records.filter((r) => r.grounding);
  if (grounded.length === 0) return [];
  const lines = ['', 'Retrieval:', ...recallHeader];
  for (const g of [...new Set(grounded.map((r) => r.group)), 'all']) {
    lines.push(recallLine(g, grounded.filter((r) => g === 'all' || r.group === g).map((r) => r.grounding!)));
  }
  if (grounded.some((r) => r.grounding!.coverage)) {
    const { covered, missed } = byCoverage(records);
    lines.push(
      '',
      'By retrieval coverage of the reference lemmas:',
      '| rows | n | validated | same / partial / different / unresolved / withheld | false flags |',
      '| --- | --- | --- | --- | --- |',
      sideLine('every content lemma retrieved', covered),
      sideLine('a lemma missed', missed),
    );
  }
  return lines;
}

// Records saved before token counts were kept (the ungrounded baseline, read back by a rescore)
// have none to report.
const counted = (records: RunRecord[]) => records.every((r) => r.tokens !== undefined);

function tokenLines(records: RunRecord[]): string[] {
  if (!counted(records)) return [];
  const t = tokenStats(records);
  return [
    '',
    `Prompt (generation input): n=${t.n}, mean ${t.meanPrompt ?? '-'} tokens, max ${t.maxPrompt ?? '-'}; per translation (every translation call, input + output): mean ${t.meanPerTranslation ?? '-'}; cached input ${t.cachedInput}; stopped at the output limit: ${t.outputLimit}`,
  ];
}

function toNaviReport(records: ToNaviRecord[]) {
  const groups = byGroup(records, toNaviMetrics);
  const lines = [
    '| group | n | failed calls | drafts | validated | case passed / failed / unchecked | case agreement | false flags |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
  ];
  for (const [g, m] of groups) {
    const c = m.caseOutcomes;
    lines.push(`| ${g} | ${m.n} | ${m.failed} | ${m.drafts} | ${pct(m.validated)} | ${c.passed} / ${c.failed} / ${c.unchecked} | ${pct(m.caseAgreement)} | ${pct(m.falseFlags)} |`);
  }
  lines.push('', 'Failure categories (rows with each code):');
  for (const [g, m] of groups) lines.push(`  ${g} (n=${m.n}): ${JSON.stringify(m.categories)}`);
  if (groups.some(([, m]) => m.verdicts)) {
    lines.push('', '| group | n | same | partial | different | unresolved | withheld |', '| --- | --- | --- | --- | --- | --- | --- |');
    for (const [g, m] of groups) {
      if (!m.verdicts) continue;
      const v = m.verdicts;
      const of = m.n;
      lines.push(`| ${g} | ${of} | ${pct({ k: v.same, of })} | ${pct({ k: v.partial, of })} | ${pct({ k: v.different, of })} | ${pct({ k: v.unresolved, of })} | ${pct({ k: v.withheld, of })} |`);
    }
    lines.push('', 'unresolved by source (pre-check: no exact parse / judge: its own ambiguity answer):');
    for (const [g, m] of groups) if (m.verdicts) lines.push(`  ${g}: ${m.unresolvedBy.preCheck} / ${m.unresolvedBy.judge}`);
  }
  if (groups.some(([, m]) => m.gaps.expected > 0)) {
    lines.push('', '| group | gap rows | correctly flagged | flagged something else | not flagged | invented word | no output |', '| --- | --- | --- | --- | --- | --- | --- |');
    for (const [g, m] of groups) {
      const x = m.gaps;
      lines.push(`| ${g} | ${x.expected} | ${x.correct} | ${x.otherFlag} | ${x.notFlagged} | ${x.invented} | ${x.noOutput} |`);
    }
  }
  const repairs = records.some((r) => r.repair !== undefined) ? repairStats(records) : null;
  if (repairs) {
    const x = repairs;
    lines.push('', `Repair: ${x.asked} first answers sent back, ${x.used} second answers used, ${x.failed} not checked or failed; validated ${x.validatedFirst} before, ${x.validated} after`);
  }
  lines.push(...groundingLines(records), ...tokenLines(records));
  const grounded = records.filter((r) => r.grounding).map((r) => r.grounding!);
  return {
    metrics: {
      ...Object.fromEntries(groups),
      ...(grounded.length > 0 ? { recall: recall(grounded), byCoverage: byCoverage(records) } : {}),
      ...(repairs ? { repairs } : {}),
      ...(counted(records) ? { tokens: tokenStats(records) } : {}),
    },
    lines,
  };
}

function fromNaviReport(records: FromNaviRecord[], target: 'en' | 'ko') {
  const groups = byGroup(records, fromNaviMetrics);
  const lines: string[] = [];
  if (target === 'en') {
    lines.push('| group | n | withheld | failed calls | mean chrF |', '| --- | --- | --- | --- | --- |');
    for (const [g, m] of groups) lines.push(`| ${g} | ${m.n} | ${m.withheld} | ${m.failed} | ${m.meanChrf?.toFixed(1) ?? '-'} |`);
  } else {
    lines.push('| group | n | withheld | failed calls | same | partial | different | withheld verdict |', '| --- | --- | --- | --- | --- | --- | --- | --- |');
    for (const [g, m] of groups) {
      if (!m.verdicts) continue;
      const v = m.verdicts;
      const of = m.n;
      lines.push(`| ${g} | ${of} | ${m.withheld} | ${m.failed} | ${pct({ k: v.same, of })} | ${pct({ k: v.partial, of })} | ${pct({ k: v.different, of })} | ${pct({ k: v.withheld, of })} |`);
    }
  }
  lines.push(...tokenLines(records));
  return { metrics: { ...Object.fromEntries(groups), ...(counted(records) ? { tokens: tokenStats(records) } : {}) }, lines };
}

// A run's records all share its direction (and, Na'vi to human, its target).
export function runReport(records: RunRecord[], direction: Direction, target: 'en' | 'ko') {
  if (records.length === 0) return { metrics: {}, lines: ['No row finished.'] };
  return direction === 'to_navi'
    ? toNaviReport(records.filter((r): r is ToNaviRecord => r.direction === 'to_navi'))
    : fromNaviReport(records.filter((r): r is FromNaviRecord => r.direction === 'from_navi'), target);
}
