// Fixtures follow the SABnzbd API (GET /api?mode=queue&output=json&apikey=...):
// https://sabnzbd.org/wiki/configuration/5.1/api   (queue: kbpersec, slots[filename, percentage, timeleft, mb, mbleft, status], diskspace1 in GB)
// A wrong key returns HTTP 200 with {"status": false, "error": "API Key Incorrect"} (older versions: plain text).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fakeHttp } from '../helpers/fake-http.js';
import type from '../../lib/widgets/types/sabnzbd.js';

const fx = (n) => JSON.parse(readFileSync(new URL(`../fixtures/sabnzbd/${n}.json`, import.meta.url), 'utf8'));
const ctxFor = (http, view = 'active') => ({
  view, size: 'medium', config: { url: 'http://sab.lan:8080/sab' }, secrets: { apiKey: 'KEY123' },
  options: {}, http, image: () => null, settings: { units: 'metric' },
});

test('sabnzbd: active view', async () => {
  const http = fakeHttp({ 'GET /sab/api': { data: fx('queue') } });
  const r = await type.fetch(ctxFor(http));
  assert.deepEqual(http.calls[0].auth, { type: 'query', name: 'apikey', value: 'KEY123' });
  assert.equal(http.calls[0].query.mode, 'queue');
  assert.equal(http.calls[0].query.output, 'json');
  assert.equal(r.badge, 1);
  assert.equal(r.data.down, 8601.6 * 1024);
  assert.equal(r.data.up, null);
  const [a, b, c] = r.data.items;
  assert.equal(a.name, 'Some.Show.S01E01.1080p');
  assert.equal(a.progress, 0.58);
  assert.equal(a.eta, 205);
  assert.equal(a.down, 8601.6 * 1024);
  assert.equal(a.state, 'ok');
  assert.equal(b.state, 'idle');
  assert.equal(b.eta, null);
  assert.equal(c.state, 'idle');
});

test('sabnzbd: empty queue', async () => {
  const http = fakeHttp({ 'GET /sab/api': { data: fx('queue-empty') } });
  const r = await type.fetch(ctxFor(http));
  assert.deepEqual(r.data, { down: 0, up: null, active: 0, items: [] });
  assert.equal(r.badge, 0);
});

test('sabnzbd: overview', async () => {
  const http = fakeHttp({ 'GET /sab/api': { data: fx('queue') } });
  const r = await type.fetch(ctxFor(http, 'overview'));
  assert.equal(r.data.down, 8601.6 * 1024);
  assert.equal(r.data.up, null);
  assert.equal(r.data.active, 1);
  assert.equal(r.data.total, 3);
  assert.equal(r.data.free, Math.round(512.3 * 1024 ** 3));
  assert.equal(r.badge, 1);
});

test('sabnzbd: wrong key (200 with error, JSON or text) and 401 give Access denied', async () => {
  for (const data of [{ status: false, error: 'API Key Incorrect' }, 'API Key Incorrect', '{"status": false, "error": "API Key Required"}']) {
    await assert.rejects(type.fetch(ctxFor(fakeHttp({ 'GET /sab/api': { data } }))), /Access denied/);
  }
  await assert.rejects(type.fetch(ctxFor(fakeHttp({ 'GET /sab/api': { status: 401 } }))), /Access denied/);
});

test('sabnzbd: unexpected data', async () => {
  await assert.rejects(type.fetch(ctxFor(fakeHttp({ 'GET /sab/api': { data: { nope: 1 } } }))), /SABnzbd returned unexpected data/);
});

test('sabnzbd: demo data', () => {
  assert.ok(type.demo('active', 'large').items.length > 0);
  assert.equal(typeof type.demo('overview', 'small').down, 'number');
});
