import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { AlertMonitor, buildRequest, sendAlert, testMessage } from '../../lib/alerts.js';
import { applySettings, adminView } from '../../lib/settings.js';
import { defaults } from '../../lib/store.js';
import { createBackup } from '../../lib/backup.js';

const MIN = 60_000;
const cfg = (over = {}) => ({ enabled: true, kind: 'webhook', url: 'http://hook.local/x', token: '', graceMinutes: 3, recovery: true, ...over });
const app = (id, down, extra = {}) => ({ id, title: id.toUpperCase(), group: 'Media', url: `http://${id}.lan`, down, error: down ? 'Connection refused' : '', ...extra });

function monitor(config = cfg()) {
  let t = 1_000_000_000;
  const sent = [];
  const m = new AlertMonitor({ getConfig: () => config, send: async (c, msg) => { sent.push(msg); }, now: () => t, log: { warn() {} } });
  return { m, sent, advance: (ms) => { t += ms; } };
}

test('alerts: an app must stay down for the grace period; recovery is announced', async () => {
  const { m, sent, advance } = monitor();
  await m.observe([app('plex', false)]);
  await m.observe([app('plex', true)]);
  advance(2 * MIN);
  await m.observe([app('plex', true)]);
  assert.equal(sent.length, 0, 'still inside the grace period');
  advance(1 * MIN);
  await m.observe([app('plex', true)]);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].event, 'down');
  assert.equal(sent[0].title, 'PLEX is down');
  assert.match(sent[0].text, /Connection refused/);
  advance(5 * MIN);
  await m.observe([app('plex', true)]);
  assert.equal(sent.length, 1, 'no repeats while it stays down');
  advance(2 * MIN);
  await m.observe([app('plex', false)]);
  assert.equal(sent.length, 2);
  assert.equal(sent[1].event, 'up');
  assert.equal(sent[1].text, 'Down for 10 min');
});

test('alerts: a short blip inside the grace period sends nothing', async () => {
  const { m, sent, advance } = monitor();
  await m.observe([app('sonarr', false)]);
  await m.observe([app('sonarr', true)]);
  advance(1 * MIN);
  await m.observe([app('sonarr', false)]);
  advance(10 * MIN);
  await m.observe([app('sonarr', false)]);
  assert.deepEqual(sent, []);
});

test('alerts: apps already down when first seen are not news, and neither is their recovery', async () => {
  const { m, sent, advance } = monitor();
  await m.observe([app('old', true), app('ok', false)]);
  advance(10 * MIN);
  await m.observe([app('old', true), app('ok', false)]);
  await m.observe([app('old', false), app('ok', false)]);
  assert.deepEqual(sent, []);
  // a later outage of the same app is news
  await m.observe([app('old', true), app('ok', false)]);
  advance(3 * MIN);
  await m.observe([app('old', true), app('ok', false)]);
  assert.equal(sent.length, 1);
});

test('alerts: a container in a restart loop still counts as down', async () => {
  const { m, sent, advance } = monitor();
  await m.observe([app('loop', false)]);
  for (let i = 0; i < 6; i++) {
    await m.observe([app('loop', i % 2 === 0, i % 2 ? { down: null } : {})]); // stopped, restarting, stopped…
    advance(MIN);
  }
  assert.equal(sent.length, 1);
  assert.equal(sent[0].event, 'down');
  // "restarting" for an app never seen before is not a verdict either way
  await m.observe([app('loop', true), app('fresh', null, { down: null })]);
  assert.equal(sent.length, 1);
});

test('alerts: many apps at once become one summary; recovery can be turned off', async () => {
  const { m, sent, advance } = monitor(cfg({ graceMinutes: 0, recovery: false }));
  const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
  await m.observe(ids.map((id) => app(id, false)));
  await m.observe(ids.map((id) => app(id, true)));
  assert.equal(sent.length, 1);
  assert.equal(sent[0].title, '7 apps are down');
  assert.equal(sent[0].apps.length, 7);
  advance(MIN);
  await m.observe(ids.map((id) => app(id, false)));
  assert.equal(sent.length, 1, 'no recovery messages');
});

test('alerts: off, or without a URL, does nothing and forgets', async () => {
  const config = cfg({ enabled: false, graceMinutes: 0 });
  const { m, sent } = monitor(config);
  await m.observe([app('x', false)]);
  await m.observe([app('x', true)]);
  assert.deepEqual(sent, []);
});

test('alerts: a failed send is remembered for the admin page and does not throw', async () => {
  let t = 0;
  const m = new AlertMonitor({ getConfig: () => cfg({ graceMinutes: 0 }), send: async () => { throw new Error('Host not found'); }, now: () => t, log: { warn() {} } });
  await m.observe([app('x', false)]);
  await m.observe([app('x', true)]);
  assert.equal(m.lastError.message, 'Host not found');
});

test('alerts: requests for each service', () => {
  const msg = { event: 'down', title: 'Plex is down', text: 'Timed out', apps: [], at: 0 };
  const ntfy = buildRequest(cfg({ kind: 'ntfy', url: 'https://ntfy.example/sub/homelab', token: 'tk' }), { ...msg, title: 'Café is down' });
  assert.equal(ntfy.url, 'https://ntfy.example/sub');
  assert.deepEqual([ntfy.body.topic, ntfy.body.title, ntfy.body.priority], ['homelab', 'Café is down', 4]);
  assert.equal(ntfy.headers.Authorization, 'Bearer tk');
  const gotify = buildRequest(cfg({ kind: 'gotify', url: 'http://gotify.lan', token: 'app-token' }), msg);
  assert.equal(gotify.url, 'http://gotify.lan/message');
  assert.equal(gotify.headers['X-Gotify-Key'], 'app-token');
  assert.equal(gotify.headers.Authorization, undefined);
  const discord = buildRequest(cfg({ kind: 'discord', url: 'https://discord.com/api/webhooks/1/abc' }), msg);
  assert.equal(discord.body.content, '**Plex is down**\nTimed out');
  assert.deepEqual(discord.body.allowed_mentions, { parse: [] });
  const hook = buildRequest(cfg(), msg);
  assert.deepEqual(Object.keys(hook.body), ['event', 'title', 'text', 'apps', 'at']);
  assert.deepEqual(hook.headers, {});
});

test('alerts: sendAlert posts to a real server and reports failures', async () => {
  const got = [];
  const s = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => { got.push({ url: req.url, auth: req.headers.authorization, body: JSON.parse(body) }); res.writeHead(req.url === '/fail' ? 500 : 200); res.end('ok'); });
  });
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${s.address().port}`;
  try {
    await sendAlert(cfg({ url: `${base}/hook`, token: 'secret' }), testMessage(0));
    assert.equal(got[0].url, '/hook');
    assert.equal(got[0].auth, 'Bearer secret');
    assert.equal(got[0].body.event, 'test');
    await assert.rejects(sendAlert(cfg({ url: `${base}/fail` }), testMessage(0)));
  } finally { s.close(); }
});

test('alert settings: validated, token write-only, left out of backups', () => {
  const base = defaults();
  let r = applySettings(base.settings, { alerts: { enabled: true, kind: 'ntfy', url: 'https://ntfy.sh/my-lab', token: 'tk_123', graceMinutes: 500, recovery: false } });
  assert.deepEqual(r.errors, []);
  assert.deepEqual([r.settings.alerts.graceMinutes, r.settings.alerts.recovery, r.settings.alerts.token], [60, false, 'tk_123']);
  const view = adminView(r.settings).alerts;
  assert.equal(view.token, undefined);
  assert.equal(view.tokenSet, true);
  // an empty token keeps the saved one; clearToken removes it
  assert.equal(applySettings(r.settings, { alerts: { token: '' } }).settings.alerts.token, 'tk_123');
  assert.equal(applySettings(r.settings, { alerts: { clearToken: true } }).settings.alerts.token, '');
  assert.match(applySettings(base.settings, { alerts: { enabled: true, url: '' } }).errors.join(), /need a URL/);
  assert.match(applySettings(base.settings, { alerts: { kind: 'ntfy', url: 'https://ntfy.sh' } }).errors.join(), /topic/);
  assert.match(applySettings(base.settings, { alerts: { url: 'ftp://x' } }).errors.join(), /Alert URL/);
  assert.equal(applySettings(base.settings, { alerts: { kind: 'carrier-pigeon' } }).settings.alerts.kind, 'ntfy');
  const backup = createBackup({ ...base, settings: r.settings });
  assert.equal(backup.data.settings.alerts.token, '');
  assert.equal(createBackup({ ...base, settings: r.settings }, { includeSecrets: true }).data.settings.alerts.token, 'tk_123');
});
