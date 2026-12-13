// Each language's names, kept apart from its adapter so the UI can list the languages without
// bundling the adapters' keyword code (which imports zod) or the rules' word lists.
export interface LanguageNames {
  code: string;
  // How prompts name it.
  name: string;
  // How the UI names it.
  endonym: string;
}

export const EN: LanguageNames = { code: 'en', name: 'English', endonym: 'English' };
export const KO: LanguageNames = { code: 'ko', name: 'Korean', endonym: '한국어' };
export const ES: LanguageNames = { code: 'es', name: 'Spanish', endonym: 'Español' };
export const FR: LanguageNames = { code: 'fr', name: 'French', endonym: 'Français' };
export const DE: LanguageNames = { code: 'de', name: 'German', endonym: 'Deutsch' };
export const PT: LanguageNames = { code: 'pt', name: 'Portuguese', endonym: 'Português' };
export const JA: LanguageNames = { code: 'ja', name: 'Japanese', endonym: '日本語' };
export const ZH: LanguageNames = { code: 'zh', name: 'Chinese', endonym: '中文' };

// In the registry's order.
export const languageNames: readonly LanguageNames[] = [EN, KO, ES, FR, DE, PT, JA, ZH];
