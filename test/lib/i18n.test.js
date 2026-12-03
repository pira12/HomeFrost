// Translations: every text the dashboard and widgets pass to t()/tn() must be in every language file,
// nothing in a language file may be unused, and {placeholders} must match the English text.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { LANGUAGES, pickLanguage } from '../../public/js/languages.js';

const ROOT = path.resolve('public');

// Texts that reach t() as variables, not literals: they come from the server as English.
const DYNAMIC = [
  // weather conditions (lib/widgets/types/weather.js)
  'Clear', 'Mostly clear', 'Partly cloudy', 'Overcast', 'Fog', 'Rime fog', 'Light drizzle', 'Drizzle', 'Heavy drizzle',
  'Freezing drizzle', 'Light rain', 'Rain', 'Heavy rain', 'Freezing rain', 'Light snow', 'Snow', 'Heavy snow', 'Snow grains',
  'Light showers', 'Showers', 'Heavy showers', 'Snow showers', 'Heavy snow showers', 'Thunderstorm', 'Thunderstorm with hail', 'Unknown',
  // what Sonarr, Radarr and Lidarr miss (lib/widgets/types/*.js `noun`)
  'episodes', 'movies', 'albums',
  // what the assistant looked at (lib/assistant.js TOOLS labels)
  'Checked the apps', 'Looked at the widgets', 'Read a widget', 'Checked the server', 'Looked at the bookmarks',
];

function walk(dir, out = []) {
  for (const f of fs.readdirSync(dir)) {
    const p = path.join(dir, f);
    if (fs.statSync(p).isDirectory()) { if (f !== 'locales') walk(p, out); } else out.push(p);
  }
  return out;
}

const unquote = (s) => s.replace(/\\'/g, "'").replace(/\\\\/g, '\\');
export function sourceKeys() {
  const keys = new Set(DYNAMIC);
  for (const file of walk(ROOT)) {
    const src = fs.readFileSync(file, 'utf8');
    if (file.endsWith('.js')) {
      for (const m of src.matchAll(/(?<![\w.])(?:t|tr)\(\s*'((?:[^'\\]|\\.)*)'/g)) keys.add(unquote(m[1]));
      for (const m of src.matchAll(/(?<![\w.])tn\([^,]+,\s*'((?:[^'\\]|\\.)*)',\s*'((?:[^'\\]|\\.)*)'/g)) { keys.add(unquote(m[1])); keys.add(unquote(m[2])); }
    } else if (file.endsWith('.html')) {
      for (const m of src.matchAll(/data-i18n(?:-[a-z-]+)?="([^"]*)"/g)) keys.add(m[1].replace(/&amp;/g, '&'));
    }
  }
  return keys;
}

const placeholders = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');

test('i18n: the language list and "auto"', () => {
  assert.equal(pickLanguage('nl', ['de-DE']), 'nl');
  assert.equal(pickLanguage('auto', ['fr-FR', 'de-AT', 'nl']), 'de');
  assert.equal(pickLanguage('auto', ['fr']), 'en');
  assert.equal(pickLanguage('xx', []), 'en');
  assert.ok(Object.keys(LANGUAGES).includes('en'));
});

test('i18n: found the texts to translate', () => {
  const keys = sourceKeys();
  for (const k of ['Good morning', 'Nothing playing', '{n} apps', 'Search apps or {engine}', 'Cancel', '+{n} more']) assert.ok(keys.has(k), k);
  assert.ok(keys.size > 200, `only ${keys.size} texts found`);
});

for (const code of Object.keys(LANGUAGES).filter((c) => c !== 'en')) {
  test(`i18n: ${LANGUAGES[code]} (${code}) is complete, current and keeps its placeholders`, async () => {
    const file = path.join(ROOT, 'js', 'locales', `${code}.js`);
    assert.ok(fs.existsSync(file), `public/js/locales/${code}.js is missing`);
    const dict = (await import(file)).default;
    const keys = sourceKeys();
    const missing = [...keys].filter((k) => typeof dict[k] !== 'string' || !dict[k].trim());
    const unused = Object.keys(dict).filter((k) => !keys.has(k));
    const wrong = Object.entries(dict).filter(([k, v]) => keys.has(k) && placeholders(k) !== placeholders(v)).map(([k, v]) => `${k} → ${v}`);
    assert.deepEqual(missing, [], `missing in ${code}.js`);
    assert.deepEqual(unused, [], `no longer used, remove from ${code}.js`);
    assert.deepEqual(wrong, [], `placeholders differ in ${code}.js`);
  });
}
