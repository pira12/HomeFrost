// Fixtures follow the qBittorrent WebUI API (v4.1+ / v5.x):
// https://github.com/qbittorrent/qBittorrent/wiki/WebUI-API-(qBittorrent-5.0)
//   POST /api/v2/auth/login (username, password; Referer/Origin must match the host; up to 5.1: 200 "Ok." or "Fails."; 5.2+: 204 with no body)
//   GET  /api/v2/torrents/info?filter=downloading|seeding   GET /api/v2/transfer/info
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fakeHttp } from '../helpers/fake-http.js';
import type from '../../lib/widgets/types/qbittorrent.js';

const fx = (n) => JSON.parse(readFileSync(new URL(`../fixtures/qbittorrent/${n}.json`, import.meta.url), 'utf8'));
const ctxFor = (http, view = 'active', extra = {}) => ({
  view, size: 'medium', config: { url: 'http://qb.lan:8080/sub', username: 'admin', ...extra }, secrets: { password: 'secretpw' },
  options: {}, http, image: () => null, settings: { units: 'metric' },
});
const routes = (state = {}) => ({
  'POST /sub/api/v2/auth/login': ({ body }) => { state.logins = (state.logins || 0) + 1; return { data: body.get('password') === 'secretpw' ? 'Ok.' : 'Fails.' }; },
  'GET /sub/api/v2/transfer/info': { data: fx('transfer-info') },
  'GET /sub/api/v2/torrents/info': ({ url }) => ({ data: new URL(url).searchParams.get('filter') === 'seeding' ? fx('torrents-seeding') : fx('torrents-downloading') }),
});

test('qbittorrent: active view maps progress, speed, ETA and states', async () => {
  const http = fakeHttp(routes());
  const r = await type.fetch(ctxFor(http));
  assert.equal(r.badge, 2);
  assert.equal(r.data.down, 10500000);
  assert.equal(r.data.up, 170000);
  assert.equal(r.data.items.length, 5);
  const [a] = r.data.items;
  assert.equal(a.name, 'ubuntu-24.04.2-desktop-amd64.iso');
  assert.equal(a.progress, 0.4213);
  assert.equal(a.down, 8400000);
  assert.equal(a.eta, 420);
  assert.equal(a.state, 'ok');
  const byName = Object.fromEntries(r.data.items.map((i) => [i.name, i]));
  assert.equal(byName['Big.Buck.Bunny.2008.2160p'].eta, null);
  assert.equal(byName['Big.Buck.Bunny.2008.2160p'].state, 'warn');
  assert.equal(byName['broken-torrent'].state, 'error');
  assert.equal(byName['queued-one'].state, 'idle');
});

test('qbittorrent: logs in with Referer, then reuses the session', async () => {
  const st = {};
  const http = fakeHttp(routes(st));
  await type.fetch(ctxFor(http));
  await type.fetch(ctxFor(http));
  assert.equal(st.logins, 1);
  const login = http.calls.find((c) => c.url.endsWith('/auth/login'));
  assert.equal(login.headers.referer, 'http://qb.lan:8080');
  assert.equal(login.body.get('username'), 'admin');
});

test('qbittorrent: expired session logs in again once and retries', async () => {
  const st = {};
  let expire = false;
  const base = routes(st);
  const http = fakeHttp({ ...base, 'GET /sub/api/v2/torrents/info': () => { if (expire) { expire = false; return { status: 403 }; } return { data: fx('torrents-downloading') }; } });
  await type.fetch(ctxFor(http));
  expire = true;
  const r = await type.fetch(ctxFor(http));
  assert.equal(st.logins, 2);
  assert.equal(r.data.items.length, 5);
});

test('qbittorrent: overview counts and speeds', async () => {
  const http = fakeHttp(routes());
  const r = await type.fetch(ctxFor(http, 'overview'));
  assert.deepEqual(r.data, { down: 10500000, up: 170000, active: 2, seeding: 2, total: null, free: null });
  assert.equal(r.badge, 2);
  const lists = http.calls.filter((c) => c.url.includes('torrents/info'));
  assert.equal(lists.length, 2);
  for (const c of lists) assert.equal(c.maxBytes, 8 * 1024 * 1024);
});

test('qbittorrent: wrong password and 401 give Access denied', async () => {
  const bad = fakeHttp(routes());
  await assert.rejects(type.fetch({ ...ctxFor(bad), secrets: { password: 'nope' } }), /Access denied/);
  const denied = fakeHttp({ ...routes(), 'POST /sub/api/v2/auth/login': { status: 401 } });
  await assert.rejects(type.fetch(ctxFor(denied)), /Access denied/);
});

test('qbittorrent: 5.2+ answers a good login with 204 and no body', async () => {
  const st = {};
  const http = fakeHttp({ ...routes(st), 'POST /sub/api/v2/auth/login': () => { st.logins = (st.logins || 0) + 1; return { status: 204, data: '' }; } });
  const r = await type.fetch(ctxFor(http));
  assert.equal(r.badge, 2);
  assert.equal(st.logins, 1);
});

test('qbittorrent: demo data for both views', () => {
  assert.ok(type.demo('active', 'large').items.length > 0);
  assert.equal(typeof type.demo('overview', 'small').down, 'number');
});
