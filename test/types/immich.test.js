// Immich API: https://api.immich.app/ (OpenAPI: https://github.com/immich-app/immich/blob/main/open-api/immich-openapi-specs.json)
// GET /api/server/statistics (x-api-key, needs an admin key with the server.statistics permission), GET /api/server/version.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type from '../../lib/widgets/types/immich.js';
import { fakeHttp } from '../helpers/fake-http.js';

const fx = (n) => JSON.parse(readFileSync(new URL('../fixtures/immich/' + n, import.meta.url), 'utf8'));
const ctx = (http) => ({ view: 'stats', size: 'medium', config: { url: 'http://immich.lan:2283/sub' }, secrets: { apiKey: 'key123' }, options: {}, http, settings: { units: 'metric' } });

test('stats view: totals, users, version, x-api-key header', async () => {
  const http = fakeHttp({ 'GET /sub/api/server/statistics': { data: fx('statistics.json') }, 'GET /sub/api/server/version': { data: fx('version.json') } });
  const { data } = await type.fetch(ctx(http));
  assert.deepEqual(http.calls[0].auth, { type: 'header', name: 'x-api-key', value: 'key123' });
  assert.equal(data.photos, 12450);
  assert.equal(data.videos, 320);
  assert.equal(data.usage, 214748364800);
  assert.equal(data.version, '2.3.1');
  assert.deepEqual(data.users.map((u) => u.name), ['Alice', 'Bob']);
  assert.equal(data.users[1].quota, 107374182400);
});

test('version failing does not fail the widget', async () => {
  const http = fakeHttp({ 'GET /sub/api/server/statistics': { data: fx('statistics.json') } });
  const { data } = await type.fetch(ctx(http));
  assert.equal(data.version, null);
});

test('403 says access denied', async () => {
  const http = fakeHttp({ 'GET /sub/api/server/statistics': { status: 403, data: {} } });
  await assert.rejects(type.fetch(ctx(http)), /Access denied/);
});

test('401 says access denied', async () => {
  const http = fakeHttp({ 'GET /sub/api/server/statistics': { status: 401, data: {} } });
  await assert.rejects(type.fetch(ctx(http)), /Access denied/);
});

test('demo returns data for every view and size', () => {
  for (const v of Object.keys(type.views)) for (const s of type.sizes) assert.ok(type.demo(v, s));
});
