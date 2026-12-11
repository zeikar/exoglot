// One translation, checked once: no retrieval, no examples, no repair.
import type { LanguageAdapter } from '../lang';
import type { Morphology, UpstreamFailure } from '../morphology/types';
import { validate, type Claim } from '../validate';
import type { GenerateRequest, Generation } from './llm';
import { normalize } from './normalize';
import { maskUnknownWords, restoreSpans } from './placeholders';
import { fromNaviContent, PREFIX, toNaviContent } from './prompt';
import { translationSchema, type Translation } from './schema';
import type { Direction, FromNaviResult, ToNaviResult, TranslateResult, UpstreamIssue } from './types';

export type GenerateTranslation = (request: GenerateRequest<Translation>) => Promise<Generation<Translation>>;

export interface TranslateInput {
  text: string;
  direction: Direction;
  // The human side of the translation, whichever direction it runs.
  language: LanguageAdapter;
}

export interface PipelineDeps {
  generate: GenerateTranslation;
  morphology: Morphology;
  model: string;
}

export const SCHEMA_NAME = 'translation';

export function translate(input: TranslateInput, deps: PipelineDeps): Promise<TranslateResult> {
  return input.direction === 'to_navi' ? toNavi(input.text, input.language, deps) : fromNavi(input.text, input.language, deps);
}

const upstream = (failure: UpstreamFailure): [UpstreamIssue] => [
  { code: 'upstream', unit: null, reason: failure.reason, message: `the dictionary could not check this: ${failure.detail}` },
];

async function toNavi(text: string, language: LanguageAdapter, deps: PipelineDeps): Promise<ToNaviResult> {
  const { output } = await deps.generate({
    model: deps.model,
    prefix: PREFIX,
    content: toNaviContent(normalize(text), language),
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
  const common = { direction: 'to_navi' as const, caseCheck: validation.caseCheck, warnings: validation.warnings, untranslatable };
  // The validator's one flag decides the slot, and the status follows it.
  if (!validation.allExact) return { ...common, status: 'unvalidated', draft: sentence, errors: validation.errors };
  if (validation.errors.length > 0) return { ...common, status: 'unvalidated', sentence, errors: validation.errors };
  return { ...common, status: 'validated', sentence, errors: [] };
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
  const base = { direction: 'from_navi' as const, caseCheck: validation.caseCheck, warnings: validation.warnings };
  if (!validation.units.some((u) => u.kind === 'word')) {
    return { ...base, status: 'unvalidated', errors: validation.errors, untranslatable: [], unverifiedInput: [] };
  }

  const masked = maskUnknownWords(validation);
  const { output } = await deps.generate({
    model: deps.model,
    prefix: PREFIX,
    content: fromNaviContent(masked.text, masked.analysis, masked.spans.map((s) => s.placeholder), language),
    schema: translationSchema,
    schemaName: SCHEMA_NAME,
  });
  const common = { ...base, untranslatable: output.untranslatable };
  const restored = restoreSpans(output.sentence, masked);
  if (!restored.ok) {
    return {
      ...common,
      status: 'unvalidated',
      errors: [...restored.errors, ...validation.errors],
      unverifiedInput: masked.spans.map((s) => ({ unit: s.unit, text: s.text, at: null })),
    };
  }
  const unverifiedInput = masked.spans.map((s, i) => ({ unit: s.unit, text: s.text, at: restored.at[i]! }));
  if (validation.allExact && validation.errors.length === 0) {
    return { ...common, status: 'validated', translation: restored.translation, errors: [], unverifiedInput: [] };
  }
  return { ...common, status: 'unvalidated', translation: restored.translation, errors: validation.errors, unverifiedInput };
}
