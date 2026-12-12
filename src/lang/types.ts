import type { Generate } from '../core/llm.ts';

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

// A human language Exoglot translates to and from. Na'vi is not one of these.
export interface LanguageAdapter {
  code: string;
  // How prompts name it.
  name: string;
  // How the UI names it.
  endonym: string;
  // Told to the model whenever this language is the input or the output.
  note?: string;
  // Text in, English dictionary-form keywords out, for retrieval from the English glosses.
  keywords(text: string, llm: KeywordModel): Promise<Keyword[]>;
}
