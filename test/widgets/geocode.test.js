// Open-Meteo geocoding: https://open-meteo.com/en/docs/geocoding-api
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { geocode, cleanQuery } from '../../lib/widgets/geocode.js';
import { fakeHttp } from '../helpers/fake-http.js';

test('geocode shapes and caps results', async () => {
  const results = Array.from({ length: 9 }, (_, i) => ({ id: i, name: `Town${i}`, latitude: 50 + i, longitude: 4, country: 'Belgium', admin1: 'Flanders', elevation: 3, extra: 'x' }));
  results.unshift({ name: '', latitude: 1, longitude: 1 }, { name: 'NoCoords' });
  const http = fakeHttp({ 'GET /v1/search': { data: { results } } });
  const out = await geocode(http, '  Town ');
  assert.equal(http.calls[0].query.name, 'Town');
  assert.equal(http.calls[0].query.count, '5');
  assert.ok(out.length <= 5);
  assert.deepEqual(Object.keys(out[0]).sort(), ['admin1', 'country', 'lat', 'lon', 'name']);
  assert.deepEqual(await geocode(http, 'a'), []);
  assert.deepEqual(await geocode(fakeHttp({ 'GET /v1/search': { data: {} } }), 'Nowhere'), []);
  assert.equal(cleanQuery('x'.repeat(500)).length, 80);
});
