// Fixtures follow the NZBGet JSON-RPC API (POST /jsonrpc, HTTP basic auth, positional params):
// https://nzbget.com/documentation/api/  (methods status, listgroups)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fakeHttp } from '../helpers/fake-http.js';
import type from '../../lib/widgets/types/nzbget.js';

const fx = (n) => JSON.parse(readFileSync(new URL(`../fixtures/nzbget/${n}.json`, import.meta.url), 'utf8'));
const ctxFor = (http, view = 'active') => ({
  view, size: 'medium', config: { url: 'http://nzb.lan:6789', username: 'nzbget' }, secrets: { password: 'tegbzn6789' },
  options: {}, http, image: () => null, settings: { units: 'metric' },
});
const routes = () => ({
  'POST /jsonrpc': ({ body }) => ({ data: body.method === 'status' ? fx('status') : body.method === 'listgroups' ? fx('listgroups') : { error: { name: 'x' } } }),
});

test('nzbget: active view', async () => {
  const http = fakeHttp(routes());
  const r = await type.fetch(ctxFor(http));
  assert.deepEqual(http.calls[0].auth, { type: 'basic', user: 'nzbget', pass: 'tegbzn6789' });
  const lg = http.calls.find((c) => c.body.method === 'listgroups');
  assert.deepEqual(lg.body.params, [0]);
  assert.equal(r.badge, 1);
  assert.equal(r.data.down, 5242880);
  assert.equal(r.data.up, null);
  const [a, b, c] = r.data.items;
  assert.equal(a.name, 'Some.Show.S02E03.1080p');
  assert.equal(a.progress, 0.75);
  assert.equal(a.down, 5242880);
  assert.equal(a.eta, 100); // 500 MB / 5 MB/s
  assert.equal(a.state, 'ok');
  assert.equal(b.state, 'idle');
  assert.equal(b.eta, null);
  assert.equal(c.state, 'idle');
});

test('nzbget: overview', async () => {
  const r = await type.fetch(ctxFor(fakeHttp(routes()), 'overview'));
  assert.deepEqual(r.data, { down: 5242880, up: null, active: 1, total: 3, free: 102400 * 1048576 });
  assert.equal(r.badge, 1);
});

test('nzbget: 401 and RPC errors', async () => {
  await assert.rejects(type.fetch(ctxFor(fakeHttp({ 'POST /jsonrpc': { status: 401 } }))), /Access denied/);
  await assert.rejects(type.fetch(ctxFor(fakeHttp({ 'POST /jsonrpc': { data: { error: { name: 'JSONRPCError' } } } }))), /NZBGet returned unexpected data/);
});

test('nzbget: empty username with a password defaults to nzbget; neither sends no auth', async () => {
  const http = fakeHttp(routes());
  await type.fetch({ ...ctxFor(http), config: { url: 'http://nzb.lan:6789', username: '' } });
  assert.deepEqual(http.calls[0].auth, { type: 'basic', user: 'nzbget', pass: 'tegbzn6789' });
  const anon = fakeHttp(routes());
  await type.fetch({ ...ctxFor(anon), config: { url: 'http://nzb.lan:6789' }, secrets: {} });
  assert.equal(anon.calls[0].auth, undefined);
});

test('nzbget: demo data', () => {
  assert.ok(type.demo('active', 'large').items.length > 0);
  assert.equal(typeof type.demo('overview', 'small').down, 'number');
});
