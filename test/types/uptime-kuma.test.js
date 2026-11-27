// Uptime Kuma public status page API (source): https://github.com/louislam/uptime-kuma/blob/master/server/routers/status-page-router.js
// GET /api/status-page/<slug> and GET /api/status-page/heartbeat/<slug>. No authentication (public status page).
// Heartbeat status codes: 0 down, 1 up, 2 pending, 3 maintenance.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type from '../../lib/widgets/types/uptime-kuma.js';
import { fakeHttp } from '../helpers/fake-http.js';

const fx = (n) => JSON.parse(readFileSync(new URL('../fixtures/uptime-kuma/' + n, import.meta.url), 'utf8'));
const routes = () => ({ 'GET /sub/api/status-page/main': { data: fx('status-page.json') }, 'GET /sub/api/status-page/heartbeat/main': { data: fx('heartbeat.json') } });
const ctx = (http, view) => ({ view, size: 'medium', config: { url: 'http://kuma.lan:3001/sub', slug: 'main' }, secrets: {}, options: {}, http, settings: { units: 'metric' } });

test('monitors view: status from the last heartbeat, 24h uptime, groups flattened', async () => {
  const http = fakeHttp(routes());
  const { data, badge } = await type.fetch(ctx(http, 'monitors'));
  assert.equal(data.title, 'Homelab');
  assert.deepEqual(data.monitors.map((m) => [m.name, m.state]), [['Jellyfin', 'error'], ['Backup', 'warn'], ['Nextcloud', 'ok'], ['Router', 'ok']]);
  const nc = data.monitors.find((m) => m.name === 'Nextcloud');
  assert.equal(nc.ping, 38);
  assert.equal(nc.uptime, 0.9998);
  assert.equal(badge, 1);
});

test('summary view: counts and overall state', async () => {
  const { data, badge } = await type.fetch(ctx(fakeHttp(routes()), 'summary'));
  assert.equal(data.up, 2);
  assert.equal(data.down, 1);
  assert.equal(data.pending, 1);
  assert.equal(data.total, 4);
  assert.equal(data.state, 'error');
  assert.equal(badge, 1);
});

test('unknown slug is a friendly error', async () => {
  await assert.rejects(type.fetch(ctx(fakeHttp({}), 'summary')), /not found|slug/i);
});

test('401 says access denied', async () => {
  const http = fakeHttp({ 'GET /sub/api/status-page/main': { status: 401, data: {} } });
  await assert.rejects(type.fetch(ctx(http, 'summary')), /Access denied/);
});

test('demo returns data for every view and size', () => {
  for (const v of Object.keys(type.views)) for (const s of type.sizes) assert.ok(type.demo(v, s));
});
