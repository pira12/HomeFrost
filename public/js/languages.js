// The languages the dashboard can be shown in. Shared by the server (to check the setting) and the browser.
// To add one: a file in locales/ with the same code, and a line here. See docs/development.md.
export const LANGUAGES = {
  en: 'English',
  nl: 'Nederlands',
  de: 'Deutsch',
};

/** The language to use: the chosen one, or with "auto" the first of the browser's languages HomeFrost has. */
export function pickLanguage(setting, browser = []) {
  if (Object.hasOwn(LANGUAGES, setting)) return setting;
  for (const tag of browser) {
    const base = String(tag).toLowerCase().split('-')[0];
    if (Object.hasOwn(LANGUAGES, base)) return base;
  }
  return 'en';
}
