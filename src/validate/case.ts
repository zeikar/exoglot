// Rule d, over the admissible parses only: case agreement in a simple clause. `passed` and
// `failed` are given only on evidence; every shape the rule can't read is `unchecked`.
import type { Parse, Unit } from '../morphology/types.ts';
import type { CaseOutcome, Issue } from './types.ts';

export interface CaseCheck {
  outcome: CaseOutcome;
  error?: Issue;
}

const isVerb = (p: Parse) => p.pos.startsWith('v:') || p.pos === 'nv:si';
// A participle, gerund, agent noun or tsuk- adjective keeps its verb's lemma and type and adds
// a step that turns it into something else.
const fromVerb = (p: Parse) => isVerb(p) && p.steps.some((s) => s.type !== 'v');
const isNominal = (p: Parse) => !isVerb(p) && p.case !== null && p.case !== 'adposition';
// A causative or reflexive changes what the dictionary says about transitivity.
const VOICE = new Set(['eyk', 'äp']);
const changesVoice = (p: Parse) =>
  p.morphemes.some((m) => VOICE.has(m.form) || m.parts.some((q) => VOICE.has(q.form)));

const INTRANSITIVE = new Set(['v:in', 'v:cp', 'nv:si']);
const CORE = new Set(['subjective', 'agentive', 'patientive']);

const UNCHECKED: CaseCheck = { outcome: 'unchecked' };

export function checkCase(units: Unit[], admissible: Parse[][], errors: Issue[]): CaseCheck {
  // Claims that don't spell the sentence were never checked, so their parses are no evidence.
  if (errors.some((e) => e.code === 'structure')) return UNCHECKED;

  // One reading per word unit, or none: no reading is picked just because it would pass. A unit
  // with a claim_mismatch has no admissible parse, so it lands here too.
  const readings: { unit: number; parse: Parse }[] = [];
  for (const [i, u] of units.entries()) {
    if (u.kind !== 'word') continue;
    const parses = admissible[i]!;
    if (parses.length === 0) return UNCHECKED;
    const keys = new Set(parses.map((p) => `${p.pos}|${p.case}|${fromVerb(p)}|${changesVoice(p)}`));
    if (keys.size > 1) return UNCHECKED;
    readings.push({ unit: i, parse: parses[0]! });
  }

  if (readings.some((r) => fromVerb(r.parse))) return UNCHECKED;
  const verbs = readings.filter((r) => isVerb(r.parse));
  if (verbs.length !== 1) return UNCHECKED;
  const verb = verbs[0]!;
  if (changesVoice(verb.parse)) return UNCHECKED;
  const nominals = readings.filter((r) => isNominal(r.parse));

  if (INTRANSITIVE.has(verb.parse.pos)) {
    if (nominals.length === 0) return UNCHECKED;
    const marked = nominals.find((r) => r.parse.case === 'agentive' || r.parse.case === 'patientive');
    if (!marked) return { outcome: 'passed' };
    return {
      outcome: 'failed',
      error: {
        code: 'case_agreement',
        unit: marked.unit,
        message: `an intransitive verb, lu or a si-verb takes no -l or -t/-ti, but this word is ${marked.parse.case}`,
      },
    };
  }

  if (verb.parse.pos === 'v:tr') {
    const linked = readings.some(
      (r) =>
        r.parse.pos.startsWith('adp') ||
        r.parse.case === 'adposition' ||
        r.parse.pos === 'conj' ||
        (r.parse.lemma === 'ma' && r.parse.pos === 'part'),
    );
    if (linked) return UNCHECKED;
    const core = nominals.filter((r) => CORE.has(r.parse.case!));
    if (core.length !== 2) return UNCHECKED;
    const cases = core.map((r) => r.parse.case).sort();
    if (cases[0] === 'agentive' && cases[1] === 'patientive') return { outcome: 'passed' };
    return {
      outcome: 'failed',
      error: {
        code: 'case_agreement',
        unit: verb.unit,
        message: 'with a transitive verb and both arguments present, one takes -l and the other -t/-ti',
      },
    };
  }

  // A modal, `si` alone or a verb of unknown type.
  return UNCHECKED;
}
