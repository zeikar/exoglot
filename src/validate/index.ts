import { normalize } from '../core/normalize';
import type { Morphology } from '../morphology/types';
import { checkCase } from './case';
import { checkTokens } from './tokens';
import type { Claim, ValidationResult } from './types';

export type { Claim, ValidationResult } from './types';

// An upstream failure is returned as is, never as an unknown word.
export async function validate(morphology: Morphology, text: string, claims?: Claim[]): Promise<ValidationResult> {
  const analysis = await morphology.analyze(normalize(text));
  if (!analysis.ok) return analysis;
  const tokens = checkTokens(analysis.units, claims);
  const caseCheck = checkCase(analysis.units, tokens.admissible, tokens.errors);
  return {
    ok: true,
    units: analysis.units,
    admissible: tokens.admissible,
    errors: caseCheck.error ? [...tokens.errors, caseCheck.error] : tokens.errors,
    warnings: tokens.warnings,
    caseCheck: caseCheck.outcome,
    allExact: tokens.allExact,
  };
}
