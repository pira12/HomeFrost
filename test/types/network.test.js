// Fixtures follow the current official API docs:
//  AdGuard Home: https://github.com/AdguardTeam/AdGuardHome/blob/master/openapi/openapi.yaml (/control/stats, /control/status)
//  Pi-hole v6:   https://docs.pi-hole.net/api/auth/ and https://ftl.pi-hole.net/master/docs/ (/api/auth, /api/stats/summary, /api/dns/blocking, /api/stats/top_domains)
//  Gluetun:      https://github.com/qdm12/gluetun-wiki/blob/main/setup/advanced/control-server.md (/v1/vpn/status, /v1/publicip/ip, X-API-Key)
//  Traefik:      https://doc.traefik.io/traefik/reference/install-configuration/api-dashboard/ (/api/overview, /api/http/routers; shapes from the dashboard API)
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fakeHttp } from '../helpers/fake-http.js';
import adguard from '../../lib/widgets/types/adguard.js';
import pihole from '../../lib/widgets/types/pihole.js';
import gluetun from '../../lib/widgets/types/gluetun.js';
import traefik, { hosts } from '../../lib/widgets/types/traefik.js';

const fx = (p) => JSON.parse(readFileSync(new URL(`../fixtures/${p}`, import.meta.url), 'utf8'));
const run = (type, view, routes, config, secrets = {}) => type.fetch({ view, size: 'medium', config, secrets, options: {}, http: fakeHttp(routes) });
const denied = (type, view, config) => run(type, view, { 'GET /control/stats': { status: 401 }, 'GET /v1/vpn/status': { status: 401 }, 'GET /api/overview': { status: 401 }, 'POST /api/auth': { status: 401 } }, config, { password: 'pw' });

test('adguard overview + basic auth + subpath', async () => {
  const http = fakeHttp({ 'GET /ag/control/stats': { data: fx('adguard/stats.json') }, 'GET /ag/control/status': { data: fx('adguard/status.json') } });
  const r = await adguard.fetch({ view: 'overview', config: { url: 'http://h:3000/ag', username: 'u' }, secrets: { password: 'p' }, http });
  assert.equal(r.data.queries, 1000);
  assert.equal(r.data.blocked, 160);
  assert.equal(r.data.percent, 16);
  assert.equal(r.data.protection, true);
  assert.equal(r.badge, 16);
  assert.deepEqual(http.calls[0].auth, { type: 'basic', user: 'u', pass: 'p' });
});

test('adguard top', async () => {
  const r = await run(adguard, 'top', { 'GET /control/stats': { data: fx('adguard/stats.json') } }, { url: 'http://h' });
  assert.deepEqual(r.data.domains[0], { name: 'doubleclick.net', count: 90 });
});

test('adguard 401', async () => {
  await assert.rejects(denied(adguard, 'overview', { url: 'http://h', username: 'u' }), /Access denied/);
});

test('pihole overview reuses the sid and re-auths only on 401', async () => {
  let auths = 0;
  let stale = false;
  const sidOf = (a) => a && a.value;
  const routes = {
    'POST /api/auth': () => { auths++; const a = fx('pihole/auth.json'); a.session.sid = 'sid' + auths; return { data: a }; },
    'GET /api/stats/summary': ({ auth }) => (stale && sidOf(auth) === 'sid1' ? { status: 401 } : { data: fx('pihole/summary.json') }),
    'GET /api/dns/blocking': { data: fx('pihole/blocking.json') },
  };
  const http = fakeHttp(routes);
  const cfg = { url: 'http://pihole.test' };
  const go = () => pihole.fetch({ view: 'overview', config: cfg, secrets: { password: 'secret-1' }, http });
  const r = await go();
  assert.equal(r.data.queries, 2000);
  assert.equal(r.data.blocked, 400);
  assert.equal(r.data.percent, 20);
  assert.equal(r.data.protection, true);
  assert.equal(r.badge, 20);
  await go();
  assert.equal(auths, 1, 'second poll reuses the sid');
  assert.deepEqual(http.calls.find((c) => c.method === 'GET').auth, { type: 'header', name: 'X-FTL-SID', value: 'sid1' });
  stale = true;
  await go();
  assert.equal(auths, 2, 're-auth after 401');
});

test('pihole: a late 401 from the old sid reuses the newer session instead of dropping it', async () => {
  let auths = 0;
  let stale = false;
  const sidOf = (a) => a && a.value;
  const http = fakeHttp({
    'POST /api/auth': () => { auths++; const a = fx('pihole/auth.json'); a.session.sid = 'sid' + auths; return { data: a }; },
    'GET /api/stats/summary': ({ auth }) => (stale && sidOf(auth) === 'sid1' ? { status: 401 } : { data: fx('pihole/summary.json') }),
    // the old sid's 401 for this request arrives after the other request already logged in again
    'GET /api/dns/blocking': async ({ auth }) => {
      if (stale && sidOf(auth) === 'sid1') { await new Promise((r) => setTimeout(r, 20)); return { status: 401 }; }
      return { data: fx('pihole/blocking.json') };
    },
  });
  const go = () => pihole.fetch({ view: 'overview', config: { url: 'http://pihole-race.test' }, secrets: { password: 'secret-race' }, http });
  await go();
  stale = true;
  const r = await go();
  assert.equal(r.data.protection, true);
  assert.equal(auths, 2, 'one re-login, shared by both requests');
  await go();
  assert.equal(auths, 2, 'the newer sid stays cached');
});

test('pihole top, and invalid password', async () => {
  const http = fakeHttp({
    'POST /api/auth': { data: fx('pihole/auth.json') },
    'GET /api/stats/summary': { data: fx('pihole/summary.json') },
    'GET /api/stats/top_domains': { data: fx('pihole/top_domains.json') },
  });
  const r = await pihole.fetch({ view: 'top', config: { url: 'http://pihole2.test' }, secrets: { password: 'x' }, http });
  assert.deepEqual(r.data.domains[0], { name: 'ads.example.com', count: 120 });
  assert.equal(http.calls.find((c) => c.url.includes('top_domains')).query.blocked, 'true');
  const bad = fakeHttp({ 'POST /api/auth': { data: { session: { valid: false, sid: null } } } });
  await assert.rejects(pihole.fetch({ view: 'overview', config: { url: 'http://pihole3.test' }, secrets: { password: 'y' }, http: bad }), /Access denied/);
});

test('pihole 401', async () => {
  await assert.rejects(denied(pihole, 'overview', { url: 'http://pihole4.test' }), /Access denied/);
});

test('gluetun status with api key', async () => {
  const http = fakeHttp({ 'GET /v1/vpn/status': { data: fx('gluetun/status.json') }, 'GET /v1/publicip/ip': { data: fx('gluetun/ip.json') } });
  const r = await gluetun.fetch({ view: 'status', config: { url: 'http://g:8000' }, secrets: { apiKey: 'k' }, http });
  assert.equal(r.data.connected, true);
  assert.equal(r.data.ip, '185.1.2.3');
  assert.equal(r.data.city, 'Amsterdam');
  assert.equal(r.badge, null);
  assert.deepEqual(http.calls[0].auth, { type: 'header', name: 'X-API-Key', value: 'k' });
});

test('gluetun stopped: no ip is fine, badge 1', async () => {
  const r = await run(gluetun, 'status', { 'GET /v1/vpn/status': { data: { status: 'stopped' } } }, { url: 'http://g' });
  assert.equal(r.data.connected, false);
  assert.equal(r.data.state, 'error');
  assert.equal(r.badge, 1);
});

test('gluetun 401', async () => {
  await assert.rejects(denied(gluetun, 'status', { url: 'http://g' }), /Access denied/);
});

test('traefik overview', async () => {
  const r = await run(traefik, 'overview', { 'GET /api/overview': { data: fx('traefik/overview.json') } }, { url: 'http://t:8080' });
  assert.deepEqual(r.data.routers, { total: 10, warnings: 1, errors: 2 });
  assert.equal(r.data.services.total, 9);
  assert.equal(r.badge, 2);
});

test('traefik routers sorted, hostnames parsed', async () => {
  const http = fakeHttp({ 'GET /api/overview': { data: fx('traefik/overview.json') }, 'GET /api/http/routers': { data: fx('traefik/routers.json') } });
  const r = await traefik.fetch({ view: 'routers', config: { url: 'http://t', username: 'u' }, secrets: { password: 'p' }, http });
  assert.deepEqual(r.data.routers.map((x) => [x.name, x.host, x.status]), [['wiki', 'wiki.home.lan', 'warning'], ['x', null, 'disabled'], ['jellyfin', 'jellyfin.home.lan', 'enabled']]);
  assert.deepEqual(hosts('Host(`a.b`) || Host(`c.d`)'), ['a.b', 'c.d']);
  assert.equal(http.calls[1].query.per_page, '100');
});

test('traefik 401', async () => {
  await assert.rejects(denied(traefik, 'overview', { url: 'http://t' }), /Access denied/);
});

test('demo data for every view', () => {
  for (const t of [adguard, pihole, gluetun, traefik]) for (const v of Object.keys(t.views)) assert.ok(t.demo(v, 'medium'));
});
