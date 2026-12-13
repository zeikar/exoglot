// One translation, checked once, with no repair. Human-language input is grounded by keyword
// retrieval from the lexicon and train-split examples; Na'vi input by its own analysis and examples.
import { glossProviderFor } from '../gloss/index.ts';
import type { Keyword, LanguageAdapter } from '../lang/index.ts';
import { foldNavi } from '../lexicon/format.ts';
import { retrieve, type Retrieval } from '../lexicon/retrieve.ts';
import type { Morphology, UpstreamFailure } from '../morphology/types.ts';
import { validate, type Claim } from '../validate/index.ts';
import { buildBreakdown } from './breakdown.ts';
import { examplesForKeywords, examplesForNavi } from './examples.ts';
import { LlmError, type Generate } from './llm.ts';
import { normalize } from './normalize.ts';
import { maskUnknownWords, restoreSpans } from './placeholders.ts';
import { fromNaviContent, rulesBlock, toNaviContent } from './prompt.ts';
import { translationSchema } from './schema.ts';
import type { Direction, FromNaviResult, PlaceholderIssue, ResultIssue, ToNaviResult, TranslateResult, UpstreamIssue } from './types.ts';

export interface TranslateInput {
  text: string;
  direction: Direction;
  // The human side of the translation, whichever direction it runs.
  language: LanguageAdapter;
}

// What grounded one human to Na'vi request: the keywords as the adapter gave them and what
// retrieval made of them.
export interface Grounding {
  keywords: string[];
  retrieval: Retrieval;
}

// Every model call of a request goes through `generate`, the keyword call included; the
// time budgets in src/config.ts count that call inside the pipeline deadline.
export interface PipelineDeps {
  generate: Generate;
  morphology: Morphology;
  model: string;
  // The eval records what retrieval found; the function doesn't need it.
  onGrounding?: (grounding: Grounding) => void;
}

export const SCHEMA_NAME = 'translation';

export function translate(input: TranslateInput, deps: PipelineDeps): Promise<TranslateResult> {
  return input.direction === 'to_navi' ? toNavi(input.text, input.language, deps) : fromNavi(input.text, input.language, deps);
}

const upstream = (failure: UpstreamFailure): [UpstreamIssue] => [
  { code: 'upstream', unit: null, reason: failure.reason, message: `the dictionary could not check this: ${failure.detail}` },
];

// The keywords that stand in the input as whole words: a Na'vi word someone typed, not the English
// `pay` the model gave for *pagar*, which is also Na'vi for "water". Only Latin letters bound a
// word, so `ikran` is found in French *l'ikran* and unspaced Japanese, and `pay` is not in *payer*.
function typedKeywords(keywords: Keyword[], input: string): string {
  const text = foldNavi(input);
  const typed = (word: string) =>
    new RegExp(`(?<!\\p{Script=Latin})${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?!\\p{Script=Latin})`, 'u').test(text);
  return keywords.map((k) => foldNavi(k.word)).filter(typed).join(' ');
}

async function toNavi(text: string, language: LanguageAdapter, deps: PipelineDeps): Promise<ToNaviResult> {
  const input = normalize(text);
  const keywords = await language.keywords(input, deps);
  const retrieval = retrieve(keywords, language.naviWordsFrom === 'keywords' ? typedKeywords(keywords, input) : input);
  deps.onGrounding?.({ keywords: keywords.map((k) => k.word), retrieval });
  const examples = examplesForKeywords(keywords.flatMap((k) => k.forms));
  const { output } = await deps.generate({
    model: deps.model,
    prefix: rulesBlock(),
    content: toNaviContent(input, language, retrieval.entries, examples),
    schema: translationSchema,
    schemaName: SCHEMA_NAME,
  });
  const sentence = normalize(output.sentence);
  const claims: Claim[] = output.tokens.map((t) => ({ surface: t.surface, lemma: t.lemma, affixes: t.intended_affixes }));
  const validation = await validate(deps.morphology, sentence, claims);
  const { untranslatable } = output;
  if (!validation.ok) {
    return {
      direction: 'to_navi',
      status: 'validation_unavailable',
      caseCheck: 'unchecked',
      draft: sentence,
      errors: upstream(validation.failure),
      warnings: [],
      untranslatable,
    };
  }
  const gloss = glossProviderFor(language.code);
  const common = {
    direction: 'to_navi' as const,
    caseCheck: validation.caseCheck,
    warnings: validation.warnings,
    untranslatable,
    glossLanguage: gloss.code,
  };

  // The validator's one flag decides the slot, and the status follows it.
  const breakdown = buildBreakdown(validation, validation.errors, gloss);
  if (!validation.allExact) return { ...common, breakdown, status: 'unvalidated', draft: sentence, errors: validation.errors };
  if (validation.errors.length > 0) return { ...common, breakdown, status: 'unvalidated', sentence, errors: validation.errors };
  return { ...common, breakdown, status: 'validated', sentence, errors: [] };
}

async function fromNavi(text: string, language: LanguageAdapter, deps: PipelineDeps): Promise<FromNaviResult> {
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
