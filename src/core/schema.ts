// The model's output (Decision 5), one schema for both directions: the text format is part of
// what a cached prefix must match, so one schema keeps one cache. Strict Structured Outputs
// need every field required and no extra properties, which a plain z.object gives. What each
// field holds is told in the prompt, in one place.
import { z } from 'zod';

export const translationSchema = z.object({
  sentence: z.string(),
  tokens: z.array(
    z.object({
      surface: z.string(),
      lemma: z.string(),
      pos: z.string(),
      intended_affixes: z.array(z.string()),
    }),
  ),
  untranslatable: z.array(z.object({ concept: z.string(), reason: z.string() })),
});

export type Translation = z.infer<typeof translationSchema>;
