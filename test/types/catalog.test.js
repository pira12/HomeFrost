// The service catalog adapted from Valet: every entry runs against the sample response it carries, the way it would
// run against the real service, and must show what its `expect` says. Mirrors Valet's own service check.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { statusError } from '../../lib/widgets/http.js';
import { loadTypes, getType, catalog, checkType } from '../../lib/widgets/registry.js';

await loadTypes();
const entries = catalog().filter((c) => c.renderer === 'catalog').map((c) => getType(c.id));

/** Answers like the service in the entry's sample would. */
function sampleHttp(def, { status = 200 } = {}) {
  const auth = def.auth || {};
  const login = typeof auth === 'object' ? auth.login : undefined;
  const hand = typeof auth === 'object' ? auth.handshake : undefined;
  const options = { url: 'http://svc', session: 'tok', ...def.sampleOptions };
  const gets = [...Object.entries(typeof def.get === 'function' ? def.get(options) : def.get), ...Object.entries(def.then?.(def.sample, options) ?? {})];
  const pathOf = (g) => (typeof g === 'string' ? g : g.path);
  const bodyOf = (b) => (b == null ? undefined : typeof b === 'object' && !(b instanceof URLSearchParams) ? JSON.stringify(b) : String(b));
  let signedIn = false;
  const calls = [];
  async function request(url, opts = {}) {
    calls.push({ url, ...opts });
    const headers = Object.fromEntries(Object.entries(opts.headers || {}).map(([k, v]) => [k.toLowerCase(), v]));
    if (login && !signedIn && url.endsWith(login)) {
      signedIn = true;
      const a = def.loginSample ?? { token: 'tok', access_token: 'tok', accessToken: 'tok', AccessToken: 'tok', access: 'tok', result: 'tok', sid: 'tok', jwt: 'tok', data: { sid: 'tok' } };
      return { status: 200, headers: { 'set-cookie': ['sid=abc; Path=/'] }, data: typeof a === 'string' ? a : JSON.stringify(a) };
    }
    if (hand && !headers[hand.header.toLowerCase()]) {
      if (!opts.okStatus?.includes(hand.status)) throw statusError(hand.status);
      return { status: hand.status, headers: { [hand.header.toLowerCase()]: 'session-1' }, data: '' };
    }
    if (status !== 200) throw statusError(status);
    const u = new URL(url);
    const asked = u.pathname + u.search.replace(/[?&](apikey|api_key|apiKey|token|key|auth)=[^&]*/g, '').replace(/^&/, '?');
    const same = gets.filter(([, g]) => pathOf(g) === asked || pathOf(g).split('?')[0] === u.pathname);
    const body = bodyOf(opts.body);
    const hit = same.find(([, g]) => typeof g === 'object' && g.body != null && bodyOf(g.body) === body) ?? same.find(([, g]) => pathOf(g) === asked) ?? same[0];
    const out = hit ? def.sample[hit[0]] : undefined;
    const as = hit && typeof hit[1] === 'object' ? hit[1].as : undefined;
    if (as === 'headers') return { status: 200, headers: out, data: '' };
    return { status: 200, headers: {}, data: as === 'text' ? String(out) : JSON.stringify(out ?? {}) };
  }
  return { request, calls, get: (url, o) => request(url, { ...o, method: 'GET' }), post: (url, body, o) => request(url, { ...o, method: 'POST', body }) };
}

/** The config a person would fill in, split the way HomeFrost stores it. */
function sampleConfig(type) {
  const values = { url: 'http://svc', key: 'sample-key', username: 'u', password: 'p', ...type.def.sampleOptions };
  const config = {}, secrets = {};
  for (const f of type.fields) {
    if (values[f.key] === undefined) continue;
    const v = Array.isArray(values[f.key]) && f.type === 'textarea' ? values[f.key].join('\n') : values[f.key];
    (f.type === 'secret' ? secrets : config)[f.key] = v;
  }
  return { config, secrets };
}

const shownOf = (data) => Object.fromEntries(data.items.map((i) => [i.label ?? i.name ?? i.title, i.value ?? i.meta ?? i.subtitle ?? i.ok]));

test('the catalog loads more than a hundred services, and leaves hand-made widgets alone', () => {
  assert.ok(entries.length > 100, `only ${entries.length} catalog types`);
  for (const id of ['plex', 'sabnzbd', 'transmission', 'adguard', 'portainer', 'frigate']) assert.notEqual(getType(id).renderer, 'catalog', id);
  for (const t of entries) checkType(t, t.id);
});

for (const type of entries) {
  test(`catalog: ${type.id} shows its sample`, async () => {
    const def = type.def;
    const { config, secrets } = sampleConfig(type);
    const http = sampleHttp(def);
    const r = await type.fetch({ view: 'overview', config, secrets, http });
    assert.ok(['stats', 'list', 'status'].includes(r.data.kind));
    assert.ok(Array.isArray(r.data.items));
    const shown = shownOf(r.data);
    for (const [k, want] of Object.entries(def.expect ?? {})) assert.equal(String(shown[k]), String(want), `"${k}"`);
    if (r.data.kind === 'stats') for (const i of r.data.items) assert.ok(!['–', 'undefined', 'NaN', 'null'].includes(String(i.value)), `"${i.label}" came up empty`);
    assert.deepEqual(type.demo('overview').items.length, r.data.items.length);
    // an error from the service is an error, and never carries the key
    await assert.rejects(type.fetch({ view: 'overview', config, secrets, http: sampleHttp(def, { status: 500 }) }), (e) => !/sample-key/.test(e.message));
  });
}

test('catalog: keys go where the service wants them', async () => {
  const byAuth = (pred) => entries.find((t) => pred(t.def.auth));
  const bearer = byAuth((a) => a === 'bearer');
  const http = sampleHttp(bearer.def);
  await bearer.fetch({ view: 'overview', ...sampleConfig(bearer), http });
  assert.equal(http.calls[0].headers.Authorization, 'Bearer sample-key');

  const query = byAuth((a) => a && typeof a === 'object' && 'query' in a);
  const h2 = sampleHttp(query.def);
  await query.fetch({ view: 'overview', ...sampleConfig(query), http: h2 });
  assert.equal(new URL(h2.calls[0].url).searchParams.get(query.def.auth.query), 'sample-key');

  const login = byAuth((a) => a && typeof a === 'object' && 'login' in a && a.token);
  const h3 = sampleHttp(login.def);
  await login.fetch({ view: 'overview', ...sampleConfig(login), http: h3 });
  await login.fetch({ view: 'overview', ...sampleConfig(login), http: h3 });
  assert.equal(h3.calls.filter((c) => c.url.endsWith(login.def.auth.login)).length, 1, 'signs in once and keeps the session');
});

test('catalog: options become form fields of the right kind', () => {
  const gitlab = getType('gitlab');
  assert.deepEqual(gitlab.fields.map((f) => [f.key, f.type, !!f.required]), [['url', 'url', true], ['key', 'secret', true], ['user', 'text', true]]);
  const metric = getType('prometheus-metric');
  const metrics = metric.fields.find((f) => f.key === 'metrics');
  assert.equal(metrics.type, 'list');
  assert.equal(metrics.itemFields.find((f) => f.key === 'format').type, 'select');
  const cmc = getType('coinmarketcap');
  assert.equal(cmc.fields.find((f) => f.key === 'url').default, 'https://pro-api.coinmarketcap.com');
  assert.equal(cmc.fields.find((f) => f.key === 'symbols').type, 'textarea');
  assert.equal(cmc.interval, 600);
});
