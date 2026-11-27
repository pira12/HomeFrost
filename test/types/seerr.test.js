// Seerr / Overseerr / Jellyseerr API (OpenAPI): https://api-docs.overseerr.dev/ and https://github.com/seerr-team/seerr
// GET /api/v1/request/count, GET /api/v1/request?filter=pending|approved&take&skip&sort=added,
// GET /api/v1/movie/{tmdbId}, GET /api/v1/tv/{tmdbId}. Poster proxy: /imageproxy/tmdb/t/p/<size><posterPath>
// (only when "Enable Image Caching" is on; unverified against a live instance).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type from '../../lib/widgets/types/seerr.js';
import { fx, ctxFor } from './_arr-helpers.js';

const routes = () => ({
  'GET /base/api/v1/request/count': { data: fx('seerr', 'count') },
  'GET /base/api/v1/request': ({ url }) => ({ data: fx('seerr', new URL(url).searchParams.get('filter') === 'pending' ? 'requests-pending' : 'requests-approved') }),
  'GET /base/api/v1/movie/693134': { data: fx('seerr', 'movie-693134') },
  'GET /base/api/v1/movie/792307': { data: fx('seerr', 'movie-792307') },
  'GET /base/api/v1/tv/126308': { data: fx('seerr', 'tv-126308') },
});

test('seerr: requests merges pending then approved, dedupes, resolves titles', async () => {
  const { data, badge } = await ctxFor(type, 'requests', routes(), { config: { url: 'http://host:1234/base', posters: false } }).run();
  assert.equal(badge, 4);
  assert.deepEqual(data.counts, { pending: 4, approved: 9, total: 214 });
  assert.deepEqual(data.items.map((i) => [i.title, i.status, i.state]), [
    ['Dune: Part Two', 'pending', 'warn'], ['Shogun', 'pending', 'warn'], ['Poor Things', 'approved', 'ok'],
  ]);
  assert.equal(data.items[0].subtitle, '2024 · Movie · by sam');
  assert.equal(data.items[1].subtitle, '2024 · Series · by alex');
  assert.equal(data.items[0].image, null);
});

test('seerr: posters use the instance image proxy only when enabled', async () => {
  const { run, images } = ctxFor(type, 'requests', routes(), { config: { url: 'http://host:1234/base', posters: true } });
  const { data } = await run();
  assert.equal(data.items[0].image, 'tok1');
  assert.equal(images[0].url, 'http://host:1234/base/imageproxy/tmdb/t/p/w185/6izwz7rsy95ARzTR3poZ8H6c5pp.jpg');
  assert.ok(images.every((i) => i.url.startsWith('http://host:1234/')));
});

test('seerr: a failed title lookup falls back to a placeholder; auth header is sent', async () => {
  const r = routes();
  delete r['GET /base/api/v1/movie/693134'];
  const { run, http } = ctxFor(type, 'requests', r, { config: { url: 'http://other:1234/base', posters: false } });
  const { data } = await run();
  assert.equal(data.items[0].title, 'Movie #693134');
  assert.deepEqual(http.calls[0].auth, { type: 'header', name: 'X-Api-Key', value: 'KEY123' });
});

test('seerr: stats', async () => {
  const { data, badge } = await ctxFor(type, 'stats', routes()).run();
  assert.equal(badge, 4);
  assert.equal(data.total, 214);
  assert.equal(data.available, 188);
  assert.equal(data.movie + data.tv, 214);
});

test('seerr: empty lists', async () => {
  const r = routes();
  r['GET /base/api/v1/request'] = { data: { pageInfo: {}, results: [] } };
  const { data } = await ctxFor(type, 'requests', r).run();
  assert.deepEqual(data.items, []);
});

test('seerr: unexpected data and 401', async () => {
  await assert.rejects(ctxFor(type, 'stats', { 'GET /base/api/v1/request/count': { data: 'nope' } }).run(), (e) => e.message === 'Seerr returned unexpected data');
  await assert.rejects(ctxFor(type, 'requests', { 'GET /base/api/v1/request/count': { status: 401 } }).run(), /Access denied/);
});

test('seerr: metadata and demo', () => {
  assert.deepEqual(Object.keys(type.views), ['requests', 'stats']);
  assert.ok(type.fields.find((f) => f.key === 'apiKey' && f.type === 'secret'));
  assert.equal(type.demo('requests', 'large').items.length, 6);
  assert.equal(type.demo('stats', 'small').pending, 4);
});

test('seerr: never shows requester emails', async () => {
  const pending = fx('seerr', 'requests-pending');
  pending.results[0].requestedBy = { id: 2, email: 'sam@example.com' };
  pending.results[1].requestedBy = { id: 3, displayName: 'alex@example.com', username: '', email: 'alex@example.com' };
  const r = { ...routes(), 'GET /base/api/v1/request': ({ url }) => ({ data: new URL(url).searchParams.get('filter') === 'pending' ? pending : fx('seerr', 'requests-approved') }) };
  const { data } = await ctxFor(type, 'requests', r, { config: { url: 'http://host:1234/base', posters: false } }).run();
  assert.equal(data.items[0].subtitle, '2024 · Movie · by Someone');
  assert.equal(data.items[1].subtitle, '2024 · Series · by Someone');
  assert.doesNotMatch(JSON.stringify(data), /@example\.com/);
});
