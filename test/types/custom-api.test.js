import { test } from 'node:test';
import assert from 'node:assert/strict';
import customApi from '../../lib/widgets/types/custom-api.js';
import { fakeHttp } from '../helpers/fake-http.js';
import { validateWidget } from '../../lib/widgets/validate.js';

const payload = {
  stats: { cpu: 0.37, pct: 37, tiny: 0.8, mem: '2048', up: 3700, name: 'core-1', list: [1, 2, 3] },
  items: [{ n: 'alpha', s: 'up', extra: { v: 1 } }, { n: 'beta', s: 'down' }, { s: 'x' }],
};
const base = (over = {}) => ({
  view: 'values', size: 'medium', options: {}, settings: {}, services: {},
  config: { url: 'http://svc:9000/api/stats', method: 'GET', body: '', headers: [], values: [], listPath: '', rowTitle: '', rowSubtitle: '' },
  secrets: { headers: {} },
  http: fakeHttp({ 'GET /api/stats': { data: payload }, 'POST /api/stats': { data: payload } }),
  ...over,
});
const withConfig = (c, extra = {}) => { const b = base(extra); b.config = { ...b.config, ...c }; return b; };

test('reads values by path', async () => {
  const ctx = withConfig({ values: [
    { label: 'CPU', path: 'stats.cpu', format: 'fraction' },
    { label: 'Pct', path: 'stats.pct', format: 'percent' },
    { label: 'Tiny', path: 'stats.tiny', format: 'percent' },
    { label: 'Mem', path: 'stats.mem', format: 'bytes' },
    { label: 'Up', path: 'stats.up', format: 'duration' },
    { label: 'Name', path: 'stats.name', format: 'text' },
    { label: 'Count', path: 'stats.list.length', format: 'number' },
    { label: 'Second', path: 'stats.list[1]', format: 'number' },
    { label: 'Missing', path: 'stats.nope', format: 'number' },
  ] });
  const { data } = await customApi.fetch(ctx);
  assert.deepEqual(data.values.map((v) => [v.label, v.value, v.format]), [
    ['CPU', 0.37, 'percent'], ['Pct', 0.37, 'percent'], ['Tiny', 0.008, 'percent'], ['Mem', 2048, 'bytes'], ['Up', 3700, 'duration'], ['Name', 'core-1', 'text'],
    ['Count', 3, 'number'], ['Second', 2, 'number'], ['Missing', null, 'number'],
  ]);
});

test('list view maps rows', async () => {
  const ctx = withConfig({ listPath: 'items', rowTitle: 'n', rowSubtitle: 's' }, { view: 'list' });
  const { data } = await customApi.fetch(ctx);
  assert.deepEqual(data.rows, [{ title: 'alpha', subtitle: 'up' }, { title: 'beta', subtitle: 'down' }, { title: '', subtitle: 'x' }]);
  await assert.rejects(() => customApi.fetch(withConfig({ listPath: 'stats.name', rowTitle: 'n' }, { view: 'list' })), /array/);
});

test('rejects prototype paths', async () => {
  const ctx = withConfig({ values: [
    { label: 'A', path: '__proto__', format: 'text' }, { label: 'B', path: 'stats.constructor', format: 'text' },
    { label: 'C', path: 'stats.__proto__.polluted', format: 'text' }, { label: 'D', path: 'constructor.prototype', format: 'text' },
    { label: 'E', path: 'stats.name.constructor', format: 'text' },
  ] });
  const { data } = await customApi.fetch(ctx);
  assert.deepEqual(data.values.map((v) => v.value), [null, null, null, null, null]);
  assert.equal({}.polluted, undefined);
  // never evaluates anything
  globalThis.__pwned = 0;
  const r = await customApi.fetch(withConfig({ values: [{ label: 'X', path: 'globalThis.__pwned=1', format: 'text' }, { label: 'Y', path: '(1+1)', format: 'text' }] }));
  assert.equal(globalThis.__pwned, 0);
  assert.deepEqual(r.data.values.map((v) => v.value), [null, null]);
});

test('header values never in output', async () => {
  const SECRET = 'HEADER-SECRET-VALUE-123';
  const http = fakeHttp({ 'GET /api/stats': { data: { echo: SECRET, stats: { name: `x ${SECRET} y` } } } });
  const ctx = withConfig({ headers: [{ name: 'X-Api-Key' }, { name: 'X-Other' }], values: [{ label: 'N', path: 'stats.name', format: 'text' }, { label: SECRET, path: 'echo', format: 'text' }] },
    { http, secrets: { headers: { 'X-Api-Key': SECRET, 'X-Other': 'other-secret-9' } } });
  const out = await customApi.fetch(ctx);
  assert.equal(http.calls[0].headers['X-Api-Key'] ?? http.calls[0].headers['x-api-key'], SECRET);
  assert.equal(http.calls[0].headers['X-Other'] ?? http.calls[0].headers['x-other'], 'other-secret-9');
  assert.equal(http.calls[0].sameOriginRedirects, true);
  assert.ok(!JSON.stringify(out).includes(SECRET));
  assert.ok(!JSON.stringify(out).includes('other-secret-9'));
  // errors do not carry them either
  const failing = withConfig({ headers: [{ name: 'X-Api-Key' }] }, { http: fakeHttp({}), secrets: { headers: { 'X-Api-Key': SECRET } } });
  await assert.rejects(() => customApi.fetch(failing), (e) => !e.message.includes(SECRET) && !e.message.includes('svc'));
  // the stored widget keeps values in secrets only, never in config
  const type = customApi;
  const { widget, errors } = validateWidget({ config: { url: 'http://svc:9000/a', headers: [{ name: 'X-Api-Key', value: SECRET }] } }, type);
  assert.deepEqual(errors, []);
  assert.ok(!JSON.stringify(widget.config).includes(SECRET));
  assert.equal(widget.secrets.headers['X-Api-Key'], SECRET);
});

test('post body, forbidden headers and bad payloads', async () => {
  const http = fakeHttp({ 'POST /api/stats': { data: payload } });
  await customApi.fetch(withConfig({ method: 'POST', body: '{"q":1}', values: [] }, { http }));
  assert.equal(http.calls[0].method, 'POST');
  assert.deepEqual(http.calls[0].body, { q: 1 });
  await assert.rejects(() => customApi.fetch(withConfig({ method: 'POST', body: '{nope' })), /JSON/);
  await assert.rejects(() => customApi.fetch(withConfig({ headers: [{ name: 'Host' }] }, { secrets: { headers: { Host: 'evil' } } })), /header/i);
  await assert.rejects(() => customApi.fetch(withConfig({ headers: [{ name: 'Bad Name' }] }, { secrets: { headers: { 'Bad Name': 'x' } } })), /header/i);
  await assert.rejects(() => customApi.fetch(base({ http: fakeHttp({ 'GET /api/stats': { data: 'text' } }) })), /unexpected|JSON/i);
  assert.ok(customApi.demo('values', 'small').values.length);
  assert.ok(customApi.demo('list', 'small').rows.length);
});

test('header names are rejected at save time', () => {
  const ok = validateWidget({ config: { url: 'http://svc/a', headers: [{ name: 'X-Api-Key', value: 'vvvv' }] } }, customApi);
  assert.deepEqual(ok.errors, []);
  for (const name of ['Host', 'content-length', 'Bad Name', 'X_Key', 'a'.repeat(81)]) {
    const r = validateWidget({ config: { url: 'http://svc/a', headers: [{ name, value: 'vvvv' }] } }, customApi);
    assert.match(r.errors.join(' '), /Header name must be/, name);
  }
});
