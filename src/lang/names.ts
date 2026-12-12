// Each language's names, kept apart from its adapter so the UI can list the languages without
// bundling the adapters' keyword code (the Korean one imports zod) or the rules' word lists.
export interface LanguageNames {
  code: string;
  // How prompts name it.
  name: string;
  // How the UI names it.
  endonym: string;
}

export const EN: LanguageNames = { code: 'en', name: 'English', endonym: 'English' };
export const KO: LanguageNames = { code: 'ko', name: 'Korean', endonym: '한국어' };

// In the registry's order.
export const languageNames: readonly LanguageNames[] = [EN, KO];
