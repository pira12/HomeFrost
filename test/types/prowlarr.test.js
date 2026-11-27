// Prowlarr API v1: https://prowlarr.com/docs/api/ (OpenAPI: https://github.com/Prowlarr/Prowlarr/blob/develop/src/Prowlarr.Api.V1/openapi.json)
// GET /api/v1/indexer, GET /api/v1/indexerstatus (disabledTill marks a failing indexer).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type from '../../lib/widgets/types/prowlarr.js';
import { fx, ctxFor } from './_arr-helpers.js';

const routes = () => ({
  'GET /base/api/v1/indexer': { data: fx('prowlarr', 'indexer') },
  'GET /base/api/v1/indexerstatus': { data: fx('prowlarr', 'indexerstatus') },
});

test('prowlarr: counts enabled and failing, failing first', async () => {
  const { run, http } = ctxFor(type, 'indexers', routes());
  const { data, badge } = await run();
  assert.equal(badge, 1);
  assert.equal(data.total, 4);
  assert.equal(data.enabled, 3);
  assert.equal(data.failing, 1);
  assert.deepEqual(data.items.map((i) => [i.name, i.state]), [['1337x', 'error'], ['NZBgeek', 'ok'], ['YTS', 'ok'], ['EZTV', 'idle']]);
  assert.ok(data.items[0].retryIn > 0);
  assert.deepEqual(http.calls[0].auth, { type: 'header', name: 'X-Api-Key', value: 'KEY123' });
});

test('prowlarr: a disabled indexer with a status entry is idle, not failing; expired disabledTill is healthy', async () => {
  const { data } = await ctxFor(type, 'indexers', routes()).run();
  assert.equal(data.items.find((i) => i.name === 'EZTV').state, 'idle');
  assert.equal(data.items.find((i) => i.name === 'YTS').state, 'ok');
});

test('prowlarr: works without the status endpoint and with no indexers', async () => {
  const r = routes();
  delete r['GET /base/api/v1/indexerstatus'];
  assert.equal((await ctxFor(type, 'indexers', r).run()).data.failing, 0);
  r['GET /base/api/v1/indexer'] = { data: [] };
  assert.deepEqual((await ctxFor(type, 'indexers', r).run()).data, { total: 0, enabled: 0, failing: 0, items: [] });
});

test('prowlarr: unexpected data and 401', async () => {
  await assert.rejects(ctxFor(type, 'indexers', { 'GET /base/api/v1/indexer': { data: {} } }).run(), (e) => e.message === 'Prowlarr returned unexpected data');
  await assert.rejects(ctxFor(type, 'indexers', { 'GET /base/api/v1/indexer': { status: 401 } }).run(), /Access denied/);
});

test('prowlarr: metadata and demo', () => {
  assert.ok(type.fields.find((f) => f.key === 'apiKey' && f.type === 'secret' && /Settings → General/.test(f.help)));
  assert.equal(type.demo('indexers', 'small').failing, 1);
});
