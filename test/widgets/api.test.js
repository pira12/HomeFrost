// Starts the real server.js as a child process against a temp DATA_DIR.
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
const SECRET = 'SECRET123';
let child, base, cookie, output = '';

const freePort = () => new Promise((resolve) => {
  const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

async function call(method, p, { body, auth = true, headers = {} } = {}) {
  const res = await fetch(base + p, {
    method,
    headers: { ...(method !== 'GET' ? { 'content-type': 'application/json' } : {}), ...(auth && cookie ? { cookie } : {}), ...headers },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { json = null; }
  return { status: res.status, text, json };
}

before(async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gb-api-'));
  fs.writeFileSync(path.join(dataDir, 'homefrost.json'), JSON.stringify({
    settings: { docker: { enabled: false } },
    widgets: [
      { id: 'old', type: 'gone', view: 'x', title: 'Old', size: 'small', order: 0, interval: 30, verifyTls: true, config: {}, secrets: { token: 'GONESECRET' } },
      { id: 'clk', type: 'clock', view: 'digital', title: 'Clock', size: 'small', order: 1, interval: 30, verifyTls: true, config: { timezone: 'UTC' }, secrets: {} },
    ],
  }));
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  child = spawn(process.execPath, ['server.js'], {
    cwd: ROOT,
    env: { ...process.env, DATA_DIR: dataDir, PORT: String(port), ADMIN_PASSWORD: PASSWORD, DEMO: '', HOMEFROST_NO_ICON_FETCH: '1', HOMEFROST_WIDGET_TYPES_DIR: path.join(ROOT, 'test/fixtures/widget-types') },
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
  assert.equal(login.status, 200);
  cookie = login.headers.get('set-cookie').split(';')[0];
});

after(() => { child?.kill(); });

test('never leaks secrets', async () => {
  const created = await call('POST', '/api/admin/widgets', { body: { type: 'vault', config: { url: 'http://127.0.0.1:9' }, secrets: { apiKey: SECRET }, badgeApp: 'docker:vault' } });
  assert.equal(created.status, 201, created.text);
  assert.deepEqual(created.json.secretsSet, { apiKey: true });
  assert.ok(!created.text.includes(SECRET));

  // Editing without the key keeps it
  const edited = await call('PUT', `/api/admin/widgets/${created.json.id}`, { body: { title: 'My vault' } });
  assert.equal(edited.status, 200, edited.text);
  assert.equal(edited.json.title, 'My vault');
  assert.deepEqual(edited.json.secretsSet, { apiKey: true });

  const dash = await call('GET', '/api/widgets', { auth: false });
  const admin = await call('GET', '/api/admin/widgets');
  assert.equal(dash.status, 200);
  assert.equal(admin.status, 200);
  for (const r of [dash, admin]) {
    assert.ok(!r.text.includes(SECRET), r.text);
    assert.ok(!r.text.includes('GONESECRET'), r.text);
  }
  assert.ok(dash.json.widgets.some((x) => x.id === created.json.id));
  assert.equal(dash.json.widgets.find((x) => x.id === created.json.id).config, undefined);

  // failing tests: a real connection error, a type that puts the key in its message, a crash
  for (const view of ['real', 'leak', 'crash']) {
    const t = await call('POST', '/api/admin/widgets/test', { body: { id: created.json.id, type: 'vault', view, config: { url: 'http://127.0.0.1:9' } } });
    assert.equal(t.status, 400, t.text);
    assert.ok(t.json.error, t.text);
    assert.ok(!t.text.includes(SECRET), t.text);
  }
  const fresh = await call('POST', '/api/admin/widgets/test', { body: { type: 'vault', view: 'real', config: { url: 'http://127.0.0.1:9' }, secrets: { apiKey: SECRET } } });
  assert.match(fresh.json.error, /Connection refused/);

  // and nothing about it in the server log
  await new Promise((r) => setTimeout(r, 100));
  assert.ok(!output.includes(SECRET), output);

  assert.equal((await call('DELETE', `/api/admin/widgets/${created.json.id}`)).status, 200);
});

test('unknown type is skipped', async () => {
  const dash = await call('GET', '/api/widgets', { auth: false });
  assert.deepEqual(dash.json.widgets.map((x) => x.id), ['clk']);
  const clk = dash.json.widgets[0];
  assert.deepEqual(Object.keys(clk).sort(), ['data', 'error', 'icon', 'id', 'local', 'page', 'size', 'stale', 'title', 'type', 'updatedAt', 'view']);

  const admin = await call('GET', '/api/admin/widgets');
  const old = admin.json.widgets.find((x) => x.id === 'old');
  assert.equal(old.unknown, true);
  assert.deepEqual(old.secretsSet, { token: true });
  assert.ok(admin.json.catalog.some((c) => c.id === 'clock'));
  assert.equal((await call('PUT', '/api/admin/widgets/old', { body: { title: 'x' } })).status, 400);

  assert.equal((await call('DELETE', '/api/admin/widgets/old')).status, 200);
  const after = await call('GET', '/api/admin/widgets');
  assert.deepEqual(after.json.widgets.map((x) => x.id), ['clk']);
  assert.equal((await call('DELETE', '/api/admin/widgets/old')).status, 404);
});

test('admin crud, reorder, test and settings', async () => {
  const a = await call('POST', '/api/admin/widgets', { body: { type: 'clock', title: 'B clock' } });
  assert.equal(a.status, 201, a.text);
  assert.equal(a.json.view, 'digital');
  assert.equal((await call('POST', '/api/admin/widgets', { body: { type: 'nope' } })).status, 400);
  assert.equal((await call('POST', '/api/admin/widgets', { body: { type: 'clock', size: 'huge' } })).status, 400);

  const order = (await call('GET', '/api/widgets')).json.widgets.map((x) => x.id);
  assert.deepEqual(order, ['clk', a.json.id]);
  assert.equal((await call('POST', '/api/admin/widgets/reorder', { body: { ids: [a.json.id, 'clk'] } })).status, 200);
  assert.deepEqual((await call('GET', '/api/widgets')).json.widgets.map((x) => x.id), [a.json.id, 'clk']);

  const t = await call('POST', '/api/admin/widgets/test', { body: { type: 'clock', config: { timezone: 'Asia/Tokyo' } } });
  assert.equal(t.status, 200, t.text);
  assert.deepEqual(t.json, { data: { tz: 'Asia/Tokyo', format: 'auto', seconds: false }, badge: null });

  const s = await call('PUT', '/api/admin/settings', { body: { showWidgets: false, units: 'imperial' } });
  assert.equal(s.status, 200, s.text);
  assert.equal(s.json.settings.units, 'imperial');
  assert.equal(s.json.settings.showWidgets, false);
  const hidden = await call('GET', '/api/widgets');
  assert.deepEqual(hidden.json.widgets, []);
  assert.deepEqual(typeof hidden.json.badges, 'object');
  assert.equal((await call('PUT', '/api/admin/settings', { body: { units: 'furlongs' } })).json.settings.units, 'imperial');
  await call('PUT', '/api/admin/settings', { body: { showWidgets: true } });

  assert.equal((await call('DELETE', `/api/admin/widgets/${a.json.id}`)).status, 200);
});

test('requireLogin gates widgets', async () => {
  assert.equal((await call('GET', '/api/admin/widgets', { auth: false })).status, 401);
  assert.equal((await call('PUT', '/api/admin/settings', { body: { requireLogin: true } })).status, 200);
  try {
    assert.equal((await call('GET', '/api/widgets', { auth: false })).status, 401);
    assert.equal((await call('GET', '/api/widget-image/abc', { auth: false })).status, 401);
    assert.equal((await call('GET', '/api/widgets')).status, 200);
    assert.equal((await call('GET', '/api/widget-image/abc')).status, 404);
  } finally {
    await call('PUT', '/api/admin/settings', { body: { requireLogin: false } });
  }
  assert.equal((await call('GET', '/api/widgets', { auth: false })).status, 200);
});

test('cross-site POST blocked', async () => {
  const before = (await call('GET', '/api/admin/widgets')).json.widgets.length;
  const evil = await call('POST', '/api/admin/widgets', { body: { type: 'clock' }, headers: { origin: 'http://evil.example' } });
  assert.equal(evil.status, 403);
  const form = await fetch(`${base}/api/admin/widgets`, { method: 'POST', headers: { cookie, 'content-type': 'text/plain' }, body: JSON.stringify({ type: 'clock' }) });
  assert.equal(form.status, 403);
  const del = await call('DELETE', '/api/admin/widgets/clk', { headers: { origin: 'http://evil.example', 'content-type': 'application/json' } });
  assert.equal(del.status, 403);
  assert.equal((await call('GET', '/api/admin/widgets')).json.widgets.length, before);
});
