// Home Assistant REST API: https://developers.home-assistant.io/docs/api/rest/ (also https://contributors.home-assistant.io/core/internals/rest-api/)
// Auth: Authorization: Bearer <long-lived access token>. GET /api/config, GET /api/states, GET /api/states/<entity_id>.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type from '../../lib/widgets/types/home-assistant.js';
import { fakeHttp } from '../helpers/fake-http.js';

const fx = (n) => JSON.parse(readFileSync(new URL('../fixtures/home-assistant/' + n, import.meta.url), 'utf8'));
const states = fx('states.json');
const one = (id) => ({ data: states.find((s) => s.entity_id === id) });
const ctx = (http, view, config = {}) => ({ view, size: 'medium', config: { url: 'http://ha.lan:8123/sub', entities: [], ...config }, secrets: { token: 'tok' }, options: {}, http, settings: { units: 'metric' } });

test('entities view: state, unit and kind per entity, bearer token, subpath kept', async () => {
  const http = fakeHttp({
    'GET /sub/api/states/light.living_room': one('light.living_room'),
    'GET /sub/api/states/sensor.outdoor_temp': one('sensor.outdoor_temp'),
    'GET /sub/api/states/sensor.power': one('sensor.power'),
    'GET /sub/api/states/switch.gone': { status: 404, data: { message: 'Entity not found.' } },
  });
  const { data } = await type.fetch(ctx(http, 'entities', { entities: [
    { entityId: 'light.living_room', label: 'Lamp' }, { entityId: 'sensor.outdoor_temp' }, { entityId: 'sensor.power' }, { entityId: 'switch.gone' }] }));
  assert.equal(http.calls[0].auth.type, 'bearer');
  assert.equal(http.calls[0].auth.token, 'tok');
  assert.deepEqual(data.entities.map((e) => e.name), ['Lamp', 'Outdoor Temperature', 'sensor.power', 'switch.gone']);
  assert.equal(data.entities[0].kind, 'toggle');
  assert.equal(data.entities[0].state, 'on');
  assert.equal(data.entities[1].state, '7.4');
  assert.equal(data.entities[1].unit, '°C');
  assert.equal(data.entities[2].state, 'unavailable');
  assert.equal(data.entities[3].state, 'not found');
});

test('entities view with nothing configured makes no requests', async () => {
  const http = fakeHttp({});
  const { data } = await type.fetch(ctx(http, 'entities'));
  assert.deepEqual(data.entities, []);
  assert.equal(http.calls.length, 0);
});

test('invalid entity ids make no request and show as not found', async () => {
  const http = fakeHttp({});
  const { data } = await type.fetch(ctx(http, 'entities', { entities: [{ entityId: '../config' }, { entityId: 'light' }, { entityId: 'a.b/c?x=1' }] }));
  assert.equal(http.calls.length, 0);
  assert.deepEqual(data.entities.map((e) => e.state), ['not found', 'not found', 'not found']);
});

test('overview view: version and counts per domain', async () => {
  const http = fakeHttp({ 'GET /sub/api/config': { data: fx('config.json') }, 'GET /sub/api/states': { data: states } });
  const { data } = await type.fetch(ctx(http, 'overview'));
  assert.equal(data.version, '2025.11.2');
  assert.equal(data.name, 'Home');
  assert.equal(data.total, 5);
  assert.equal(data.unavailable, 1);
  assert.deepEqual(data.domains[0], { domain: 'light', count: 2 });
  assert.equal(http.calls.find((c) => c.url.endsWith('/api/states')).maxBytes, 8 * 1024 * 1024);
});

test('401 says access denied', async () => {
  const http = fakeHttp({ 'GET /sub/api/config': { status: 401, data: {} }, 'GET /sub/api/states': { status: 401, data: {} }, 'GET /sub/api/states/light.x': { status: 401, data: {} } });
  await assert.rejects(type.fetch(ctx(http, 'overview')), /Access denied/);
  await assert.rejects(type.fetch(ctx(http, 'entities', { entities: [{ entityId: 'light.x' }] })), /Access denied/);
});

test('demo returns data for every view and size', () => {
  for (const v of Object.keys(type.views)) for (const s of type.sizes) assert.ok(type.demo(v, s));
});
