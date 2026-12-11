// A human language Exoglot translates to and from. Na'vi is not one of these.
export interface LanguageAdapter {
  code: string;
  // How prompts name it.
  name: string;
  // How the UI names it.
  endonym: string;
  // Told to the model whenever this language is the input or the output.
  note?: string;
}
