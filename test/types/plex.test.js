// Plex Media Server API: https://developer.plex.tv/pms/ (X-Plex-Token header, Accept: application/json,
// X-Plex-Container-Start/Size pagination with MediaContainer.totalSize; /status/sessions, /library/sections,
// /library/sections/{id}/all, /library/recentlyAdded). Fixtures hand-built from the documented Metadata shape.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import plex from '../../lib/widgets/types/plex.js';
import { fakeHttp } from '../helpers/fake-http.js';

const fx = (n) => JSON.parse(readFileSync(new URL(`../fixtures/plex/${n}.json`, import.meta.url)));

function setup(view, extra = {}) {
  const http = fakeHttp({
    'GET /sub/status/sessions': { data: fx('sessions') },
    'GET /sub/library/sections': { data: fx('sections') },
    'GET /sub/library/sections/1/all': { data: { MediaContainer: { size: 0, totalSize: 321 } } },
    'GET /sub/library/sections/2/all': ({ url }) => ({ data: { MediaContainer: { size: 0, totalSize: new URL(url).searchParams.get('type') === '4' ? 4500 : 90 } } }),
    'GET /sub/library/recentlyAdded': { data: fx('recent') },
    ...extra,
  });
  const images = [];
  const ctx = { view, size: 'large', config: { url: 'http://plex:32400/sub' }, secrets: { token: 'TOK999' }, options: {}, http, image: (url, o) => { images.push({ url, o }); return 'img' + images.length; }, settings: {} };
  return { ctx, http, images };
}

test('plex: now-playing', async () => {
  const { ctx, http, images } = setup('now-playing');
  const { data, badge } = await plex.fetch(ctx);
  assert.equal(badge, 2);
  const [a, b] = data.sessions;
  assert.equal(a.user, 'maya');
  assert.equal(a.title, 'Severance');
  assert.equal(a.subtitle, 'S2E3 · Who Is Alive?');
  assert.equal(a.progress, 0.42);
  assert.equal(a.method, 'Direct play');
  assert.equal(b.method, 'Transcode');
  assert.equal(b.state, 'paused');
  assert.equal(http.calls[0].headers['X-Plex-Token'], 'TOK999');
  assert.equal(http.calls[0].headers.Accept, 'application/json');
  // a resized poster from Plex's photo transcoder, not the full-size original
  assert.equal(images[0].url, 'http://plex:32400/sub/photo/:/transcode?width=240&height=360&minSize=1&upscale=1&url=%2Flibrary%2Fmetadata%2F10%2Fthumb%2F2');
  assert.ok(!images[0].url.includes('TOK999'));
  assert.equal(images[0].o.headers['X-Plex-Token'], 'TOK999');
});

test('plex: library sums sections', async () => {
  const { ctx } = setup('library');
  const { data } = await plex.fetch(ctx);
  assert.deepEqual(data.counts, [{ label: 'Movies', value: 321 }, { label: 'Series', value: 90 }, { label: 'Episodes', value: 4500 }]);
});

test('plex: recent', async () => {
  const { ctx } = setup('recent');
  const { data } = await plex.fetch(ctx);
  assert.equal(data.items[0].title, 'Severance');
  assert.equal(data.items[0].added, new Date(1795766400 * 1000).toISOString());
  assert.equal(data.items[1].subtitle, '2023');
});

test('plex: 401 is Access denied', async () => {
  const { ctx } = setup('now-playing', { 'GET /sub/status/sessions': { status: 401 } });
  await assert.rejects(() => plex.fetch(ctx), /Access denied/);
});

test('plex: bad data and demo', async () => {
  const { ctx } = setup('now-playing', { 'GET /sub/status/sessions': { data: { nope: 1 } } });
  await assert.rejects(() => plex.fetch(ctx), /unexpected data/);
  for (const v of Object.keys(plex.views)) assert.ok(plex.demo(v, 'small'));
});
