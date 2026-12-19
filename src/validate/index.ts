import { normalize } from '../core/normalize.ts';
import type { Morphology } from '../morphology/types.ts';
import { checkAttributive } from './attributive.ts';
import { checkCase } from './case.ts';
import { checkTokens } from './tokens.ts';
import type { Claim, ValidationResult } from './types.ts';

export type { Claim, ValidationResult } from './types.ts';

// An upstream failure is returned as is, never as an unknown word.
export async function validate(morphology: Morphology, text: string, claims?: Claim[]): Promise<ValidationResult> {
  const analysis = await morphology.analyze(normalize(text));
  if (!analysis.ok) return analysis;
  const tokens = checkTokens(analysis.units, claims);
  const caseCheck = checkCase(analysis.units, tokens.admissible, tokens.errors);
  const attributive = checkAttributive(analysis.units, tokens.admissible, tokens.errors);
  return {
    ok: true,
    units: analysis.units,
    admissible: tokens.admissible,
    errors: [...tokens.errors, ...(caseCheck.error ? [caseCheck.error] : []), ...attributive],
    warnings: tokens.warnings,
    caseCheck: caseCheck.outcome,
    allExact: tokens.allExact,
  };
}
