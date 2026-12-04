import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ADDRESSES, cleanAddress, spoken } from '../../public/js/address.js';
import { applySettings, adminView, publicView } from '../../lib/settings.js';
import { systemPrompt } from '../../lib/assistant.js';
import { defaults } from '../../lib/store.js';

test('cleanAddress: the classic forms and your own words; markup, numbers and long text are dropped', () => {
  for (const a of ADDRESSES) assert.equal(cleanAddress(a), a);
  assert.equal(cleanAddress('  Master   James '), 'Master James');
  assert.equal(cleanAddress("Ma'am"), "Ma'am");
  assert.equal(cleanAddress('Señora'), 'Señora');
  assert.equal(cleanAddress('<b>boss</b>'), '');
  assert.equal(cleanAddress('Agent 47'), '');
  assert.equal(cleanAddress(null), '');
  assert.equal(cleanAddress('x'.repeat(60)).length, 40);
});

test('spoken: the classic forms are translated, your own words are said as typed', () => {
  const t = (k) => ({ sir: 'meneer' })[k] || k;
  assert.equal(spoken('sir', t), 'meneer');
  assert.equal(spoken('Master James', t), 'Master James');
  assert.equal(spoken('', t), '');
  assert.equal(spoken(undefined, t), '');
});

test('the setting is saved cleaned, and every dashboard viewer gets it for the greeting', () => {
  let { settings: s } = applySettings(defaults().settings, { address: 'my lady' });
  assert.equal(s.address, 'my lady');
  assert.equal(publicView(s).address, 'my lady');
  assert.equal(adminView(s).address, 'my lady');
  ({ settings: s } = applySettings(s, { address: '<script>' }));
  assert.equal(s.address, '');
  assert.equal(defaults().settings.address, '');
});

test('Butler is told how to address you, or not to use a title at all', () => {
  assert.match(systemPrompt({ address: 'master' }), /Address the person as "master"/);
  assert.match(systemPrompt({}), /Do not use a form of address/);
});
