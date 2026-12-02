// Translations for the dashboard and widgets. The English text is the key, so anything without a
// translation simply stays English:
//
//   t('Nothing playing')                 → 'Niets aan het afspelen'
//   t('Next: {title}', { title })        → placeholders in {braces}
//   tn(n, '{n} app', '{n} apps')         → singular or plural, by the language's own rules
//
// The language comes from Appearance → Language (rendered into <html data-lang> by the server);
// "auto" follows the browser. Dates and numbers follow it too, through `locale`.
import { pickLanguage } from './languages.js';

// Outside a browser (the server's tests import widget helpers) everything stays English.
const inBrowser = typeof document !== 'undefined';
const setting = inBrowser ? document.documentElement.dataset.lang || 'auto' : 'en';
export const lang = inBrowser ? pickLanguage(setting, navigator.languages || [navigator.language]) : 'en';
/** For toLocaleDateString and Intl: the chosen language, or the browser's own locale with "auto". */
export const locale = setting === 'auto' ? undefined : lang;

let dict = {};
if (lang !== 'en') {
  try { dict = (await import(`./locales/${lang}.js`)).default; }
  catch (e) { console.warn(`[homefrost] no ${lang} translations: ${e.message}`); }
}
if (inBrowser) document.documentElement.lang = lang;

const fill = (s, vars) => (vars ? s.replace(/\{(\w+)\}/g, (m, k) => (Object.hasOwn(vars, k) ? String(vars[k]) : m)) : s);

export function t(text, vars) {
  const tr = dict[text];
  return fill(typeof tr === 'string' ? tr : text, vars);
}

const plural = new Intl.PluralRules(lang);
export function tn(n, one, other, vars = {}) {
  const key = plural.select(n) === 'one' ? one : other;
  return t(key, { n, ...vars });
}

/** Translates the fixed text in a page: elements with data-i18n (text), data-i18n-placeholder, -title, -aria-label. */
export function translatePage(root = document) {
  for (const node of root.querySelectorAll('[data-i18n]')) node.textContent = t(node.dataset.i18n);
  for (const attr of ['placeholder', 'title', 'aria-label']) {
    for (const node of root.querySelectorAll(`[data-i18n-${attr}]`)) node.setAttribute(attr, t(node.getAttribute(`data-i18n-${attr}`)));
  }
}
