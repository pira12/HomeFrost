// Open-Meteo forecast API: https://open-meteo.com/en/docs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import weather from '../../lib/widgets/types/weather.js';
import { fakeHttp } from '../helpers/fake-http.js';

const fixture = JSON.parse(fs.readFileSync(new URL('../fixtures/weather/forecast.json', import.meta.url)));
const ctx = (view, units = 'metric', http) => ({
  view, size: 'medium', config: { place: 'Amsterdam', lat: 52.37, lon: 4.9 }, secrets: {}, options: {},
  http: http || fakeHttp({ 'GET /v1/forecast': { data: fixture } }), settings: { units },
});

test('maps fixture to now and forecast', async () => {
  const now = (await weather.fetch(ctx('now'))).data;
  assert.equal(now.place, 'Amsterdam');
  assert.equal(now.temperature, 12);
  assert.equal(now.feelsLike, 9);
  assert.equal(now.wind, 18);
  assert.equal(now.condition, 'Light rain');
  assert.equal(now.icon, 'rain');
  assert.equal(now.day, true);
  assert.equal(now.unit, '°C');
  assert.equal(now.windUnit, 'km/h');
  assert.deepEqual(now.today, { high: 12, low: 8 });
  const fc = (await weather.fetch(ctx('forecast'))).data;
  assert.equal(fc.days.length, 5);
  assert.deepEqual(fc.days[0], { date: '2026-11-27', condition: 'Light rain', icon: 'rain', high: 12, low: 8 });
  assert.equal(fc.days[3].icon, 'snow');
  assert.equal(fc.days[4].icon, 'storm');
  assert.equal(fc.days[3].low, -2);
});

test('uses imperial units in query', async () => {
  const http = fakeHttp({ 'GET /v1/forecast': { data: fixture } });
  const r = await weather.fetch(ctx('now', 'imperial', http));
  const q = http.calls[0].query;
  assert.equal(q.temperature_unit, 'fahrenheit');
  assert.equal(q.wind_speed_unit, 'mph');
  assert.equal(q.latitude, '52.37');
  assert.equal(q.longitude, '4.9');
  assert.equal(q.timezone, 'auto');
  assert.ok(http.calls[0].url.startsWith('https://api.open-meteo.com/v1/forecast?'));
  assert.equal(r.data.unit, '°F');
  assert.equal(r.data.windUnit, 'mph');
  const m = fakeHttp({ 'GET /v1/forecast': { data: fixture } });
  await weather.fetch(ctx('now', 'metric', m));
  assert.equal(m.calls[0].query.temperature_unit, 'celsius');
});

test('unknown codes, night and bad payloads', async () => {
  const odd = structuredClone(fixture);
  odd.current.weather_code = 1234; odd.current.is_day = 0;
  const d = (await weather.fetch(ctx('now', 'metric', fakeHttp({ 'GET /v1/forecast': { data: odd } })))).data;
  assert.equal(d.day, false);
  assert.equal(d.icon, 'cloudy');
  await assert.rejects(() => weather.fetch(ctx('now', 'metric', fakeHttp({ 'GET /v1/forecast': { data: { nope: 1 } } }))), /unexpected data/);
  assert.deepEqual(Object.keys(weather.demo('now', 'medium')).includes('icon'), true);
  assert.equal(weather.demo('forecast', 'large').days.length, 5);
});
