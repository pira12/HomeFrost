// Fixtures follow the Transmission RPC spec (legacy kebab/camelCase protocol, still supported in 4.x):
// https://github.com/transmission/transmission/blob/main/docs/rpc-spec.md
//   POST /transmission/rpc; a 409 with X-Transmission-Session-Id must be retried with that header.
//   methods: torrent-get, session-stats, session-get, free-space
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fakeHttp } from '../helpers/fake-http.js';
import type from '../../lib/widgets/types/transmission.js';

const fx = (n) => JSON.parse(readFileSync(new URL(`../fixtures/transmission/${n}.json`, import.meta.url), 'utf8'));
const ctxFor = (http, view = 'active', config = {}) => ({
  view, size: 'medium', config: { url: 'http://tr.lan:9091', ...config }, secrets: { password: 'pw' },
  options: {}, http, image: () => null, settings: { units: 'metric' },
});
const rpc = (extra = {}) => ({
  'POST /transmission/rpc': ({ headers, body }) => {
    if (headers['x-transmission-session-id'] !== 'sess-1') return { status: 409, headers: { 'x-transmission-session-id': 'sess-1' }, data: '<h1>409: Conflict</h1><p>Your request had an invalid session-id header.</p><code>X-Transmission-Session-Id: sess-1</code>' };
    const m = body.method;
    if (extra[m]) return { data: JSON.stringify(extra[m](body).data) };
    const data = { 'torrent-get': () => fx('torrent-get'), 'session-stats': () => fx('session-stats'), 'session-get': () => fx('session-get'), 'free-space': () => fx('free-space') }[m];
    return { data: JSON.stringify(data ? data() : { result: 'method not recognized', arguments: {} }) };
  },
});

test('transmission: active view does the 409 handshake and maps torrents', async () => {
  const http = fakeHttp(rpc());
  const r = await type.fetch(ctxFor(http));
  assert.equal(http.calls.length, 3); // 409, retry torrent-get, session-stats
  assert.equal(http.calls[1].headers['x-transmission-session-id'], 'sess-1');
  assert.equal(r.badge, 2);
  assert.equal(r.data.down, 5000000);
  assert.equal(r.data.up, 14000);
  const names = r.data.items.map((i) => i.name);
  assert.deepEqual(names, ['ubuntu-24.04.2-live-server-amd64.iso', 'slow-linux-iso', 'queued-iso']);
  const [a, b, c] = r.data.items;
  assert.equal(a.progress, 0.5);
  assert.equal(a.eta, 300);
  assert.equal(a.down, 5000000);
  assert.equal(a.state, 'ok');
  assert.equal(b.eta, null);
  assert.equal(b.state, 'warn');
  assert.equal(c.state, 'idle');
});

test('transmission: remembers the session id between polls', async () => {
  const http = fakeHttp(rpc());
  await type.fetch(ctxFor(http));
  const n = http.calls.length;
  await type.fetch(ctxFor(http));
  assert.equal(http.calls.slice(n).every((c) => c.headers['x-transmission-session-id'] === 'sess-1'), true);
  assert.equal(http.calls.length - n, 2);
});

test('transmission: optional basic auth', async () => {
  const http = fakeHttp(rpc());
  await type.fetch(ctxFor(http, 'active', { username: 'me' }));
  assert.deepEqual(http.calls[0].auth, { type: 'basic', user: 'me', pass: 'pw' });
  const anon = fakeHttp(rpc());
  await type.fetch({ ...ctxFor(anon), secrets: {} });
  assert.equal(anon.calls[0].auth, undefined);
});

test('transmission: overview', async () => {
  const http = fakeHttp(rpc());
  const r = await type.fetch(ctxFor(http, 'overview'));
  assert.deepEqual(r.data, { down: 5000000, up: 14000, active: 2, seeding: 1, total: 5, free: 214748364800 });
  assert.equal(r.badge, 2);
  const fs = http.calls.find((c) => c.body && c.body.method === 'free-space');
  assert.equal(fs.body.arguments.path, '/downloads');
});

test('transmission: 401 and bad rpc result', async () => {
  const denied = fakeHttp({ 'POST /transmission/rpc': { status: 401 } });
  await assert.rejects(type.fetch(ctxFor(denied)), /Access denied/);
  const bad = fakeHttp(rpc({ 'session-stats': () => ({ data: { result: 'error' } }) }));
  await assert.rejects(type.fetch(ctxFor(bad)), /Transmission returned unexpected data/);
});

test('transmission: non-JSON 200 body gives unexpected data', async () => {
  const http = fakeHttp({ 'POST /transmission/rpc': { data: '<html>nope</html>' } });
  await assert.rejects(type.fetch(ctxFor(http)), /Transmission returned unexpected data/);
});

test('transmission: demo data', () => {
  assert.ok(type.demo('active', 'large').items.length > 0);
  assert.equal(typeof type.demo('overview', 'small').down, 'number');
});
