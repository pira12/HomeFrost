import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadTypes, getType, catalog, checkType } from '../../lib/widgets/registry.js';

const GOOD = `export default {
  id: 'good', name: 'Good', category: 'Other', icon: 'good', description: 'A good type.',
  fields: [
    { key: 'url', label: 'URL', type: 'url', required: true },
    { key: 'apiKey', label: 'API key', type: 'secret' },
    { key: 'rows', label: 'Rows', type: 'list', itemFields: [{ key: 'name', label: 'Name', type: 'text' }] },
  ],
  views: { main: 'Main' }, sizes: ['small', 'medium'],
  options: [{ key: 'days', label: 'Days', type: 'number', default: 7 }],
  badge: 'Things', interval: 60,
  async fetch() { return { data: {} }; },
  demo() { return {}; },
};`;

function typesDir(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gb-types-'));
  for (const [name, src] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), src);
  return dir;
}

test('loads clock', async () => {
  const types = await loadTypes();
  const clock = types.get('clock');
  assert.ok(clock);
  assert.equal(getType('clock'), clock);
  assert.equal(typeof clock.fetch, 'function');
  assert.equal(clock.category, 'Built-in');
  assert.deepEqual(await clock.fetch({ config: { timezone: 'Europe/Amsterdam' } }), { data: { tz: 'Europe/Amsterdam', format: 'auto', seconds: false } });
  assert.deepEqual(clock.demo('digital', 'small'), { tz: null, format: 'auto', seconds: false });
  assert.equal(getType('nope'), undefined);
});

test('catalog has no functions', async (t) => {
  await loadTypes(typesDir({ 'good.js': GOOD }));
  const cat = catalog();
  assert.equal(cat.length, 1);
  const walk = (v) => {
    assert.notEqual(typeof v, 'function');
    if (v && typeof v === 'object') for (const x of Object.values(v)) walk(x);
  };
  walk(cat);
  assert.deepEqual(JSON.parse(JSON.stringify(cat)), cat);
  const g = cat[0];
  assert.equal(g.id, 'good');
  assert.equal(g.fields.find((f) => f.key === 'apiKey').type, 'secret');
  assert.deepEqual(g.views, { main: 'Main' });
  assert.deepEqual(g.sizes, ['small', 'medium']);
  assert.equal(g.badge, 'Things');
  assert.equal(g.interval, 60);
  assert.equal(g.hasDemo, true);
  t.after(() => loadTypes());
});

test('skips invalid module', async (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  const dir = typesDir({
    'good.js': GOOD,
    'broken.js': 'export default {',                                   // syntax error
    'mismatch.js': GOOD,                                                // id !== filename
    'nofetch.js': GOOD.replace("id: 'good'", "id: 'nofetch'").replace('async fetch() { return { data: {} }; },', ''),
    'badsize.js': GOOD.replace("id: 'good'", "id: 'badsize'").replace("'small', 'medium'", "'huge'"),
    'secretopt.js': GOOD.replace("id: 'good'", "id: 'secretopt'").replace("type: 'number', default: 7", "type: 'secret'"),
    'throws.js': "throw new Error('boom'); export default {};",
    '_helper.js': 'export const shared = 1;',                           // helpers are skipped silently
    'notes.txt': 'not a module',
  });
  const types = await loadTypes(dir);
  assert.deepEqual([...types.keys()], ['good']);
  assert.equal(warn.mock.callCount(), 6);
  assert.ok(!warn.mock.calls.some((c) => String(c.arguments[0]).includes('_helper')));
  t.after(() => loadTypes());
});

test('list fields may carry one secret item field keyed by a leading text field', () => {
  const mk = (itemFields) => ({
    id: 'x', name: 'X', category: 'Other', icon: 'x', description: '',
    fields: [{ key: 'headers', label: 'Headers', type: 'list', itemFields }],
    views: { a: 'A' }, sizes: ['small'], fetch: async () => ({ data: null }),
  });
  const name = { key: 'name', label: 'Name', type: 'text', required: true };
  const value = { key: 'value', label: 'Value', type: 'secret', required: true };
  checkType(mk([name, value]), 'x');
  assert.throws(() => checkType(mk([value, name]), 'x'), /secret/);                 // key field must come first
  assert.throws(() => checkType(mk([{ ...name, type: 'url' }, value]), 'x'), /secret/); // and be text
  assert.throws(() => checkType(mk([{ ...name, required: false }, value]), 'x'), /secret/);
  assert.throws(() => checkType(mk([name, value, { ...value, key: 'other' }]), 'x'), /secret/); // only one
  // lists (and so their secrets) are still never allowed in options
  assert.throws(() => checkType({ ...mk([name]), options: [{ key: 'l', label: 'L', type: 'list', itemFields: [name, value] }] }, 'x'), /list not allowed/);
});

test('optional minInterval is checked and exposed in the catalog', async (t) => {
  const base = { id: 'x', name: 'X', category: 'Other', icon: 'x', description: '', fields: [], views: { main: 'Main' }, sizes: ['small'], fetch() {} };
  checkType({ ...base, minInterval: 900, interval: 900 }, 'x');
  for (const bad of ['900', 5, 4000, NaN]) assert.throws(() => checkType({ ...base, minInterval: bad }, 'x'), /minInterval/);
  assert.throws(() => checkType({ ...base, minInterval: 900, interval: 60 }, 'x'), /minInterval/);
  await loadTypes(typesDir({ 'good.js': GOOD.replace('interval: 60,', 'interval: 600, minInterval: 300,') }));
  assert.equal(catalog()[0].minInterval, 300);
  t.after(() => loadTypes());
});

test('weather polls every 15 minutes at most', async () => {
  const types = await loadTypes();
  assert.equal(types.get('weather').minInterval, 900);
  assert.equal(types.get('weather').interval, 900);
});
