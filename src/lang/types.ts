import type { Generate } from '../core/llm.ts';
import type { LanguageNames } from './names.ts';

// One input word as English dictionary forms, the word as given first: `hunting` as
// ['hunting', 'hunt'], so retrieval can try each and report the word once if none matches.
export interface Keyword {
  word: string;
  forms: string[];
}

// The model a keyword call goes to, through the same seam as the generation.
export interface KeywordModel {
  generate: Generate;
  model: string;
}

// A human language a Na'vi text is translated into. Text into Na'vi may be in any language and is
// not named. Na'vi is not one of these.
export interface Language extends LanguageNames {
  // Told to the model when this language is the output.
  note?: string;
}
