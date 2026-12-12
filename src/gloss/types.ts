import type { Parse } from '../morphology/types.ts';

// Where a breakdown card's word gloss comes from. A provider says which language it glosses in,
// so the response can label it.
export interface GlossProvider {
  code: string;
  // Null when the parse has no gloss to show.
  gloss(parse: Parse): string | null;
}
