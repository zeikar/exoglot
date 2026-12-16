// One translation, checked. Human-language input is grounded by keyword retrieval from the lexicon
// and train-split examples, and a Na'vi output that fails its check is sent back to the model once
// with what the analyzer found. Na'vi input is grounded by its own analysis and examples.
import { REPAIR_TIMEOUT_MS } from '../config.ts';
import { glossProviderFor } from '../gloss/index.ts';
import type { Keyword, Language } from '../lang/index.ts';
import { englishForms } from '../lang/en.ts';
import { gapKeywords, keywords as findKeywords } from '../lang/keywords.ts';
import { foldNavi, type LexiconEntry } from '../lexicon/format.ts';
import { retrieve, type Retrieval } from '../lexicon/retrieve.ts';
import type { Morphology, UpstreamFailure } from '../morphology/types.ts';
import { validate, type Claim } from '../validate/index.ts';
import { affixLabel } from '../validate/tokens.ts';
import type { Validation } from '../validate/types.ts';
import { buildBreakdown } from './breakdown.ts';
import { examplesForKeywords, examplesForNavi } from './examples.ts';
import { LlmError, type Generate, type LlmErrorKind } from './llm.ts';
import { normalize } from './normalize.ts';
import { maskUnknownWords, restoreSpans } from './placeholders.ts';
import { fromNaviContent, repairContent, rulesBlock, toNaviContent } from './prompt.ts';
import { translationSchema, type Translation } from './schema.ts';
import type { FromNaviResult, PlaceholderIssue, ResultIssue, ToNaviResult, TranslateResult, UpstreamIssue } from './types.ts';

// Into Na'vi the input may be in any language, and it is not named; out of Na'vi, `language` is the
// one to translate into.
export type TranslateInput = { text: string; direction: 'to_navi' } | { text: string; direction: 'from_navi'; language: Language };

// What grounded one human to Na'vi request: the keywords as the model gave them and what
// retrieval made of them.
export interface Grounding {
  keywords: string[];
  retrieval: Retrieval;
}

// A second generation was asked for. `used`: its answer checked out better and replaced `first`.
// `kept`: it did not. `unchecked`: Reykunyu could not check it. An error kind: the call failed.
// In every case but `used`, `first` stands.
export interface Repair {
  first: ToNaviResult;
  outcome: 'used' | 'kept' | 'unchecked' | LlmErrorKind;
}

// Every model call of a request goes through `generate`, the keyword call included; the
// time budgets in src/config.ts count that call inside the pipeline deadline.
export interface PipelineDeps {
  generate: Generate;
  morphology: Morphology;
  model: string;
  // The eval records what retrieval found; the function doesn't need it.
  onGrounding?: (grounding: Grounding) => void;
  onRepair?: (repair: Repair) => void;
}

export const SCHEMA_NAME = 'translation';

export function translate(input: TranslateInput, deps: PipelineDeps): Promise<TranslateResult> {
  return input.direction === 'to_navi' ? toNavi(input.text, deps) : fromNavi(input.text, input.language, deps);
}

const upstream = (failure: UpstreamFailure): [UpstreamIssue] => [
  { code: 'upstream', unit: null, reason: failure.reason, message: `the dictionary could not check this: ${failure.detail}` },
];

// The keywords that stand in the input as whole words: a Na'vi word someone typed, not the English
// `pay` the model gave for *pagar*, which is also Na'vi for "water". Only Latin letters bound a
// word, so `ikran` is found in French *l'ikran* and unspaced Japanese, and `pay` is not in *payer*.
export function typedKeywords(keywords: Keyword[], input: string): string {
  const text = foldNavi(input);
  const typed = (word: string) =>
    new RegExp(`(?<!\\p{Script=Latin})${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?!\\p{Script=Latin})`, 'u').test(text);
  return keywords.map((k) => foldNavi(k.word)).filter(typed).join(' ');
}

async function toNavi(text: string, deps: PipelineDeps): Promise<ToNaviResult> {
  const input = normalize(text);
  const keywords = await findKeywords(input, deps);
  // Na'vi words are looked for among the keywords only, since words of other languages can be
  // spelled like Na'vi ones (Spanish `mi`, German `wo`).
  const retrieval = retrieve(keywords, typedKeywords(keywords, input));
  deps.onGrounding?.({ keywords: keywords.map((k) => k.word), retrieval });
  const examples = examplesForKeywords(keywords.flatMap((k) => k.forms));
  const request = {
    model: deps.model,
    prefix: rulesBlock(),
    content: toNaviContent(input, retrieval.entries, examples),
    schema: translationSchema,
    schemaName: SCHEMA_NAME,
  };
  const { output } = await deps.generate(request);
  const { result: first, validation } = await checkNavi(output, deps);
  if (!validation) return first;
  // With no word in it (every concept flagged as a gap) there is nothing to correct.
  const wrong = first.status === 'validated' || rank(first) === 0 ? [] : findings(validation);
  const found = await entriesForGaps(input, first.untranslatable, deps);
  if (wrong.length === 0 && found.length === 0) return first;

  let second: ToNaviResult;
  try {
    const again = await deps.generate({
      ...request,
      content: repairContent(request.content, output, wrong, found),
      timeoutMs: REPAIR_TIMEOUT_MS,
    });
    const checked = await checkNavi(again.output, deps);
    second = checked.result;
    if (checked.validation) {
      const before = lemmas(validation);
      const after = lemmas(checked.validation);
      const added = found.filter((e) => after.has(foldNavi(e.word)) && !before.has(foldNavi(e.word)));
      second = { ...second, untranslatable: [...second.untranslatable, ...unfilled(first.untranslatable, second.untranslatable, added)] };
    }
  } catch (error) {
    // The first answer is still worth showing, its errors with it. A refused key is everyone's
    // failure, not this answer's: an eval run must stop on it.
    if (!(error instanceof LlmError) || error.kind === 'auth') throw error;
    deps.onRepair?.({ first, outcome: error.kind });
    return first;
  }
  const better = isBetter(second, first);
  deps.onRepair?.({ first, outcome: better ? 'used' : second.status === 'validation_unavailable' ? 'unchecked' : 'kept' });
  return better ? second : first;
}

// Never an answer with no words, or one Reykunyu could not check.
function isBetter(second: ToNaviResult, first: ToNaviResult): boolean {
  if (rank(second) !== rank(first)) return rank(second) > rank(first);
  if (rank(second) === 0) return false;
  return (second.errors.length - first.errors.length || second.untranslatable.length - first.untranslatable.length) < 0;
}

// The dictionary's entries for the concepts an answer left out, the request's own among them: it may
// have overlooked one. None if the look-up fails: the answer can be shown with its gaps.
async function entriesForGaps(input: string, gaps: Translation['untranslatable'], deps: PipelineDeps): Promise<LexiconEntry[]> {
  if (gaps.length === 0) return [];
  try {
    const keywords = await gapKeywords(input, gaps.map((g) => g.concept), deps);
    return retrieve(keywords, typedKeywords(keywords, input)).entries;
  } catch (error) {
    if (!(error instanceof LlmError) || error.kind === 'auth') throw error;
    return [];
  }
}

// The gaps gone from the second answer's list that nothing in it accounts for: those were not
// translated, only no longer mentioned. `added` are the entries found for the gaps that are new in
// the answer. One that the gap's own words find fills that gap. Which gap another one fills is not
// known, nor which a newly named gap is another name for, so each stands for one of the rest.
function unfilled(before: Translation['untranslatable'], after: Translation['untranslatable'], added: LexiconEntry[]): Translation['untranslatable'] {
  const name = (g: { concept: string }) => g.concept.trim().toLowerCase();
  const missing = (from: typeof before, list: typeof before) => from.filter((g) => !list.some((h) => name(h) === name(g)));
  const own = (g: { concept: string }) => new Set(retrieve([{ word: name(g), forms: englishForms(name(g)) }], name(g)).entries);
  const gone = missing(before, after).map((gap) => ({ gap, own: own(gap) }));
  const rest = gone.filter((g) => !added.some((e) => g.own.has(e)));
  const others = new Set(added.filter((e) => !gone.some((g) => g.own.has(e))).map((e) => foldNavi(e.word)));
  return rest.length > others.size + missing(after, before).length ? rest.map((g) => g.gap) : [];
}

// In the readings the validator accepted: `kur` claimed as "hang" is not `kxu`, "harm".
const lemmas = ({ admissible }: Validation) => new Set(admissible.flat().map((p) => foldNavi(p.lemma)));

// How far an answer got: no words at all (or never checked), a draft, a sentence with errors, validated.
function rank(result: ToNaviResult): number {
  if (result.status === 'validated') return 3;
  if (result.status === 'validation_unavailable' || result.errors.some((e) => e.code === 'no_words')) return 0;
  return result.sentence === undefined ? 1 : 2;
}

// The errors as the model is told them: each with its word and, where the analyzer has readings of
// it, what they mean, so a reading can be turned down and not just copied.
function findings({ units, errors }: Validation): string[] {
  return errors.map((e) => {
    if (e.unit === null) return e.message;
    const { tokens, parses } = units[e.unit]!;
    const readings = new Set(
      parses.map((p) => `${p.corrected ?? tokens.join(' ')} = ${[p.lemma, ...p.morphemes.map(affixLabel)].join(' ')} (${p.pos}, ${p.gloss})`),
    );
    // A case error is about the word's role, not its reading.
    const listed = e.code !== 'case_agreement' && readings.size > 0 ? `. Readings: ${[...readings].join('; ')}` : '';
    const forest = e.code === 'dialect' && e.hint ? `. Forest spelling: ${e.hint}` : '';
    return `In "${tokens.join(' ')}": ${e.message}${forest}${listed}`;
  });
}

// `validation` is null when Reykunyu could not check the answer.
async function checkNavi(
  output: Translation,
  deps: PipelineDeps,
): Promise<{ result: ToNaviResult; validation: Validation | null }> {
  const sentence = normalize(output.sentence);
  const claims: Claim[] = output.tokens.map((t) => ({ surface: t.surface, lemma: t.lemma, affixes: t.intended_affixes }));
  const validation = await validate(deps.morphology, sentence, claims);
  const { untranslatable } = output;
  if (!validation.ok) {
    const result: ToNaviResult = {
      direction: 'to_navi',
      status: 'validation_unavailable',
      caseCheck: 'unchecked',
      draft: sentence,
      errors: upstream(validation.failure),
      warnings: [],
      untranslatable,
    };
    return { result, validation: null };
  }
  // The input's language is not known, and English is the glosses' own.
  const gloss = glossProviderFor('en');
  const common = {
    direction: 'to_navi' as const,
    caseCheck: validation.caseCheck,
    warnings: validation.warnings,
    untranslatable,
    glossLanguage: gloss.code,
  };

  // The validator's one flag decides the slot, and the status follows it.
  const breakdown = buildBreakdown(validation, validation.errors, gloss);
  const result: ToNaviResult = !validation.allExact
    ? { ...common, breakdown, status: 'unvalidated', draft: sentence, errors: validation.errors }
    : validation.errors.length > 0
      ? { ...common, breakdown, status: 'unvalidated', sentence, errors: validation.errors }
      : { ...common, breakdown, status: 'validated', sentence, errors: [] };
  return { result, validation };
}

async function fromNavi(text: string, language: Language, deps: PipelineDeps): Promise<FromNaviResult> {
  const validation = await validate(deps.morphology, text);
  // Without an analysis no unknown word could be kept from the model, so nothing is sent.
  if (!validation.ok) {
    return {
      direction: 'from_navi',
      status: 'validation_unavailable',
      caseCheck: 'unchecked',
      errors: upstream(validation.failure),
      warnings: [],
      untranslatable: [],
      unverifiedInput: [],
    };
  }
  const gloss = glossProviderFor(language.code);
  const masked = maskUnknownWords(validation);
  const base = {
    direction: 'from_navi' as const,
    caseCheck: validation.caseCheck,
    warnings: validation.warnings,
    glossLanguage: gloss.code,
  };
  // The cards carry the final error list, a lost placeholder included.
  const cards = (errors: ResultIssue[]) => buildBreakdown(validation, errors, gloss, masked.spans.map((s) => s.unit));
  if (!validation.units.some((u) => u.kind === 'word')) {
    return { ...base, breakdown: cards(validation.errors), status: 'unvalidated', errors: validation.errors, untranslatable: [], unverifiedInput: [] };
  }

  // With every word masked (unknown, misspelt or not Forest) there is nothing to translate, so the
  // input goes back as written, its hints with it.
  if (validation.units.every((u, i) => u.kind !== 'word' || masked.spans.some((s) => s.unit === i))) {
    const restored = restoreSpans(masked.text, masked);
    if (!restored.ok) throw new Error('the masked input lost its own placeholders');
    return {
      ...base,
      breakdown: cards(validation.errors),
      status: 'unvalidated',
      translation: restored.translation,
      errors: validation.errors,
      untranslatable: [],
      unverifiedInput: masked.spans.map((s, i) => ({ unit: s.unit, text: s.text, at: restored.at[i]! })),
    };
  }

  const { output } = await deps.generate({
    model: deps.model,
    prefix: rulesBlock(),
    content: fromNaviContent(masked.text, masked.analysis, masked.spans.map((s) => s.placeholder), language, examplesForNavi(masked.text)),
    schema: translationSchema,
    schemaName: SCHEMA_NAME,
  });
  // A blank translation is no translation. To Na'vi a blank sentence is a no_words draft that keeps
  // its gap flags, so only this direction treats it as a schema error.
  if (output.sentence.trim() === '') throw new LlmError('schema', 'output does not match the schema: sentence is blank');
  const common = { ...base, untranslatable: output.untranslatable };
  const restored = restoreSpans(output.sentence, masked);
  if (!restored.ok) {
    const errors: [PlaceholderIssue, ...ResultIssue[]] = [...restored.errors, ...validation.errors];
    return {
      ...common,
      breakdown: cards(errors),
      status: 'unvalidated',
      errors,
      unverifiedInput: masked.spans.map((s) => ({ unit: s.unit, text: s.text, at: null })),
    };
  }
  const unverifiedInput = masked.spans.map((s, i) => ({ unit: s.unit, text: s.text, at: restored.at[i]! }));
  if (validation.allExact && validation.errors.length === 0) {
    return { ...common, breakdown: cards([]), status: 'validated', translation: restored.translation, errors: [], unverifiedInput: [] };
  }
  return { ...common, breakdown: cards(validation.errors), status: 'unvalidated', translation: restored.translation, errors: validation.errors, unverifiedInput };
}
