// Searching inside services (the command palette): what each service is asked, what comes back, and how the engine
// combines them. Endpoints follow each service's API docs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeHttp } from '../helpers/fake-http.js';
import { cleanResults, cleanTerm, filterLibrary, checkSearch, PER_SERVICE } from '../../lib/widgets/search.js';
import { WidgetEngine } from '../../lib/widgets/engine.js';
import { WidgetError } from '../../lib/widgets/http.js';
import jellyfin from '../../lib/widgets/types/jellyfin.js';
import emby from '../../lib/widgets/types/emby.js';
import plex from '../../lib/widgets/types/plex.js';
import sonarr from '../../lib/widgets/types/sonarr.js';
import radarr from '../../lib/widgets/types/radarr.js';
import lidarr from '../../lib/widgets/types/lidarr.js';
import paperless from '../../lib/widgets/types/paperless.js';
import audiobookshelf from '../../lib/widgets/types/audiobookshelf.js';

// ctx.image records what would be fetched (url and headers) and hands back a token, as the engine's does
const images = [];
const ctx = (http, config, secrets = {}) => ({ view: 'x', size: 'small', config, secrets, options: {}, http, image: (url, opts = {}) => { images.push({ url, headers: opts.headers }); return `token-${images.length}-xxxxxx`; } });
const lastImage = () => images.at(-1);

test('terms: trimmed, at least two characters, at most 100', () => {
  assert.equal(cleanTerm('  du  '), 'du');
  assert.equal(cleanTerm('d'), '');
  assert.equal(cleanTerm(null), '');
  assert.equal(cleanTerm('x'.repeat(300)).length, 100);
});

test('results: plain short strings, http(s) links only, a few per service', () => {
  const out = cleanResults([
    { title: '  Dune \n Part Two ', subtitle: 2024, url: 'http://jf.lan/web/#/details?id=1', image: 'token-abcdef-123' },
    { title: 'Bad image', image: '../../etc' },
    { title: 'Bad link', url: 'javascript:alert(1)' },
    { title: '' }, null, { title: { html: '<b>' } },
    ...Array.from({ length: 10 }, (_, i) => ({ title: `More ${i}` })),
  ]);
  assert.deepEqual(out[0], { title: 'Dune Part Two', subtitle: '2024', url: 'http://jf.lan/web/#/details?id=1', image: 'token-abcdef-123' });
  assert.equal(out[1].image, undefined);
  assert.equal(out[2].url, '');
  assert.equal(out.length, PER_SERVICE);
  assert.deepEqual(cleanResults('nope'), []);
});

test('library matching puts titles that start with the term first', () => {
  const list = ['The Dune Saga', 'Dunkirk', 'Dune', 'Arrival', 'Paradune'].map((title) => ({ title }));
  assert.deepEqual(filterLibrary(list, 'dun', (r) => r.title).map((r) => r.title), ['Dunkirk', 'Dune', 'The Dune Saga', 'Paradune']);
  assert.throws(() => checkSearch({ run: 1 }), /needs run/);
});

test('jellyfin: /Items?searchTerm, links to the item in Jellyfin Web', async () => {
  const http = fakeHttp({ 'GET /Items': { data: { Items: [{ Id: 'abc123', ServerId: 'srv1', Name: 'Dune', Type: 'Movie', ProductionYear: 2021 }] } } });
  const out = await jellyfin.search.run(ctx(http, { url: 'http://jf.lan:8096' }, { apiKey: 'k' }), 'dune');
  assert.equal(http.calls[0].query.searchTerm, 'dune');
  assert.equal(http.calls[0].headers.Authorization, 'MediaBrowser Token="k"');
  assert.deepEqual(out, [{ title: 'Dune', subtitle: 'Movie · 2021', url: 'http://jf.lan:8096/web/#/details?id=abc123&serverId=srv1', image: `token-${images.length}-xxxxxx` }]);
  assert.match(lastImage().url, /^http:\/\/jf\.lan:8096\/Items\/abc123\/Images\/Primary\?/);
  assert.equal(lastImage().headers.Authorization, 'MediaBrowser Token="k"');
});

test('emby: the same API under /emby, linking to Emby Web', async () => {
  const http = fakeHttp({ 'GET /emby/Items': { data: { Items: [{ Id: 'x1', Name: 'Severance', Type: 'Series' }] } } });
  const [r] = await emby.search.run(ctx(http, { url: 'http://emby.lan:8096' }, { apiKey: 'k' }), 'sev');
  assert.equal(r.url, 'http://emby.lan:8096/web/index.html#!/item?id=x1');
});

test('plex: /hubs/search, links through the server id', async () => {
  const http = fakeHttp({
    'GET /hubs/search': { data: { MediaContainer: { Hub: [
      { type: 'movie', Metadata: [{ title: 'Dune', type: 'movie', year: 2021, key: '/library/metadata/42' }, { title: 'Dune: Part Two', type: 'movie', key: '/library/metadata/43', thumb: '/library/metadata/43/thumb/1' }] },
      { type: 'actor', Metadata: [{ title: 'Zendaya', type: 'actor' }] },
    ] } } },
    'GET /identity': { data: { MediaContainer: { machineIdentifier: 'abcdef0123456789' } } },
  });
  const out = await plex.search.run(ctx(http, { url: 'http://plex.lan:32400' }, { token: 't' }), 'dune');
  assert.equal(http.calls[0].query.query, 'dune');
  assert.equal(out[0].url, 'http://plex.lan:32400/web/index.html#!/server/abcdef0123456789/details?key=%2Flibrary%2Fmetadata%2F42');
  assert.equal(out[0].image, null, 'no thumb, no poster');
  assert.ok(out[1].image);
  assert.equal(new URL(lastImage().url).searchParams.get('url'), '/library/metadata/43/thumb/1');
  assert.equal(lastImage().headers['X-Plex-Token'], 't');
});

test('sonarr, radarr, lidarr: the library is loaded once and matched here', async () => {
  const http = fakeHttp({ 'GET /api/v3/series': { data: [{ id: 3, title: 'Severance', titleSlug: 'severance', year: 2022, statistics: { episodeFileCount: 19, episodeCount: 19 } }, { title: 'Andor', titleSlug: 'andor' }] } });
  const c = ctx(http, { url: 'http://sonarr.lan:8989' }, { apiKey: 'k1' });
  const [sev] = await sonarr.search.run(c, 'sever');
  assert.deepEqual({ ...sev, image: undefined }, { title: 'Severance', subtitle: '2022 · 19/19 episodes', url: 'http://sonarr.lan:8989/series/severance', image: undefined });
  assert.deepEqual(lastImage(), { url: 'http://sonarr.lan:8989/api/v3/mediacover/3/poster-250.jpg', headers: { 'X-Api-Key': 'k1' } });
  assert.equal((await sonarr.search.run(c, 'and'))[0].image, null, 'no id, no poster');
  assert.equal(http.calls.length, 1, 'the library list is kept for a few minutes');

  const rh = fakeHttp({ 'GET /api/v3/movie': { data: [{ title: 'Dune', titleSlug: 'dune-438631', year: 2021, hasFile: true }] } });
  assert.deepEqual(await radarr.search.run(ctx(rh, { url: 'http://radarr.lan' }, { apiKey: 'k2' }), 'dune'), [{ title: 'Dune', subtitle: '2021 · Downloaded', url: 'http://radarr.lan/movie/dune-438631', image: null }]);
  const lh = fakeHttp({ 'GET /api/v1/artist': { data: [{ artistName: 'Radiohead', foreignArtistId: 'a74b1b7f', statistics: { albumCount: 9 } }] } });
  assert.equal((await lidarr.search.run(ctx(lh, { url: 'http://lidarr.lan' }, { apiKey: 'k3' }), 'radio'))[0].url, 'http://lidarr.lan/artist/a74b1b7f');
});

test('paperless: full-text query, linking to the document', async () => {
  const http = fakeHttp({ 'GET /api/documents/': { data: { results: [{ id: 7, title: 'Energy bill', created: '2026-11-28T00:00:00Z' }] } } });
  const out = await paperless.search.run(ctx(http, { url: 'http://paper.lan:8000' }, { token: 't' }), 'energy');
  assert.equal(http.calls[0].query.query, 'energy');
  assert.equal(http.calls[0].headers.authorization, 'Token t');
  assert.deepEqual({ ...out[0], image: 1 }, { title: 'Energy bill', subtitle: '2026-11-28', url: 'http://paper.lan:8000/documents/7/details', image: 1 });
  assert.deepEqual(lastImage(), { url: 'http://paper.lan:8000/api/documents/7/thumb/', headers: { authorization: 'Token t' } });
});

test('audiobookshelf: each library searched, books by title and author', async () => {
  const http = fakeHttp({
    'GET /api/libraries': { data: { libraries: [{ id: 'lib1' }] } },
    'GET /api/libraries/lib1/search': { data: { book: [{ libraryItem: { id: 'li_1', media: { metadata: { title: 'Dune', authorName: 'Frank Herbert' } } } }], podcast: [] } },
  });
  const out = await audiobookshelf.search.run(ctx(http, { url: 'http://abs.lan' }, { token: 't' }), 'dune');
  assert.deepEqual({ ...out[0], image: 1 }, { title: 'Dune', subtitle: 'Frank Herbert', url: 'http://abs.lan/item/li_1', image: 1 });
  assert.deepEqual(lastImage(), { url: 'http://abs.lan/api/items/li_1/cover?width=120', headers: { authorization: 'Bearer t' } });
});

test('engine.search asks each service once, at the same time; errors are short and hide secrets', async () => {
  const asked = [];
  const mk = (id, run) => ({ id, name: id, views: { a: 'A' }, sizes: ['small'], fetch: async () => ({ data: 1 }), search: { run, demo: [{ title: 'Demo hit' }] } });
  const registry = new Map([
    ['good', mk('good', async (c, term) => { asked.push(c.config.url); return [{ title: `Found ${term}`, url: 'http://good.lan/x' }]; })],
    ['bad', mk('bad', async (c) => { throw new WidgetError(`Access denied for ${c.secrets.key}`); })],
    ['slow', mk('slow', () => new Promise((r) => setTimeout(() => r([{ title: 'Too late' }]), 300)))],
    ['empty', mk('empty', async () => [])],
    ['plain', { id: 'plain', name: 'plain', views: { a: 'A' }, sizes: ['small'], fetch: async () => ({ data: 1 }) }],
  ]);
  const widgets = [
    { id: 'g1', type: 'good', title: 'Good one', config: { url: 'http://good.lan' }, secrets: {} },
    { id: 'g2', type: 'good', config: { url: 'http://good.lan' }, secrets: {} },
    { id: 'b1', type: 'bad', config: { url: 'http://bad.lan' }, secrets: { key: 'sekrit-key-1' } },
    { id: 's1', type: 'slow', config: {}, secrets: {} },
    { id: 'e1', type: 'empty', config: {}, secrets: {} },
    { id: 'p1', type: 'plain', config: {}, secrets: {} },
  ];
  const engine = new WidgetEngine({ registry, getWidgets: () => widgets, getSettings: () => ({}), searchTimeout: 50, log: () => {} });
  const out = await engine.search('dune');
  assert.deepEqual(asked, ['http://good.lan']);
  assert.deepEqual(out.map((r) => r.widgetId), ['g1', 'b1', 's1']);
  assert.deepEqual(out[0], { widgetId: 'g1', type: 'good', title: 'Good one', results: [{ title: 'Found dune', subtitle: '', url: 'http://good.lan/x' }] });
  assert.ok(!out[1].error.includes('sekrit-key-1'));
  assert.match(out[2].error, /too long/);

  const demo = new WidgetEngine({ registry, getWidgets: () => [widgets[0]], getSettings: () => ({}), demo: true, log: () => {} });
  assert.deepEqual((await demo.search('demo'))[0].results, [{ title: 'Demo hit', subtitle: '', url: '' }]);
  assert.deepEqual(await demo.search('zzz'), []);
  assert.deepEqual(asked, ['http://good.lan'], 'demo mode asks no service');
});
