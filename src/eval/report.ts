// The tables an eval run prints, as Markdown lines, beside the numbers they show.
import type { Direction } from '../core/types';
import type { Validation } from '../validate/types';
import { byGroup, fromNaviMetrics, toNaviMetrics, type Count, type FromNaviRecord, type RunRecord, type ToNaviRecord } from './metrics';

export const pct = ({ k, of }: Count) => (of === 0 ? `${k}/0` : `${k}/${of} (${((100 * k) / of).toFixed(0)}%)`);

export type ReferenceRecord = Pick<Validation, 'errors' | 'warnings' | 'caseCheck' | 'allExact'> & {
  id: string;
  group: string;
  navi: string;
};

// Frommer's own Na'vi through the validator: every rejection is a false rejection.
export function referenceReport(records: ReferenceRecord[]) {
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
  const rejected = records.filter((r) => r.errors.length > 0);
  if (rejected.length > 0) lines.push('', 'Falsely rejected:');
  for (const r of rejected) {
    lines.push(`- ${r.id} (${r.group}) ${r.navi}`);
    for (const e of r.errors) lines.push(`    ${e.code}: ${e.message}${e.hint ? ` [hint: ${e.hint}]` : ''}`);
  }
  return { summary, lines };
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
  }
  if (groups.some(([, m]) => m.gaps.expected > 0)) {
    lines.push('', '| group | gap rows | correctly flagged | flagged something else | not flagged | invented word | no output |', '| --- | --- | --- | --- | --- | --- | --- |');
    for (const [g, m] of groups) {
      const x = m.gaps;
      lines.push(`| ${g} | ${x.expected} | ${x.correct} | ${x.otherFlag} | ${x.notFlagged} | ${x.invented} | ${x.noOutput} |`);
    }
  }
  return { metrics: Object.fromEntries(groups), lines };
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
  return { metrics: Object.fromEntries(groups), lines };
}

// A run's records all share its direction (and, Na'vi to human, its target).
export function runReport(records: RunRecord[], direction: Direction, target: 'en' | 'ko') {
  if (records.length === 0) return { metrics: {}, lines: ['No row finished.'] };
  return direction === 'to_navi'
    ? toNaviReport(records.filter((r): r is ToNaviRecord => r.direction === 'to_navi'))
    : fromNaviReport(records.filter((r): r is FromNaviRecord => r.direction === 'from_navi'), target);
}
