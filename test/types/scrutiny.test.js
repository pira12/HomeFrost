// Scrutiny API: https://github.com/AnalogJ/scrutiny (webapp/backend/pkg/web/handler/get_devices_summary.go, models/device.go)
// GET /api/summary -> { success, data: { summary: { <wwn>: { device, smart } } } }. device_status: 0 passed, bit 1 SMART failed, bit 2 Scrutiny failed. No authentication.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type from '../../lib/widgets/types/scrutiny.js';
import { fakeHttp } from '../helpers/fake-http.js';

const sum = JSON.parse(readFileSync(new URL('../fixtures/scrutiny/summary.json', import.meta.url), 'utf8'));
const ctx = (http) => ({ view: 'disks', size: 'medium', config: { url: 'http://scrutiny.lan:8080/sub' }, secrets: {}, options: {}, http, settings: { units: 'metric' } });

test('disks view: failing first, temperature, hours, badge counts failing', async () => {
  const http = fakeHttp({ 'GET /sub/api/summary': { data: sum } });
  const { data, badge } = await type.fetch(ctx(http));
  assert.deepEqual(data.disks.map((d) => d.name), ['sdb', 'sda', 'nvme0']);
  assert.equal(data.disks[0].state, 'error');
  assert.equal(data.disks[1].state, 'ok');
  assert.equal(data.disks[0].temp, 41);
  assert.equal(data.disks[1].hours, 41000);
  assert.equal(data.disks[0].model, 'ST8000VN004');
  assert.equal(data.failing, 1);
  assert.equal(data.total, 3);
  assert.equal(badge, 1);
});

test('no disks yields an empty list', async () => {
  const http = fakeHttp({ 'GET /sub/api/summary': { data: { success: true, data: { summary: {} } } } });
  const { data } = await type.fetch(ctx(http));
  assert.deepEqual(data.disks, []);
});

test('unexpected data is a friendly error', async () => {
  const http = fakeHttp({ 'GET /sub/api/summary': { data: { nope: 1 } } });
  await assert.rejects(type.fetch(ctx(http)), /unexpected data/);
});

test('401 says access denied', async () => {
  const http = fakeHttp({ 'GET /sub/api/summary': { status: 401, data: {} } });
  await assert.rejects(type.fetch(ctx(http)), /Access denied/);
});

test('demo returns data for every view and size', () => {
  for (const v of Object.keys(type.views)) for (const s of type.sizes) assert.ok(type.demo(v, s));
});
