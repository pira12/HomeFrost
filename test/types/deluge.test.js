// Fixtures follow the Deluge WebUI JSON-RPC (POST /json; auth.login sets the _session_id cookie):
// https://deluge.readthedocs.io/en/latest/reference/web.json.html
// https://github.com/deluge-torrent/deluge/blob/develop/deluge/ui/web/json_api.py  (web.update_ui, web.connected, web.get_hosts, web.connect)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fakeHttp } from '../helpers/fake-http.js';
import type from '../../lib/widgets/types/deluge.js';

const fx = (n) => JSON.parse(readFileSync(new URL(`../fixtures/deluge/${n}.json`, import.meta.url), 'utf8'));
const ctxFor = (http, view = 'active') => ({
  view, size: 'medium', config: { url: 'http://dl.lan:8112' }, secrets: { password: 'deluge' },
  options: {}, http, image: () => null, settings: { units: 'metric' },
});
function server(st = {}) {
  st.logins = 0; st.connected = true; st.expired = false;
  return {
    'POST /json': ({ body }) => {
      const ok = (result) => ({ data: { id: body.id, error: null, result } });
      if (body.method === 'auth.login') { st.logins++; return ok(body.params[0] === 'deluge'); }
      if (st.expired) { st.expired = false; return { data: { id: body.id, result: null, error: { message: 'Not authenticated', code: 1 } } }; }
      if (body.method === 'web.connected') return ok(st.connected);
      if (body.method === 'web.get_hosts') return ok([['host1', '127.0.0.1', 58846, 'Online']]);
      if (body.method === 'web.connect') { st.connected = true; st.connectedTo = body.params[0]; return ok(null); }
      if (body.method === 'web.update_ui') return { data: fx('update-ui') };
      return ok(null);
    },
  };
}

test('deluge: active view logs in once and maps torrents', async () => {
  const st = {};
  const http = fakeHttp(server(st));
  const r = await type.fetch(ctxFor(http));
  await type.fetch(ctxFor(http));
  assert.equal(st.logins, 1);
  assert.equal(r.badge, 2);
  assert.equal(r.data.down, 6000000);
  assert.equal(r.data.up, 15000);
  const names = r.data.items.map((i) => i.name);
  assert.deepEqual(names, ['opensuse-tumbleweed.iso', 'stuck-iso', 'bad-iso']);
  const [a, b, c] = r.data.items;
  assert.equal(a.progress, 0.425);
  assert.equal(a.eta, 600);
  assert.equal(a.state, 'ok');
  assert.equal(b.state, 'warn');
  assert.equal(b.eta, null);
  assert.equal(c.state, 'error');
});

test('deluge: expired session logs in again once and retries', async () => {
  const st = {};
  const http = fakeHttp(server(st));
  await type.fetch(ctxFor(http));
  st.expired = true;
  const r = await type.fetch(ctxFor(http));
  assert.equal(st.logins, 2);
  assert.equal(r.data.items.length, 3);
});

test('deluge: connects to the first daemon host when disconnected', async () => {
  const st = {};
  const http = fakeHttp(server(st));
  st.connected = false;
  const r = await type.fetch(ctxFor(http));
  assert.equal(st.connectedTo, 'host1');
  assert.equal(r.data.items.length, 3);
});

test('deluge: overview', async () => {
  const http = fakeHttp(server());
  const r = await type.fetch(ctxFor(http, 'overview'));
  assert.deepEqual(r.data, { down: 6000000, up: 15000, active: 2, seeding: 1, total: 5, free: 107374182400 });
  assert.equal(r.badge, 2);
});

test('deluge: wrong password and 401 give Access denied', async () => {
  const http = fakeHttp(server());
  await assert.rejects(type.fetch({ ...ctxFor(http), secrets: { password: 'bad' } }), /Access denied/);
  const denied = fakeHttp({ 'POST /json': { status: 401 } });
  await assert.rejects(type.fetch(ctxFor(denied)), /Access denied/);
});

test('deluge: demo data', () => {
  assert.ok(type.demo('active', 'large').items.length > 0);
  assert.equal(typeof type.demo('overview', 'small').down, 'number');
});
