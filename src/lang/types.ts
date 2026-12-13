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

// A human language Exoglot translates to and from. Na'vi is not one of these.
export interface LanguageAdapter extends LanguageNames {
  // Told to the model whenever this language is the input or the output.
  note?: string;
  // Where retrieval looks for Na'vi words typed in the input: the whole input, unless this says only
  // the keywords that stand in it, for a language whose own words can be spelled like Na'vi ones.
  naviWordsFrom?: 'keywords';
  // Text in, English dictionary-form keywords out, for retrieval from the English glosses.
  keywords(text: string, llm: KeywordModel): Promise<Keyword[]>;
}
