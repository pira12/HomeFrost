import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWidget, publicWidget } from '../../lib/widgets/validate.js';

const type = {
  id: 'svc', name: 'Service', category: 'Other', icon: 'svc', description: '',
  fields: [
    { key: 'url', label: 'URL', type: 'url', required: true },
    { key: 'apiKey', label: 'API key', type: 'secret', required: true },
    { key: 'password', label: 'Password', type: 'secret' },
    { key: 'mode', label: 'Mode', type: 'select', options: ['x', { value: 'y', label: 'Y' }], default: 'y' },
    { key: 'n', label: 'Count', type: 'number', min: 1, max: 10, default: 5 },
    { key: 'on', label: 'On', type: 'boolean' },
    { key: 'items', label: 'Items', type: 'list', itemFields: [{ key: 'name', label: 'Name', type: 'text', required: true }, { key: 'link', label: 'Link', type: 'url' }] },
  ],
  views: { first: 'First', second: 'Second' },
  sizes: ['medium', 'small'],
  options: [{ key: 'days', label: 'Days', type: 'number', default: 7, min: 1, max: 30 }],
  badge: 'Queue',
  interval: 60,
  fetch: async () => ({ data: null }),
};
const base = { config: { url: 'http://nas:8989' }, secrets: { apiKey: 'k1' } };

test('fills defaults', () => {
  const { widget, errors } = validateWidget(base, type);
  assert.deepEqual(errors, []);
  assert.match(widget.id, /^[a-z0-9-]{8,}$/);
  assert.equal(widget.type, 'svc');
  assert.equal(widget.title, 'Service');
  assert.equal(widget.view, 'first');
  assert.equal(widget.size, 'medium');
  assert.equal(widget.interval, 60);
  assert.equal(widget.verifyTls, true);
  assert.equal(widget.badgeApp, '');
  assert.deepEqual(widget.config, { url: 'http://nas:8989', mode: 'y', n: 5, on: false, items: [] });
  assert.deepEqual(widget.options, { days: 7 });
  assert.deepEqual(widget.secrets, { apiKey: 'k1' });
});

test('rejects bad values', () => {
  const r = validateWidget({
    ...base, title: 'x'.repeat(100), view: 'nope', size: 'huge', verifyTls: false,
    config: { url: 'http://nas', mode: 'z', n: 99, items: [{ name: 'a', link: 'http://ok' }, { name: '' }] },
    options: { days: 0 }, badgeApp: 'docker:sonarr',
  }, type);
  assert.equal(r.widget.title.length, 60);
  assert.equal(r.widget.verifyTls, false);
  assert.equal(r.widget.config.n, 10);
  assert.equal(r.widget.options.days, 1);
  assert.equal(r.widget.badgeApp, 'docker:sonarr');
  assert.equal(r.errors.length, 4); // view, size, mode, items[1].name
  assert.ok(validateWidget({ ...base, config: { url: 'http://nas', items: Array(21).fill({ name: 'a' }) } }, type).errors.length);
  assert.ok(validateWidget({ ...base, badgeApp: 'x'.repeat(201) }, type).errors.length);
  assert.ok(validateWidget({ config: { url: 'http://nas' } }, type).errors.some((e) => /API key/.test(e)));
  assert.ok(validateWidget({ secrets: { apiKey: 'k' } }, type).errors.some((e) => /URL/.test(e)));
});

test('rejects javascript url', () => {
  for (const url of ['javascript:alert(1)', 'file:///etc/passwd', 'http://{host}:8989', 'not a url']) {
    const { errors } = validateWidget({ ...base, config: { url } }, type);
    assert.ok(errors.some((e) => /URL/.test(e)), url);
  }
  const { errors } = validateWidget({ ...base, config: { url: 'http://nas', items: [{ name: 'a', link: 'javascript:x' }] } }, type);
  assert.equal(errors.length, 1);
});

test('keeps secret when omitted', () => {
  const first = validateWidget({ ...base, secrets: { apiKey: 'k1', password: 'p1' } }, type).widget;
  const edit = validateWidget({ title: 'Mine', config: { url: 'http://nas:1' } }, type, first);
  assert.deepEqual(edit.errors, []);
  assert.equal(edit.widget.id, first.id);
  assert.deepEqual(edit.widget.secrets, { apiKey: 'k1', password: 'p1' });
  const blank = validateWidget({ secrets: { apiKey: '', password: '   ' } }, type, first);
  assert.deepEqual(blank.widget.secrets, { apiKey: 'k1', password: 'p1' });
  const replaced = validateWidget({ secrets: { apiKey: 'k2' } }, type, first);
  assert.deepEqual(replaced.widget.secrets, { apiKey: 'k2', password: 'p1' });
  // unchanged fields of the saved widget are kept on a partial edit
  assert.equal(replaced.widget.config.url, 'http://nas:8989');
});

test('clearSecrets removes', () => {
  const first = validateWidget({ ...base, secrets: { apiKey: 'k1', password: 'p1' } }, type).widget;
  const cleared = validateWidget({ clearSecrets: ['password'] }, type, first);
  assert.deepEqual(cleared.errors, []);
  assert.deepEqual(cleared.widget.secrets, { apiKey: 'k1' });
  assert.ok(validateWidget({ clearSecrets: ['apiKey'] }, type, first).errors.some((e) => /API key/.test(e)));
});

test('clamps interval', () => {
  assert.equal(validateWidget({ ...base, interval: 1 }, type).widget.interval, 10);
  assert.equal(validateWidget({ ...base, interval: 99999 }, type).widget.interval, 3600);
  assert.equal(validateWidget({ ...base, interval: 'abc' }, type).widget.interval, 60);
  assert.equal(validateWidget({ ...base, interval: 45.4 }, type).widget.interval, 45);
  assert.equal(validateWidget(base, { ...type, interval: undefined }).widget.interval, 30);
});

test('ignores undeclared keys', () => {
  const { widget } = validateWidget({ ...base, config: { url: 'http://nas', evil: 1, __proto__: { x: 1 } }, secrets: { apiKey: 'k', other: 's' } }, type);
  assert.equal('evil' in widget.config, false);
  assert.deepEqual(widget.secrets, { apiKey: 'k' });
});

test('publicWidget hides secrets', () => {
  const { widget } = validateWidget({ ...base, secrets: { apiKey: 'SECRET123' } }, type);
  const pub = publicWidget(widget);
  assert.deepEqual(Object.keys(pub).sort(), ['badgeApp', 'config', 'id', 'interval', 'options', 'order', 'page', 'secretsSet', 'size', 'title', 'type', 'verifyTls', 'view']);
  assert.deepEqual(pub.secretsSet, { apiKey: true });
  assert.ok(!JSON.stringify(pub).includes('SECRET123'));
});

// ---- secret itemFields in list fields (Custom API headers) ----
const hType = {
  ...type,
  fields: [
    { key: 'url', label: 'URL', type: 'url', required: true },
    { key: 'headers', label: 'Headers', type: 'list', itemFields: [
      { key: 'name', label: 'Name', type: 'text', required: true },
      { key: 'value', label: 'Value', type: 'secret', required: true },
    ] },
  ],
};
const hBase = { config: { url: 'http://x:1', headers: [{ name: 'X-Api-Key', value: 's3cret-one' }, { name: 'X-Team', value: 'abcd' }] } };

test('list secret items are split into secrets keyed by the first field', () => {
  const { widget, errors } = validateWidget(hBase, hType);
  assert.deepEqual(errors, []);
  assert.deepEqual(widget.config.headers, [{ name: 'X-Api-Key' }, { name: 'X-Team' }]);
  assert.deepEqual({ ...widget.secrets.headers }, { 'X-Api-Key': 's3cret-one', 'X-Team': 'abcd' });
  assert.ok(!JSON.stringify(widget.config).includes('s3cret'));
  const pub = publicWidget(widget);
  assert.ok(!JSON.stringify(pub).includes('s3cret'));
  assert.deepEqual(pub.secretsSet.headers, { 'X-Api-Key': true, 'X-Team': true });
});

test('list secret items are kept when omitted, replaced when sent, dropped with their row', () => {
  const first = validateWidget(hBase, hType).widget;
  const stored = JSON.parse(JSON.stringify(first));
  const edit = validateWidget({ config: { headers: [{ name: 'X-Api-Key', value: '' }, { name: 'X-Team', value: 'new-val' }, { name: 'X-Added', value: 'zzzz' }] } }, hType, stored);
  assert.deepEqual(edit.errors, []);
  assert.deepEqual({ ...edit.widget.secrets.headers }, { 'X-Api-Key': 's3cret-one', 'X-Team': 'new-val', 'X-Added': 'zzzz' });
  const removed = validateWidget({ config: { headers: [{ name: 'X-Team' }] } }, hType, stored);
  assert.deepEqual({ ...removed.widget.secrets.headers }, { 'X-Team': 'abcd' });
  const none = validateWidget({ config: { headers: [] } }, hType, stored);
  assert.deepEqual({ ...none.widget.secrets.headers }, {});
  // a row sent without any value and without a saved one is an error; renaming loses the old secret
  const bad = validateWidget({ config: { headers: [{ name: 'Renamed' }] } }, hType, stored);
  assert.match(bad.errors.join(' '), /Value is required/);
});

test('list secret items reject duplicate, empty and prototype keys', () => {
  for (const names of [['A', 'a'], ['A', 'A'], ['__proto__'], ['constructor'], ['']]) {
    const { errors } = validateWidget({ config: { url: 'http://x:1', headers: names.map((name) => ({ name, value: 'vvvv' })) } }, hType);
    assert.ok(errors.length, `expected error for ${JSON.stringify(names)}`);
  }
  const ok = validateWidget(hBase, hType).widget;
  assert.equal(Object.getPrototypeOf(ok.secrets.headers), null);
  assert.equal(ok.secrets.headers.polluted, undefined);
  assert.equal({}.polluted, undefined);
});

test('list secret values are length-capped and trimmed', () => {
  const { widget } = validateWidget({ config: { url: 'http://x:1', headers: [{ name: 'A', value: `  ${'x'.repeat(2000)}  ` }] } }, hType);
  assert.equal(widget.secrets.headers.A.length, 1024);
});

test('rejects a username or password inside a URL field, without echoing it', () => {
  for (const url of ['http://user:pass@nas:8989', 'https://user@nas', 'http://:secret@nas']) {
    const { widget, errors } = validateWidget({ ...base, config: { url } }, type);
    assert.deepEqual(errors, ['Put the username and password in their own fields, not in the URL']);
    assert.equal(widget.config.url, '');
  }
  const { errors } = validateWidget({ ...base, config: { url: 'http://nas:8989', items: [{ name: 'a', link: 'http://u:p@x' }] } }, type);
  assert.equal(errors.length, 1);
  assert.doesNotMatch(errors[0], /u:p/);
});

test('interval respects the type minInterval', () => {
  const slow = { ...type, interval: 900, minInterval: 900 };
  assert.equal(validateWidget({ ...base, interval: 60 }, slow).widget.interval, 900);
  assert.equal(validateWidget(base, slow).widget.interval, 900);
  assert.equal(validateWidget({ ...base, interval: 1800 }, slow).widget.interval, 1800);
});
