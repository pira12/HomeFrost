// Beszel, Actual (actual-http-api), Ollama, Open WebUI, Glances, Tautulli, Speedtest Tracker, Paperless-ngx,
// Audiobookshelf, Frigate and Portainer. Response shapes follow each project's API documentation.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeHttp } from '../helpers/fake-http.js';
import { checkType } from '../../lib/widgets/registry.js';
import beszel from '../../lib/widgets/types/beszel.js';
import actual from '../../lib/widgets/types/actual.js';
import ollama from '../../lib/widgets/types/ollama.js';
import openWebui from '../../lib/widgets/types/open-webui.js';
import glances from '../../lib/widgets/types/glances.js';
import tautulli from '../../lib/widgets/types/tautulli.js';
import speedtest from '../../lib/widgets/types/speedtest-tracker.js';
import paperless from '../../lib/widgets/types/paperless.js';
import abs from '../../lib/widgets/types/audiobookshelf.js';
import frigate from '../../lib/widgets/types/frigate.js';
import portainer from '../../lib/widgets/types/portainer.js';

const types = [beszel, actual, ollama, openWebui, glances, tautulli, speedtest, paperless, abs, frigate, portainer];
const image = (url) => `img:${url}`;
const run = (type, view, routes, config = {}, secrets = {}) => {
  const http = fakeHttp(routes);
  return type.fetch({ view, config: { url: 'http://svc', ...config }, secrets, http, image }).then((r) => ({ ...r, calls: http.calls }));
};

test('new types pass the registry checks and have demo data for every view', () => {
  for (const t of types) {
    checkType(t, t.id);
    for (const v of Object.keys(t.views)) assert.ok(t.demo(v), `${t.id} ${v}`);
  }
});

test('beszel: logs in, lists systems, counts down ones', async () => {
  const routes = {
    'POST /api/collections/users/auth-with-password': ({ body }) => ({ data: body.identity === 'me@x' && body.password === 'pw' ? { token: 'TOK' } : {} }),
    'GET /api/collections/systems/records': ({ headers }) => ({ data: headers.authorization === 'TOK' ? { items: [
      { name: 'nas', status: 'up', host: '10.0.0.2', info: { cpu: 12.5, mp: 61.2, dp: 72.4, u: 86400, b: 1.2, v: '0.12.1' } },
      { name: 'old', status: 'down', info: {} },
    ] } : null }),
  };
  const r = await run(beszel, 'systems', routes, { email: 'me@x' }, { password: 'pw' });
  assert.equal(r.badge, 1);
  assert.deepEqual([r.data.up, r.data.down, r.data.total], [1, 1, 2]);
  assert.equal(r.data.systems[0].cpu, 12.5);
  const d = await run(beszel, 'details', routes, { email: 'me@x', system: 'NAS' }, { password: 'pw' });
  assert.equal(d.data.system.name, 'nas');
  await assert.rejects(run(beszel, 'systems', routes, { email: 'me@x' }, { password: 'bad' }), /did not accept/);
});

test('actual: balances per open account in cents, month summary', async () => {
  const routes = {
    'GET /v1/budgets/sync-1/accounts': ({ headers }) => ({ data: headers['x-api-key'] === 'K' ? { data: [
      { id: 'a1', name: 'Checking', offbudget: false, closed: false },
      { id: 'a2', name: 'Pension', offbudget: true, closed: false },
      { id: 'a3', name: 'Old', offbudget: false, closed: true },
    ] } : null }),
    'GET /v1/budgets/sync-1/accounts/a1/balance': { data: { data: 123456 } },
    'GET /v1/budgets/sync-1/accounts/a2/balance': { data: { data: 900000 } },
  };
  const r = await run(actual, 'accounts', routes, { syncId: 'sync-1', currency: 'eur' }, { apiKey: 'K' });
  assert.equal(r.data.currency, 'EUR');
  assert.equal(r.data.accounts.length, 2);
  assert.equal(r.data.total, 123456); // off-budget accounts are not in the total
  const m = new Date();
  const month = `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}`;
  const mr = await run(actual, 'month', { [`GET /v1/budgets/sync-1/months/${month}`]: { data: { data: { totalIncome: 400000, totalSpent: -250000, totalBudgeted: 300000, toBudget: 1000 } } } }, { syncId: 'sync-1' }, { apiKey: 'K', budgetPassword: 'BP' });
  assert.equal(mr.data.spent, -250000);
  assert.equal(mr.calls[0].headers['budget-encryption-password'], 'BP');
  assert.deepEqual(actual.validate({ currency: 'euro' }), ['Currency must be a three-letter code like EUR']);
});

test('ollama: running models and installed models', async () => {
  const routes = {
    'GET /api/ps': { data: { models: [{ name: 'llama3.2:3b', size: 3.4e9, size_vram: 3.4e9, expires_at: '2026-11-28T10:00:00Z', details: { parameter_size: '3.2B' } }] } },
    'GET /api/tags': { data: { models: [{ name: 'llama3.2:3b', size: 2e9, details: { parameter_size: '3.2B', quantization_level: 'Q4_K_M' } }, { name: 'gemma3:12b', size: 8e9, details: {} }] } },
    'GET /api/version': { data: { version: '0.9.6' } },
  };
  const r = await run(ollama, 'running', routes);
  assert.equal(r.badge, 1);
  assert.equal(r.data.version, '0.9.6');
  const m = await run(ollama, 'models', routes);
  assert.equal(m.data.total, 2);
  assert.equal(m.data.models[0].quant, 'Q4_K_M');
});

test('open-webui: models with a bearer token', async () => {
  const r = await run(openWebui, 'models', {
    'GET /api/models': ({ auth }) => ({ data: auth?.token === 'K' ? { data: [{ id: 'llama3', name: 'Llama 3', owned_by: 'ollama' }, { id: 'gpt' }] } : null }),
    'GET /api/version': { data: { version: '0.6.30' } },
  }, {}, { apiKey: 'K' });
  assert.equal(r.data.total, 2);
  assert.deepEqual(r.data.models[1], { name: 'gpt', owner: '' });
});

test('glances: overview, disks and sensors on API v4 or v3', async () => {
  const routes = (v) => ({
    [`GET /api/${v}/cpu`]: { data: { total: 14.6 } },
    [`GET /api/${v}/mem`]: { data: { percent: 47.3, used: 15e9, total: 32e9 } },
    [`GET /api/${v}/load`]: { data: { min1: 0.84, cpucore: 8 } },
    [`GET /api/${v}/uptime`]: { data: '12 days, 3:04:11' },
    [`GET /api/${v}/fs`]: { data: [{ mnt_point: '/', size: 100, used: 40, percent: 40 }, { mnt_point: '/empty', size: 0 }] },
    [`GET /api/${v}/sensors`]: { data: [{ label: 'Core 0', value: 49, type: 'temperature_core', warning: 80, critical: 100 }, { label: 'fan', value: 1200, type: 'fan_speed' }] },
  });
  const o = await run(glances, 'overview', routes(4));
  assert.deepEqual([o.data.cpu, o.data.mem, o.data.load, o.data.cores], [14.6, 47.3, 0.84, 8]);
  const d = await run(glances, 'disks', routes(3), { version: '3', username: 'u' }, { password: 'p' });
  assert.equal(d.data.disks.length, 1);
  assert.equal(d.calls[0].auth.type, 'basic');
  const s = await run(glances, 'sensors', routes(4));
  assert.deepEqual(s.data.sensors.map((x) => x.label), ['Core 0']);
});

test('tautulli: activity with streams, recently added, apikey in the query', async () => {
  const ok = (data) => ({ data: { response: { result: 'success', data } } });
  const routes = {
    'GET /api/v2': ({ url }) => {
      const cmd = new URL(url).searchParams.get('cmd');
      if (cmd === 'get_activity') return ok({ stream_count: '2', stream_count_direct_play: 1, stream_count_transcode: 1, total_bandwidth: 24300, sessions: [
        { grandparent_title: 'Severance', title: 'Goodbye', media_type: 'episode', parent_media_index: 3, media_index: 2, friendly_name: 'maya', player: 'TV', progress_percent: '41', state: 'playing', transcode_decision: 'direct play', grandparent_thumb: '/library/1/thumb' },
      ] });
      if (cmd === 'get_recently_added') return ok({ recently_added: [{ title: 'Dune', year: '2024', media_type: 'movie', added_at: '1700000000', thumb: '/t' }] });
      return { data: { response: { result: 'error', message: 'Invalid apikey' } } };
    },
  };
  const r = await run(tautulli, 'activity', routes, {}, { apiKey: 'K' });
  assert.equal(r.badge, 2);
  assert.equal(r.data.sessions[0].subtitle, 'S3E2 · Goodbye');
  assert.equal(r.data.sessions[0].progress, 0.41);
  assert.match(r.data.sessions[0].image, /^img:http:\/\/svc\/api\/v2\?cmd=pms_image_proxy/);
  assert.equal(r.calls[0].auth.name, 'apikey');
  const rec = await run(tautulli, 'recent', routes, {}, { apiKey: 'K' });
  assert.equal(rec.data.items[0].title, 'Dune');
});

test('speedtest tracker: v1 API in bits, legacy API in Mbit/s', async () => {
  const v1 = await run(speedtest, 'latest', { 'GET /api/v1/results/latest': { data: { data: { download_bits: 9e8, upload_bits: 4e8, ping: 7.8, created_at: '2026-11-28T08:00:00Z' } } } }, {}, { token: 'T' });
  assert.deepEqual([v1.data.download, v1.data.upload, v1.data.ping], [9e8, 4e8, 7.8]);
  const old = await run(speedtest, 'latest', { 'GET /api/speedtest/latest': { data: { data: { download: 900, upload: 400, ping: 8 } } } });
  assert.equal(old.data.download, 9e8);
  await assert.rejects(run(speedtest, 'latest', { 'GET /api/speedtest/latest': { data: { message: 'none' } } }), /unexpected/);
});

test('paperless: statistics and recent documents with a Token header', async () => {
  const routes = {
    'GET /api/statistics/': ({ headers }) => ({ data: headers.authorization === 'Token T' ? { documents_total: 1832, documents_inbox: 4, tag_count: 41, correspondent_count: 126 } : null }),
    'GET /api/documents/': { data: { results: [{ id: 7, title: 'Energy bill', added: '2026-11-27T10:00:00Z' }] } },
  };
  const r = await run(paperless, 'stats', routes, {}, { token: 'T' });
  assert.deepEqual([r.data.total, r.data.inbox, r.badge], [1832, 4, 4]);
  const d = await run(paperless, 'recent', routes, {}, { token: 'T' });
  assert.equal(d.data.docs[0].link, 'http://svc/documents/7/details');
});

test('audiobookshelf: library stats and open sessions', async () => {
  const routes = {
    'GET /api/users/online': { data: { usersOnline: [], openSessions: [{ displayTitle: 'Project Hail Mary', displayAuthor: 'Andy Weir', user: { username: 'maya' }, currentTime: 50, duration: 100 }] } },
    'GET /api/libraries': { data: { libraries: [{ id: 'l1', name: 'Books', mediaType: 'book' }] } },
    'GET /api/libraries/l1/stats': { data: { totalItems: 412, totalAuthors: 233, totalDuration: 4e6, totalSize: 6e11 } },
  };
  const l = await run(abs, 'libraries', routes, {}, { token: 'T' });
  assert.equal(l.data.libraries[0].items, 412);
  assert.equal(l.badge, 1);
  const s = await run(abs, 'listening', routes, {}, { token: 'T' });
  assert.equal(s.data.sessions[0].progress, 0.5);
});

test('frigate: cameras (new and old stats layout), events with thumbnails, optional login', async () => {
  const stats = { cameras: { front_door: { camera_fps: 5, detection_fps: 1.2, skipped_fps: 0 }, garden: { camera_fps: 0, detection_fps: 0 } }, detectors: { coral: { inference_speed: 8.4 } }, service: { version: '0.16.2', uptime: 100 } };
  let loggedIn = false;
  const routes = {
    'POST /api/login': ({ body }) => { loggedIn = body.user === 'u' && body.password === 'p'; return { data: '' }; },
    'GET /api/stats': { data: stats },
    'GET /api/events': { data: [{ id: 'e1', label: 'person', camera: 'front_door', start_time: 1700000000, data: { top_score: 0.87 } }] },
  };
  const r = await run(frigate, 'cameras', routes, { username: 'u' }, { password: 'p' });
  assert.ok(loggedIn);
  assert.equal(r.badge, 1);
  assert.equal(r.data.detectors[0].speed, 8.4);
  const old = await run(frigate, 'cameras', { 'GET /api/stats': { data: { front_door: { camera_fps: 5, detection_fps: 1 }, detectors: {} } } });
  assert.equal(old.data.cameras.length, 1);
  const ev = await run(frigate, 'events', routes);
  assert.equal(ev.data.events[0].image, 'img:http://svc/api/events/e1/thumbnail.jpg');
});

test('portainer: totals across environments from the latest snapshot', async () => {
  const routes = {
    'GET /api/endpoints': ({ auth }) => ({ data: auth?.value === 'K' ? [
      { Name: 'local', Status: 1, Snapshots: [{ RunningContainerCount: 28, StoppedContainerCount: 3, UnhealthyContainerCount: 1, StackCount: 9, DockerVersion: '28.4.0' }] },
      { Name: 'pi', Status: 2, Snapshots: [] },
    ] : null }),
  };
  const r = await run(portainer, 'environments', routes, {}, { apiKey: 'K' });
  assert.deepEqual([r.data.running, r.data.stopped, r.data.unhealthy, r.data.down, r.badge], [28, 3, 1, 1, 1]);
  assert.equal(r.data.envs[1].up, false);
  const o = await run(portainer, 'overview', routes, {}, { apiKey: 'K' });
  assert.equal(o.data.envs, undefined);
});
