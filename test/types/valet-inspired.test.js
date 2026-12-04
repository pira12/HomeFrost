// Healthchecks, Syncthing, changedetection.io, Miniflux, Hacker News and GitHub releases.
// Response shapes follow each project's API documentation.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeHttp } from '../helpers/fake-http.js';
import { checkType } from '../../lib/widgets/registry.js';
import healthchecks from '../../lib/widgets/types/healthchecks.js';
import syncthing from '../../lib/widgets/types/syncthing.js';
import changedetection from '../../lib/widgets/types/changedetection.js';
import miniflux from '../../lib/widgets/types/miniflux.js';
import hackernews from '../../lib/widgets/types/hackernews.js';
import releases from '../../lib/widgets/types/github-releases.js';

const types = [healthchecks, syncthing, changedetection, miniflux, hackernews, releases];
const run = (type, view, routes, config = {}, secrets = {}) => {
  const http = fakeHttp(routes);
  return type.fetch({ view, config: { url: 'http://svc', ...config }, secrets, http, image: (u) => `img:${u}` }).then((r) => ({ ...r, calls: http.calls }));
};

test('the new types pass the registry checks and have demo data for every view', () => {
  for (const t of types) {
    checkType(t, t.id);
    for (const v of Object.keys(t.views)) assert.ok(t.demo(v), `${t.id} ${v}`);
  }
});

test('healthchecks: trouble first, down count as badge, key in the header', async () => {
  const routes = { 'GET /api/v3/checks/': ({ auth }) => (auth?.value === 'K' ? { data: { checks: [
    { name: 'Backup', status: 'up', last_ping: '2026-12-01T10:00:00+00:00' },
    { name: 'Dump', status: 'down' },
    { name: 'Certs', status: 'grace', started: true },
    { name: 'Old', status: 'paused' },
  ] } } : { status: 401 }) };
  const r = await run(healthchecks, 'checks', routes, {}, { apiKey: 'K' });
  assert.equal(r.badge, 1);
  assert.deepEqual(r.data.checks.map((c) => c.name), ['Dump', 'Certs', 'Backup', 'Old']);
  assert.deepEqual([r.data.up, r.data.down, r.data.late, r.data.paused, r.data.state], [1, 1, 1, 1, 'error']);
  assert.equal(r.data.checks[1].running, true);
  await assert.rejects(run(healthchecks, 'checks', routes, {}, { apiKey: 'bad' }), /did not accept/);
});

test('syncthing: folder states, devices without this one, out-of-sync badge', async () => {
  const routes = {
    'GET /rest/config/folders': ({ auth }) => (auth?.value === 'K' ? { data: [{ id: 'a', label: 'Photos' }, { id: 'b', label: 'Docs' }, { id: 'c', label: 'Old', paused: true }] } : { status: 403 }),
    'GET /rest/db/status': ({ url }) => ({ data: new URL(url).searchParams.get('folder') === 'a'
      ? { state: 'syncing', globalBytes: 100, inSyncBytes: 40, needBytes: 60 } : { state: 'idle', globalBytes: 10, inSyncBytes: 10, needBytes: 0 } }),
    'GET /rest/config/devices': { data: [{ deviceID: 'ME', name: 'this' }, { deviceID: 'P', name: 'Phone' }, { deviceID: 'L', name: 'Laptop' }] },
    'GET /rest/system/connections': { data: { connections: { L: { connected: true } } } },
    'GET /rest/system/status': { data: { myID: 'ME' } },
  };
  const r = await run(syncthing, 'folders', routes, {}, { apiKey: 'K' });
  assert.equal(r.badge, 1);
  assert.deepEqual(r.data.folders.map((f) => [f.label, f.state]), [['Photos', 'warn'], ['Docs', 'ok'], ['Old', 'idle']]);
  assert.deepEqual(r.data.devices.map((d) => [d.name, d.connected]), [['Phone', false], ['Laptop', true]]);
  assert.equal(r.data.online, 1);
  await assert.rejects(run(syncthing, 'folders', routes, {}, { apiKey: 'no' }), /did not accept/);
});

test('changedetection: unseen changes and errors first', async () => {
  const routes = { 'GET /api/v1/watch': { data: {
    u1: { url: 'https://a.example', title: 'A', last_changed: 1700000000, viewed: true, last_checked: 1700000100 },
    u2: { url: 'https://b.example', last_changed: 1700000500, viewed: false },
    u3: { url: 'javascript:alert(1)', title: 'C', last_error: 'Timed out' },
  } } };
  const r = await run(changedetection, 'watches', routes, {}, { apiKey: 'K' });
  assert.equal(r.badge, 1);
  assert.deepEqual(r.data.watches.map((w) => w.title), ['C', 'b.example', 'A']);
  assert.equal(r.data.watches[0].url, ''); // only http(s) links
  assert.deepEqual(r.calls[0].auth, { type: 'header', name: 'x-api-key', value: 'K' });
});

test('miniflux: unread count and newest unread entries', async () => {
  const routes = {
    'GET /v1/feeds/counters': ({ auth }) => (auth?.value === 'K' ? { data: { reads: { 1: 5, 2: 7 }, unreads: { 1: 3, 2: 4 } } } : { status: 401 }),
    'GET /v1/entries': ({ url }) => ({ data: { entries: [{ id: 9, feed_id: 2, title: '<b>Hello</b>', published_at: '2026-12-01T10:00:00Z', feed: { title: 'Blog' } }], q: url } }),
  };
  const r = await run(miniflux, 'unread', routes, { url: 'http://svc/' }, { apiKey: 'K' });
  assert.equal(r.badge, 7);
  assert.deepEqual(r.data.items[0], { title: 'Hello', source: 'Blog', date: '2026-12-01T10:00:00Z', link: 'http://svc/feed/2/entry/9' });
  assert.equal(r.calls[1].query.status, 'unread');
  const s = await run(miniflux, 'summary', routes, {}, { apiKey: 'K' });
  assert.equal(s.calls.length, 1);
  await assert.rejects(run(miniflux, 'unread', routes, {}, { apiKey: 'x' }), /did not accept/);
});

test('hackernews: front page, links to the article or the discussion', async () => {
  const routes = { 'GET /api/v1/search': { data: { hits: [
    { objectID: '1', title: 'One', url: 'https://www.example.com/a', points: 10, num_comments: 2 },
    { objectID: '2', title: 'Ask HN: two', url: null, points: 5, num_comments: 1 },
    { objectID: 'x', title: 'bad id' },
  ] } } };
  const r = await run(hackernews, 'stories', routes, { sort: 'top' });
  assert.equal(r.calls[0].query.tags, 'front_page');
  assert.deepEqual(r.data.items.map((i) => i.link), ['https://www.example.com/a', 'https://news.ycombinator.com/item?id=2']);
  assert.equal(r.data.items[0].site, 'example.com');
  const c = await run(hackernews, 'stories', routes, { comments: true });
  assert.equal(c.data.items[0].link, 'https://news.ycombinator.com/item?id=1');
});

test('github-releases: newest first, skips pre-releases, checks repository names', async () => {
  const routes = {
    'GET /repos/a/one/releases': ({ auth }) => ({ data: [{ tag_name: 'v2-rc', prerelease: true, published_at: '2026-12-01T00:00:00Z' }, { tag_name: 'v1', published_at: '2026-11-01T00:00:00Z', html_url: 'https://github.com/a/one/releases/v1' }], auth }),
    'GET /repos/b/two/releases': { data: [{ tag_name: 'v9', published_at: '2026-11-20T00:00:00Z', html_url: 'https://evil.example/' }] },
  };
  const r = await run(releases, 'releases', routes, { repos: [{ repo: 'a/one' }, { repo: 'https://github.com/b/two' }] }, { token: 'T' });
  assert.deepEqual(r.data.items.map((i) => i.tag), ['v9', 'v1']);
  assert.equal(r.data.items[0].link, 'https://github.com/b/two/releases');
  assert.deepEqual(r.calls[0].auth, { type: 'bearer', token: 'T' });
  assert.deepEqual(releases.validate({ repos: [{ repo: 'not a repo' }] }), ['Not a repository: not a repo. Use owner/name']);
  assert.deepEqual(releases.validate({ repos: [] }), ['Add at least one repository']);
  await assert.rejects(run(releases, 'releases', { 'GET /repos/a/one/releases': { status: 403 } }, { repos: [{ repo: 'a/one' }] }), /rate limit/);
});
