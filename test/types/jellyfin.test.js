// Jellyfin API: https://api.jellyfin.org/ (GET /Sessions, GET /Items/Counts, GET /Items, GET /Items/{id}/Images/{type}).
// Auth: Authorization: MediaBrowser Token="…" (the legacy X-Emby-Token header can be turned off in Jellyfin; Emby keeps it). Fixtures hand-built from the SessionInfoDto / ItemCounts / BaseItemDto schemas.
// Emby (https://dev.emby.media/doc/restapi/index.html) shares this code; see emby.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import jellyfin, { jellyfinAuth } from '../../lib/widgets/types/jellyfin.js';
import emby from '../../lib/widgets/types/emby.js';
import { fakeHttp } from '../helpers/fake-http.js';

const fx = (n) => JSON.parse(readFileSync(new URL(`../fixtures/jellyfin/${n}.json`, import.meta.url)));

export function ctxFor(type, prefix, view, extra = {}) {
  const http = fakeHttp({
    [`GET ${prefix}/Sessions`]: { data: fx('sessions') },
    [`GET ${prefix}/Items/Counts`]: { data: fx('counts') },
    [`GET ${prefix}/Items`]: { data: fx('items') },
    ...extra,
  });
  const images = [];
  const ctx = { view, size: 'large', config: { url: 'http://host:8096/sub' }, secrets: { apiKey: 'KEY123' }, options: {}, http, image: (url, o) => { images.push({ url, o }); return 'tok' + images.length; }, settings: {} };
  return { ctx, http, images, type };
}

const AUTH = { jellyfin: { Authorization: 'MediaBrowser Token="KEY123"' }, emby: { 'X-Emby-Token': 'KEY123' } };
const authOf = (type, headers) => (type.id === 'jellyfin' ? { auth: headers.Authorization, legacy: headers['X-Emby-Token'] } : { token: headers['X-Emby-Token'] });

test('jellyfin: sends the key as Authorization: MediaBrowser Token, never the legacy header', async () => {
  const { ctx, http } = ctxFor(jellyfin, '/sub', 'now-playing');
  await jellyfin.fetch(ctx);
  assert.equal(http.calls[0].headers.Authorization, 'MediaBrowser Token="KEY123"');
  assert.equal(http.calls[0].headers['X-Emby-Token'], undefined);
  assert.deepEqual(jellyfinAuth('a"b\\c'), { Authorization: 'MediaBrowser Token="abc"' });
});

for (const [type, prefix] of [[jellyfin, ''], [emby, '/emby']]) {
  const base = '/sub' + prefix;
  test(`${type.id}: now-playing`, async () => {
    const { ctx, http, images } = ctxFor(type, base, 'now-playing');
    const { data, badge } = await type.fetch(ctx);
    assert.equal(badge, 2);
    assert.equal(data.streams, 2);
    assert.equal(data.sessions[0].user, 'maya');
    assert.equal(data.sessions[0].title, 'Severance');
    assert.equal(data.sessions[0].subtitle, 'S2E3 · Who Is Alive?');
    assert.equal(data.sessions[0].progress, 0.42);
    assert.equal(data.sessions[0].method, 'Direct play');
    assert.equal(data.sessions[1].method, 'Transcode');
    assert.equal(data.sessions[1].state, 'paused');
    assert.deepEqual(authOf(type, http.calls[0].headers), authOf(type, AUTH[type.id]));
    assert.ok(images[0].url.includes(`/Items/ser222/Images/Primary`), 'episode uses series poster');
    assert.ok(images[0].url.startsWith('http://host:8096/sub'));
    assert.ok(!images[0].url.includes('KEY123'));
    assert.deepEqual(images[0].o.headers, AUTH[type.id]);
  });
  test(`${type.id}: library`, async () => {
    const { ctx } = ctxFor(type, base, 'library');
    const { data } = await type.fetch(ctx);
    assert.deepEqual(data.counts, [{ label: 'Movies', value: 1284 }, { label: 'Series', value: 142 }, { label: 'Episodes', value: 6731 }]);
  });
  test(`${type.id}: recent`, async () => {
    const { ctx, http } = ctxFor(type, base, 'recent');
    const { data } = await type.fetch(ctx);
    assert.equal(data.items.length, 2);
    assert.equal(data.items[0].title, 'Severance');
    assert.equal(data.items[1].subtitle, '2023');
    assert.equal(http.calls.at(-1).query.SortBy, 'DateCreated');
  });
  test(`${type.id}: 401 is Access denied`, async () => {
    const { ctx } = ctxFor(type, base, 'now-playing', { [`GET ${base}/Sessions`]: { status: 401 } });
    await assert.rejects(() => type.fetch(ctx), /Access denied/);
  });
  test(`${type.id}: bad data and demo`, async () => {
    const { ctx } = ctxFor(type, base, 'now-playing', { [`GET ${base}/Sessions`]: { data: { oops: 1 } } });
    await assert.rejects(() => type.fetch(ctx), /Unexpected data/);
    for (const v of Object.keys(type.views)) assert.ok(type.demo(v, 'medium'));
  });
}
