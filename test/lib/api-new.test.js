// Starts the real server.js against a temp DATA_DIR and checks the new routes end to end.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PASSWORD = 'test-password-123';
let child, base, cookie, dataDir, output = '';

const freePort = () => new Promise((resolve) => {
  const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

async function call(method, p, { body, auth = true, headers = {}, raw = false } = {}) {
  const res = await fetch(base + p, {
    method, redirect: 'manual',
    headers: { ...(method !== 'GET' ? { 'content-type': 'application/json' } : {}), ...(auth && cookie ? { cookie } : {}), ...headers },
    body: body !== undefined ? (raw ? body : JSON.stringify(body)) : undefined,
  });
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { json = null; }
  return { status: res.status, text, json, headers: res.headers };
}

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-api-new-'));
  // written under the name from before the rename: the server moves it to butler.json (checked below)
  fs.writeFileSync(path.join(dataDir, 'homefrost.json'), JSON.stringify({
    settings: { docker: { enabled: false }, headerAuth: { enabled: true, header: 'Remote-User', allowedUsers: ['alice'] }, statusChecks: false },
    widgets: [{ id: 'n1', type: 'notes', view: 'todo', title: 'Todo', size: 'small', order: 0, interval: 30, verifyTls: true, config: {}, secrets: {} }],
  }));
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  child = spawn(process.execPath, ['server.js'], {
    cwd: ROOT,
    env: { ...process.env, DATA_DIR: dataDir, PORT: String(port), ADMIN_PASSWORD: PASSWORD, DEMO: '', TRUST_PROXY: '1', BUTLER_NO_ICON_FETCH: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', (d) => { output += d; });
  child.stderr.on('data', (d) => { output += d; });
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`server did not start:\n${output}`)), 10000);
    child.stdout.on('data', () => { if (output.includes('listening')) { clearTimeout(t); resolve(); } });
    child.on('exit', (code) => { clearTimeout(t); reject(new Error(`server exited ${code}:\n${output}`)); });
  });
  const login = await fetch(`${base}/api/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }) });
  cookie = login.headers.get('set-cookie').split(';')[0];
});

after(() => { child?.kill(); });

test('header sign-in: allowed user from the trusted proxy is admin; others are not', async () => {
  const s = await call('GET', '/api/session', { auth: false, headers: { 'Remote-User': 'Alice' } });
  assert.equal(s.json.authenticated, true);
  assert.equal(s.json.proxyUser, 'Alice');
  assert.equal((await call('GET', '/api/admin/state', { auth: false, headers: { 'Remote-User': 'mallory' } })).status, 401);
  assert.equal((await call('GET', '/api/admin/state', { auth: false, headers: { 'Remote-User': 'alice' } })).status, 200);
});

test('single sign-on routes are off until configured', async () => {
  assert.equal((await call('GET', '/api/session')).json.oidc, null);
  assert.equal((await call('GET', '/api/auth/oidc/start', { auth: false })).status, 404);
});

test('bookmarks: create, validate, update, show on the dashboard, delete', async () => {
  const bad = await call('POST', '/api/admin/bookmarks', { body: { name: 'X', links: [{ title: 'Bad', url: 'javascript:alert(1)' }] } });
  assert.equal(bad.status, 400);
  const c = await call('POST', '/api/admin/bookmarks', { body: { name: 'Docs', links: [{ title: 'MDN', url: 'https://developer.mozilla.org' }] } });
  assert.equal(c.status, 201);
  const u = await call('PUT', `/api/admin/bookmarks/${c.json.id}`, { body: { name: 'Reading' } });
  assert.equal(u.json.links.length, 1);
  const dash = await call('GET', '/api/dashboard', { auth: false });
  assert.equal(dash.json.bookmarks[0].name, 'Reading');
  assert.equal(dash.json.admin, false);
  assert.equal((await call('GET', '/api/dashboard')).json.admin, true);
  assert.equal((await call('POST', '/api/admin/bookmarks', { auth: false, body: { name: 'x', links: [] } })).status, 401);
  assert.equal((await call('DELETE', `/api/admin/bookmarks/${c.json.id}`)).status, 200);
});

test('notes: only the admin may write; partial updates keep the other part', async () => {
  assert.equal((await call('PUT', '/api/notes/n1', { auth: false, body: { text: 'x' } })).status, 401);
  assert.equal((await call('PUT', '/api/notes/nope', { body: { text: 'x' } })).status, 404);
  await call('PUT', '/api/notes/n1', { body: { items: [{ text: 'Buy disks', done: false }, { text: 'Done', done: true }] } });
  const r = await call('PUT', '/api/notes/n1', { body: { text: 'Hello' } });
  assert.equal(r.json.text, 'Hello');
  assert.equal(r.json.items.length, 2);
  const w = await call('GET', '/api/widgets', { auth: false });
  const n = w.json.widgets.find((x) => x.id === 'n1');
  assert.equal(n.local, true);
  assert.equal(n.data.items[0].text, 'Buy disks');
});

test('layout: reorders widgets and moves a manual app to another group', async () => {
  const a = await call('POST', '/api/admin/apps', { body: { title: 'Router', url: 'http://192.168.1.1', group: 'Network' } });
  const r = await call('POST', '/api/admin/layout', { body: { apps: [{ id: a.json.id, group: 'Home', order: 5 }, { id: 'docker:nope', group: 'x', order: 1 }], widgets: ['n1'] } });
  assert.equal(r.status, 200);
  const app = (await call('GET', '/api/dashboard')).json.apps.find((x) => x.id === a.json.id);
  assert.deepEqual([app.group, app.order], ['Home', 5]);
});

test('settings: pages and search show on the dashboard; custom CSS and manifest are served', async () => {
  const s = await call('PUT', '/api/admin/settings', { body: { pages: [{ name: 'Main' }, { name: 'Media', groups: ['Media'] }], startPage: 'media', accent: '#ff0000', customCss: '.tile { border-radius: 4px; }', search: { engine: 'brave' } } });
  assert.equal(s.status, 200);
  const d = (await call('GET', '/api/dashboard', { auth: false })).json.settings;
  assert.deepEqual(d.pages.map((p) => p.id), ['main', 'media']);
  assert.equal(d.search.url, 'https://search.brave.com/search?q=%s');
  const css = await call('GET', '/custom.css', { auth: false });
  assert.match(css.text, /--accent: #ff0000/);
  assert.match(css.text, /border-radius: 4px/);
  assert.match(css.headers.get('content-type'), /text\/css/);
  const m = await call('GET', '/manifest.webmanifest', { auth: false });
  assert.equal(m.json.start_url, '/#media');
  assert.equal(m.json.display, 'standalone');
  assert.equal((await call('GET', '/icons-app/icon-192.png', { auth: false })).status, 200);
  assert.deepEqual((await call('GET', '/api/search/suggest?q=plex', { auth: false })).json, []); // suggestions off
});

test('backup and restore round-trip; secrets only on request; admin-only', async () => {
  await call('PUT', '/api/admin/settings', { body: { truenas: { apiKey: 'TN-SECRET' }, title: 'Before' } });
  assert.equal((await call('GET', '/api/admin/backup', { auth: false })).status, 401);
  const plain = await call('GET', '/api/admin/backup');
  assert.match(plain.headers.get('content-disposition'), /attachment; filename="butler-backup-/);
  assert.ok(!plain.text.includes('TN-SECRET'));
  assert.ok((await call('GET', '/api/admin/backup?secrets=1')).text.includes('TN-SECRET'));
  const backup = plain.json;
  backup.data.settings.title = 'After';
  const r = await call('POST', '/api/admin/restore', { body: backup });
  assert.equal(r.status, 200);
  assert.equal((await call('GET', '/api/admin/state')).json.settings.title, 'After');
  assert.equal((await call('GET', '/api/admin/state')).json.settings.truenas.apiKeySet, true);
  assert.equal((await call('POST', '/api/admin/restore', { body: { nope: 1 } })).status, 400);
  // still signed in with the same password
  const login = await call('POST', '/api/login', { auth: false, body: { password: PASSWORD } });
  assert.equal(login.status, 200);
  const stored = JSON.parse(fs.readFileSync(path.join(dataDir, 'butler.json'), 'utf8'));
  assert.ok(stored.admin && stored.admin.hash);
});

test('layout: widgets, bookmark groups and whole app groups move to another page', async () => {
  await call('PUT', '/api/admin/settings', { body: { pages: [{ name: 'Main', groups: ['Network'] }, { name: 'Lab' }] } });
  const bm = (await call('POST', '/api/admin/bookmarks', { body: { name: 'Links', links: [] } })).json;
  const r = await call('POST', '/api/admin/layout', { body: { widgetPages: { n1: 'lab', nope: 'lab' }, bookmarkPages: { [bm.id]: 'lab' }, groupPages: { Network: 'lab', Media: 'missing-page' } } });
  assert.equal(r.status, 200);
  const st = (await call('GET', '/api/admin/state')).json;
  assert.deepEqual(st.settings.pages.map((p) => p.groups), [[], ['Network']]);
  assert.equal(st.bookmarks.find((b) => b.id === bm.id).page, 'lab');
  const w = (await call('GET', '/api/admin/widgets')).json.widgets.find((x) => x.id === 'n1');
  assert.equal(w.page, 'lab');
  // moving back to the first page stores '' (= first page, whatever it is called)
  await call('POST', '/api/admin/layout', { body: { widgetPages: { n1: 'main' } } });
  assert.equal((await call('GET', '/api/admin/widgets')).json.widgets.find((x) => x.id === 'n1').page, '');
});

test('theme: pages are pre-rendered with the theme; wallpaper upload, serving and removal', async () => {
  await call('PUT', '/api/admin/settings', { body: { themeMode: 'light', wallpaper: 'rose', wallMotion: false, navPosition: 'side' } });
  const html = await call('GET', '/', { auth: false });
  assert.match(html.text, /<html lang="en" data-wall="rose" data-motion="off" data-effect="none" data-glass="frosted" data-theme="light" data-nav="side" data-width="standard" data-widgets="top" data-lang="auto">/);
  assert.match((await call('GET', '/admin', { auth: false })).text, /data-theme="light"/);
  const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4d40000000049454e44ae426082', 'hex');
  const file = { 'content-type': 'application/octet-stream', 'x-butler-upload': '1' };
  assert.equal((await call('POST', '/api/admin/wallpaper', { auth: false, raw: true, body: png, headers: file })).status, 401);
  // the file itself, but without Butler's own header (as a page on another site could send it): refused
  assert.equal((await call('POST', '/api/admin/wallpaper', { raw: true, body: png, headers: { 'content-type': 'application/octet-stream' } })).status, 403);
  assert.equal((await call('POST', '/api/admin/settings', { raw: true, body: png, headers: file })).status, 403); // only for uploads
  assert.equal((await call('POST', '/api/admin/wallpaper', { raw: true, body: Buffer.from('not an image at all'), headers: file })).status, 400);
  const up = await call('POST', '/api/admin/wallpaper', { raw: true, body: png, headers: file });
  assert.equal(up.status, 200);
  assert.equal(up.json.settings.wallpaper, 'custom');
  const img = await call('GET', `/wallpaper/${up.json.settings.wallImage}`, { auth: false });
  assert.equal(img.status, 200);
  assert.equal(img.headers.get('content-type'), 'image/png');
  assert.match(img.headers.get('content-security-policy'), /sandbox/);
  assert.equal(img.headers.get('x-content-type-options'), 'nosniff');
  const part = await call('GET', `/wallpaper/${up.json.settings.wallImage}`, { auth: false, headers: { range: 'bytes=0-3' } });
  assert.equal(part.status, 206);
  assert.match((await call('GET', '/custom.css', { auth: false })).text, new RegExp(`/wallpaper/${up.json.settings.wallImage}`));
  assert.equal((await call('GET', '/wallpaper/..%2Fbutler.json', { auth: false })).status, 404);
  const webm = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(200)]);
  const vid = await call('POST', '/api/admin/wallpaper', { raw: true, body: webm, headers: file });
  assert.equal(vid.status, 200, vid.text);
  assert.match(vid.json.settings.wallImage, /\.webm$/);
  assert.equal((await call('GET', `/wallpaper/${vid.json.settings.wallImage}`, { auth: false })).headers.get('content-type'), 'video/webm');
  assert.doesNotMatch((await call('GET', '/custom.css', { auth: false })).text, /background-image/);
  assert.equal((await call('GET', `/wallpaper/${up.json.settings.wallImage}`, { auth: false })).status, 404); // the older upload is gone
  const again = await call('POST', '/api/admin/wallpaper', { raw: true, body: png, headers: file });
  assert.equal(again.json.settings.wallImage, up.json.settings.wallImage); // same file, same name
  const del = await call('DELETE', '/api/admin/wallpaper');
  assert.equal(del.json.settings.wallpaper, 'aurora');
  assert.equal((await call('GET', `/wallpaper/${up.json.settings.wallImage}`, { auth: false })).status, 404);
});

test('fonts are served as font/woff2 and cached for good; the font choice reaches custom.css', async () => {
  const f = await call('GET', '/fonts/nunito-latin-wght-normal.woff2', { auth: false });
  assert.equal(f.status, 200);
  assert.equal(f.headers.get('content-type'), 'font/woff2');
  assert.match(f.headers.get('cache-control'), /immutable/);
  await call('PUT', '/api/admin/settings', { body: { clockFont: 'rounded', clockFormat: '24h' } });
  assert.match((await call('GET', '/custom.css', { auth: false })).text, /--clock-font: "HF Nunito"/);
  assert.equal((await call('GET', '/api/dashboard', { auth: false })).json.settings.clockFormat, '24h');
});

test('groups: rename one everywhere and show it as a folder', async () => {
  const add = await call('POST', '/api/admin/apps', { body: { title: 'Wiki', url: 'http://wiki.lan', group: 'Docs' } });
  assert.equal(add.status, 201, add.text);
  const r = await call('POST', '/api/admin/groups/rename', { body: { from: 'docs', to: 'Knowledge' } });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.name, 'Knowledge');
  const f = await call('PUT', '/api/admin/settings', { body: { groupFolders: ['Knowledge'] } });
  assert.equal(f.status, 200, f.text);
  const d = await call('GET', '/api/dashboard');
  assert.equal(d.json.apps.find((a) => a.title === 'Wiki').group, 'Knowledge');
  assert.deepEqual(d.json.settings.groupFolders, ['Knowledge']);
  assert.equal((await call('POST', '/api/admin/groups/rename', { body: { from: 'Knowledge', to: '' } })).status, 400);
  assert.equal((await call('POST', '/api/admin/groups/rename', { auth: false, body: { from: 'Knowledge', to: 'X' } })).status, 401);
});

test('groups: add an empty one, then remove it with its apps going elsewhere', async () => {
  const a = await call('POST', '/api/admin/groups', { body: { name: 'Games' } });
  assert.equal(a.status, 200, a.text);
  let d = await call('GET', '/api/dashboard');
  assert.ok(d.json.settings.customGroups.includes('Games'));
  await call('POST', '/api/admin/apps', { body: { title: 'Steam', url: 'http://steam.lan', group: 'Games' } });
  const r = await call('POST', '/api/admin/groups/remove', { body: { name: 'Games', into: 'Fun' } });
  assert.equal(r.status, 200, r.text);
  d = await call('GET', '/api/dashboard');
  assert.equal(d.json.apps.find((x) => x.title === 'Steam').group, 'Fun');
  assert.ok(!d.json.settings.customGroups.includes('Games'));
  assert.equal((await call('POST', '/api/admin/groups', { body: { name: '' } })).status, 400);
  assert.equal((await call('POST', '/api/admin/groups', { auth: false, body: { name: 'X' } })).status, 401);
});

test('site icons: only for apps on the dashboard', async () => {
  assert.equal((await call('GET', '/icons/site/manual%3Anope', { auth: false })).status, 404);
  assert.equal((await call('GET', `/icons/site/${encodeURIComponent('https://evil.example/')}`, { auth: false })).status, 404);
});

test('wall display: served themed, its settings are saved and public', async () => {
  const page = await call('GET', '/wall', { auth: false });
  assert.equal(page.status, 200);
  assert.match(page.text, /<html lang="en" data-/);
  assert.match(page.text, /wall-display\.js/);
  const save = await call('PUT', '/api/admin/settings', { body: { wall: { every: 30, dim: 50, nightFrom: '21:15' } } });
  assert.equal(save.status, 200);
  assert.equal(save.json.settings.wall.every, 30);
  const d = await call('GET', '/api/dashboard', { auth: false });
  assert.deepEqual(d.json.settings.wall, { pages: [], every: 30, status: true, nightFrom: '21:15', nightTo: '07:00', dim: 50, when: {}, controls: 'off' });
});

test('wall controls: off unless the owner turns them on; signed-in or everyone', async () => {
  const tap = (auth) => call('POST', '/api/wall/action', { auth, body: { widgetId: 'n1', action: 'pause' } });
  assert.equal((await tap(true)).status, 403, 'off by default, even signed in');
  assert.equal((await call('GET', '/api/dashboard', { auth: false })).json.wallControls, false);
  await call('PUT', '/api/admin/settings', { body: { wall: { controls: 'signed-in' } } });
  assert.equal((await tap(false)).status, 403);
  assert.equal((await tap(true)).status, 404, 'notes has nothing to pause');
  await call('PUT', '/api/admin/settings', { body: { wall: { controls: 'everyone' } } });
  assert.equal((await tap(false)).status, 404);
  assert.equal((await call('GET', '/api/dashboard', { auth: false })).json.wallControls, true);
  await call('PUT', '/api/admin/settings', { body: { wall: { controls: 'nonsense' } } });
  assert.equal((await call('GET', '/api/dashboard', { auth: false })).json.settings.wall.controls, 'everyone', 'an unknown choice changes nothing');
  await call('PUT', '/api/admin/settings', { body: { wall: { controls: 'off' } } });
});

test('import: preview changes nothing, apply adds apps and bookmarks; admin only', async () => {
  const body = { kind: 'homepage', main: '- Media:\n    - Plex:\n        href: http://plex.example:32400\n        widget:\n          type: plex\n          key: TOPSECRET\n', bookmarks: '- Dev:\n    - Docs:\n        - href: https://docs.example.com\n' };
  assert.equal((await call('POST', '/api/admin/import', { body, auth: false })).status, 401);
  const preview = await call('POST', '/api/admin/import', { body });
  assert.equal(preview.status, 200);
  assert.equal(preview.json.count, 1);
  assert.equal((await call('GET', '/api/admin/state')).json.apps.some((a) => a.title === 'Plex'), false);
  const done = await call('POST', '/api/admin/import', { body: { ...body, apply: true } });
  assert.deepEqual(done.json.added, { apps: 1, bookmarks: 1 });
  const st = await call('GET', '/api/admin/state');
  const plex = st.json.apps.find((a) => a.title === 'Plex');
  assert.equal(plex.group, 'Media');
  assert.ok(st.json.bookmarks.some((b) => b.name === 'Dev'));
  assert.ok(!JSON.stringify(st.json).includes('TOPSECRET'));
  // importing again skips what is already there
  const again = await call('POST', '/api/admin/import', { body });
  assert.equal(again.json.count, 0);
  assert.equal((await call('POST', '/api/admin/import', { body: { kind: 'dashy', main: 'nope: 1' } })).status, 400);
});

test('searching inside services: signed-in only; short terms ask nobody', async () => {
  assert.equal((await call('GET', '/api/search/services?q=dune', { auth: false })).status, 401);
  assert.equal((await call('GET', '/api/dashboard', { auth: false })).json.serviceSearch, false);
  assert.equal((await call('GET', '/api/dashboard')).json.serviceSearch, true);
  assert.deepEqual((await call('GET', '/api/search/services?q=d')).json, { services: [] });
  const r = await call('GET', '/api/search/services?q=dune');
  assert.equal(r.status, 200);
  assert.deepEqual(r.json, { services: [] }, 'the notes widget can\'t be searched');
  assert.equal(r.headers.get('cache-control'), 'no-store');
});

test('rules: admin only; an unknown one is a 404; the list starts empty', async () => {
  assert.equal((await call('GET', '/api/admin/rules', { auth: false })).status, 401);
  assert.deepEqual((await call('GET', '/api/admin/rules')).json, { rules: [] });
  assert.equal((await call('DELETE', '/api/admin/rules/nope')).status, 404);
  assert.equal((await call('PATCH', '/api/admin/rules/nope', { body: { enabled: false } })).status, 404);
});
