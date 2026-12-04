// Widget actions: what each service is sent when an admin approves "pause" or "resume", and how args are checked.
// Endpoints follow each service's API docs (linked in the type files).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeHttp } from '../helpers/fake-http.js';
import { cleanArgs, checkActions, actionList, pauseResume } from '../../lib/widgets/actions.js';
import { WidgetEngine } from '../../lib/widgets/engine.js';
import pihole from '../../lib/widgets/types/pihole.js';
import adguard from '../../lib/widgets/types/adguard.js';
import qbittorrent from '../../lib/widgets/types/qbittorrent.js';
import transmission from '../../lib/widgets/types/transmission.js';
import sabnzbd from '../../lib/widgets/types/sabnzbd.js';
import nzbget from '../../lib/widgets/types/nzbget.js';
import deluge from '../../lib/widgets/types/deluge.js';

const ctx = (http, config, secrets = {}) => ({ view: 'overview', size: 'medium', config, secrets, options: {}, http });

test('args: whole minutes within range, unknown keys dropped, empty means none', () => {
  const pause = pihole.actions.pause;
  assert.deepEqual(cleanArgs(pause, { minutes: 5, rm: '-rf' }), { minutes: 5 });
  assert.deepEqual(cleanArgs(pause, { minutes: '30' }), { minutes: 30 });
  assert.deepEqual(cleanArgs(pause, {}), {});
  assert.deepEqual(cleanArgs(pause, { minutes: null }), {});
  assert.ok(cleanArgs(pause, { minutes: 0 }) instanceof Error);
  assert.ok(cleanArgs(pause, { minutes: 2.5 }) instanceof Error);
  assert.ok(cleanArgs(pause, { minutes: 99999 }) instanceof Error);
  assert.deepEqual(cleanArgs(qbittorrent.actions.pause, { minutes: 5 }), {}, 'untimed pauses take no minutes');
});

test('descriptions say exactly what will happen', () => {
  assert.equal(pihole.actions.pause.describe({ minutes: 5 }), 'Pause ad blocking for 5 minutes');
  assert.equal(pihole.actions.pause.describe({ minutes: 1 }), 'Pause ad blocking for 1 minute');
  assert.equal(pihole.actions.pause.describe({}), 'Pause ad blocking (until resumed)');
  assert.equal(qbittorrent.actions.pause.describe({}), 'Pause all torrents');
  assert.deepEqual(actionList(pihole).map((a) => a.id), ['pause', 'resume']);
  assert.equal(actionList(pihole)[0].params[0].name, 'minutes');
});

test('action declarations are checked', () => {
  assert.doesNotThrow(() => checkActions(pauseResume({ what: 'x', pause() {}, resume() {} })));
  assert.throws(() => checkActions({ 'Bad Id': { label: 'x', describe() {}, run() {} } }), /bad action id/);
  assert.throws(() => checkActions({ go: { label: 'x' } }), /needs label, describe and run/);
});

test('pi-hole: POST /api/dns/blocking with a timer in seconds, signed in', async () => {
  const http = fakeHttp({
    'POST /api/auth': { data: { session: { valid: true, sid: 'SID1' } } },
    'POST /api/dns/blocking': ({ body }) => ({ data: { blocking: body.blocking ? 'enabled' : 'disabled', timer: body.timer } }),
  });
  const c = ctx(http, { url: 'http://pi.lan' }, { password: 'pw-actions' });
  assert.equal(await pihole.actions.pause.run(c, { minutes: 5 }), 'Paused ad blocking for 5 minutes.');
  const call = http.calls.find((x) => x.url.endsWith('/api/dns/blocking'));
  assert.deepEqual(call.body, { blocking: false, timer: 300 });
  assert.equal(call.auth.value, 'SID1');
  await pihole.actions.resume.run(c, {});
  assert.deepEqual(http.calls.at(-1).body, { blocking: true, timer: null });
});

test('adguard: POST /control/protection, duration in milliseconds', async () => {
  const http = fakeHttp({ 'POST /control/protection': { data: 'OK' } });
  const c = ctx(http, { url: 'http://ag.lan:3000', username: 'me' }, { password: 'pw' });
  await adguard.actions.pause.run(c, { minutes: 10 });
  assert.deepEqual(http.calls[0].body, { enabled: false, duration: 600000 });
  assert.deepEqual(http.calls[0].auth, { type: 'basic', user: 'me', pass: 'pw' });
  await adguard.actions.resume.run(c, {});
  assert.deepEqual(http.calls[1].body, { enabled: true });
});

test('qbittorrent: v5 stop/start, falling back to v4 pause/resume', async () => {
  const v5 = fakeHttp({ 'POST /api/v2/auth/login': { data: 'Ok.' }, 'POST /api/v2/torrents/stop': { data: '' }, 'POST /api/v2/torrents/start': { data: '' } });
  const c5 = ctx(v5, { url: 'http://qb.lan:8080', username: 'admin' }, { password: 'x' });
  await qbittorrent.actions.pause.run(c5, {});
  assert.equal(v5.calls.at(-1).url, 'http://qb.lan:8080/api/v2/torrents/stop');
  assert.equal(v5.calls.at(-1).body.get('hashes'), 'all');
  await qbittorrent.actions.resume.run(c5, {});
  assert.equal(v5.calls.at(-1).url, 'http://qb.lan:8080/api/v2/torrents/start');

  const v4 = fakeHttp({ 'POST /api/v2/auth/login': { data: 'Ok.' }, 'POST /api/v2/torrents/pause': { data: '' } });
  await qbittorrent.actions.pause.run(ctx(v4, { url: 'http://qb.lan:8080', username: 'admin' }, { password: 'x' }), {});
  assert.deepEqual(v4.calls.map((x) => new URL(x.url).pathname), ['/api/v2/auth/login', '/api/v2/torrents/stop', '/api/v2/torrents/pause']);
});

test('transmission: torrent-stop / torrent-start for every torrent', async () => {
  const http = fakeHttp({ 'POST /transmission/rpc': ({ body }) => ({ data: { result: 'success', arguments: {}, tag: body.method } }) });
  await transmission.actions.pause.run(ctx(http, { url: 'http://tr.lan:9091' }), {});
  assert.deepEqual(http.calls[0].body, { method: 'torrent-stop', arguments: {} });
  await transmission.actions.resume.run(ctx(http, { url: 'http://tr.lan:9091' }), {});
  assert.equal(http.calls[1].body.method, 'torrent-start');
});

test('sabnzbd: pause, a timed pause through set_pause, resume', async () => {
  const http = fakeHttp({ 'GET /api': { data: '{"status":true}' } });
  const c = ctx(http, { url: 'http://sab.lan:8080' }, { apiKey: 'k' });
  await sabnzbd.actions.pause.run(c, {});
  assert.equal(http.calls[0].query.mode, 'pause');
  await sabnzbd.actions.pause.run(c, { minutes: 15 });
  assert.deepEqual([http.calls[1].query.mode, http.calls[1].query.name, http.calls[1].query.value], ['config', 'set_pause', '15']);
  await sabnzbd.actions.resume.run(c, {});
  assert.equal(http.calls[2].query.mode, 'resume');
  const denied = fakeHttp({ 'GET /api': { data: '{"status":false,"error":"API Key Incorrect"}' } });
  await assert.rejects(sabnzbd.actions.pause.run(ctx(denied, { url: 'http://sab.lan:8080' }, { apiKey: 'bad' }), {}), /check the API key/);
});

test('nzbget: pausedownload, then scheduleresume for a timed pause', async () => {
  const http = fakeHttp({ 'POST /jsonrpc': { data: { result: true } } });
  await nzbget.actions.pause.run(ctx(http, { url: 'http://nzb.lan:6789' }, { password: 'p' }), { minutes: 2 });
  assert.deepEqual(http.calls.map((x) => [x.body.method, x.body.params]), [['pausedownload', []], ['scheduleresume', [120]]]);
});

test('deluge: core.pause_session after signing in and connecting', async () => {
  const http = fakeHttp({ 'POST /json': ({ body }) => ({ data: { id: body.id, error: null, result: body.method === 'web.connected' ? true : body.method === 'auth.login' ? true : null } }) });
  await deluge.actions.pause.run(ctx(http, { url: 'http://deluge.lan:8112' }, { password: 'd' }), {});
  assert.deepEqual(http.calls.map((x) => x.body.method), ['auth.login', 'web.connected', 'core.pause_session']);
});

test('engine.act runs the action with the widget\'s login, refreshes it, and hides secrets in errors', async () => {
  const calls = [];
  const type = {
    id: 'thing', name: 'Thing', views: { a: 'A' }, sizes: ['small'], fetch: async () => ({ data: 1 }),
    actions: {
      go: { label: 'Go', describe: () => 'Go', run: async (c) => { calls.push(c.secrets.key); return 'Went.'; } },
      fail: { label: 'Fail', describe: () => 'Fail', run: async (c) => { const { WidgetError } = await import('../../lib/widgets/http.js'); throw new WidgetError(`bad key ${c.secrets.key}`); } },
    },
  };
  const widgets = [{ id: 'w1', type: 'thing', view: 'a', size: 'small', config: {}, secrets: { key: 'sekrit-123' } }];
  const engine = new WidgetEngine({ registry: new Map([['thing', type]]), getWidgets: () => widgets, getSettings: () => ({}), log: () => {} });
  assert.equal(await engine.act('w1', 'go', {}), 'Went.');
  assert.deepEqual(calls, ['sekrit-123']);
  await assert.rejects(engine.act('w1', 'fail', {}), (e) => !e.message.includes('sekrit-123'));
  await assert.rejects(engine.act('w1', 'nope', {}), /no such action/);
  await assert.rejects(engine.act('missing', 'go', {}), /no such action/);

  const demo = new WidgetEngine({ registry: new Map([['thing', type]]), getWidgets: () => [], getSettings: () => ({}), demo: true, log: () => {} });
  type.demo = () => 1;
  assert.match(await demo.act('demo-thing', 'go', {}), /demo mode/i);
  assert.deepEqual(calls, ['sekrit-123'], 'demo mode changes nothing');
});
