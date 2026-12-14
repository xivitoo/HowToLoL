// App languages. UI texts live in src/lang/<code>.json (translation keys); DATA_LOCALES maps
// each app language to the Data Dragon locale used for champion and item texts. To add a
// language: add lang/<code>.json, register it in shared/i18n and add an entry here.
export const DATA_LOCALES: Record<string, string> = {
  en: 'en_US',
  es: 'es_ES',
};

export const DEFAULT_LANGUAGE = 'en';

export function normalizeLanguage(lang?: string | null): 'en' | 'es' {
  return lang === 'es' ? 'es' : DEFAULT_LANGUAGE;
}
