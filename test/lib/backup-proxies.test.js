import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaults } from '../../lib/store.js';
import { createBackup, restoreBackup, cleanNotes } from '../../lib/backup.js';
import { parseTraefikRule, discoverTraefik, discoverNpm, ingressApps, mergeProxied, backendOf } from '../../lib/providers/proxies.js';
import { targetsOf } from '../../lib/providers/docker.js';
import clock from '../../lib/widgets/types/clock.js';
import customApi from '../../lib/widgets/types/custom-api.js';
import { fakeHttp } from '../helpers/fake-http.js';

const getType = (id) => ({ clock, 'custom-api': customApi })[id];

function sample() {
  const s = defaults();
  s.admin = { hash: 'HASH' };
  s.settings.title = 'Lab';
  s.settings.truenas = { enabled: true, host: 'nas', apiKey: 'TNKEY', verifyTls: true };
  s.apps = [{ id: 'manual:1', title: 'Router', url: 'http://192.168.1.1', group: 'Net', icon: '', description: '', order: 100, hidden: false }];
  s.overrides = { 'docker:plex': { title: 'Movies' } };
  s.widgets = [
    { id: 'w1', type: 'custom-api', view: 'values', title: 'API', size: 'small', order: 0, interval: 60, verifyTls: true, page: 'media',
      config: { url: 'http://api', method: 'GET', headers: [{ name: 'X-Key' }], values: [] }, options: {}, secrets: { headers: { 'X-Key': 'HDR' } }, badgeApp: '' },
    { id: 'w2', type: 'gone', view: 'x', title: 'Old', size: 'small', config: {}, secrets: {} },
  ];
  s.bookmarks = [{ id: 'b1', name: 'Docs', page: '', order: 0, links: [{ title: 'MDN', url: 'https://developer.mozilla.org', icon: '' }] }];
  s.notes = { w1: { text: 'hi', items: [] } };
  return s;
}

test('backup without secrets strips them and never includes the admin password', () => {
  const b = createBackup(sample());
  const json = JSON.stringify(b);
  assert.equal(b.kind, 'butler-backup');
  assert.ok(!json.includes('TNKEY') && !json.includes('HDR') && !json.includes('HASH'));
  assert.ok(JSON.stringify(createBackup(sample(), { includeSecrets: true })).includes('TNKEY'));
});

test('restore keeps this server\'s secrets when the backup has none, and the admin password', () => {
  const current = sample();
  const backup = createBackup(current);
  backup.data.settings.title = 'Restored';
  const { state, warnings } = restoreBackup(current, backup, { getType });
  assert.equal(state.settings.title, 'Restored');
  assert.equal(state.settings.truenas.apiKey, 'TNKEY');
  assert.equal(state.widgets[0].secrets.headers['X-Key'], 'HDR');
  assert.equal(state.widgets[0].page, 'media');
  assert.deepEqual(state.admin, { hash: 'HASH' });
  assert.equal(state.apps[0].title, 'Router');
  assert.equal(state.bookmarks[0].links[0].title, 'MDN');
  assert.equal(state.notes.w1.text, 'hi');
  assert.match(warnings.join(), /gone widget is not available/);
});

test('restore into a fresh server with a secrets backup; bad files are refused', () => {
  const fresh = defaults();
  const { state } = restoreBackup(fresh, createBackup(sample(), { includeSecrets: true }), { getType });
  assert.equal(state.settings.truenas.apiKey, 'TNKEY');
  assert.equal(state.widgets[0].secrets.headers['X-Key'], 'HDR');
  assert.equal(state.admin, null);
  assert.match(restoreBackup(fresh, { hello: 1 }, { getType }).errors[0], /not a Butler backup/);
  assert.equal(restoreBackup(fresh, { ...createBackup(sample()), kind: 'homefrost-backup' }, { getType }).errors.length, 0); // from before the rename
  assert.match(restoreBackup(fresh, { kind: 'butler-backup', version: 9, data: {} }, { getType }).errors[0], /newer/);
  const evil = createBackup(sample());
  evil.data.apps.push({ id: 'manual:2', title: 'x', url: 'javascript:alert(1)' });
  assert.equal(restoreBackup(fresh, evil, { getType }).state.apps.length, 1);
});

test('cleanNotes caps sizes and drops empty items', () => {
  const n = cleanNotes({ text: 'x'.repeat(30000), items: [{ text: ' a ', done: true }, { text: '' }, { id: '<bad>', text: 'b' }] });
  assert.equal(n.text.length, 20000);
  assert.deepEqual(n.items.map((i) => [i.text, i.done]), [['a', true], ['b', false]]);
  assert.match(n.items[1].id, /^[\w-]+$/);
});

test('traefik rules: hosts, path prefix, and junk ignored', () => {
  assert.deepEqual(parseTraefikRule('Host(`a.example.com`) || Host(`b.example.com`)'), { hosts: ['a.example.com', 'b.example.com'], path: '' });
  assert.deepEqual(parseTraefikRule('Host(`x.test`, `y.test`) && PathPrefix(`/app/`)'), { hosts: ['x.test', 'y.test'], path: '/app' });
  assert.deepEqual(parseTraefikRule('HostRegexp(`{sub:[a-z]+}.test`)'), { hosts: [], path: '' });
  assert.deepEqual(parseTraefikRule('Host(`bad host<script>`)').hosts, []);
});

test('traefik discovery: routers become https apps, internal and disabled ones skipped, entrypoint filter', async () => {
  const http = fakeHttp({ 'GET /api/http/routers': { data: [
    { name: 'jellyfin@docker', rule: 'Host(`jf.example.com`)', service: 'jellyfin', entryPoints: ['websecure'], tls: {}, status: 'enabled' },
    { name: 'dashboard@internal', rule: 'Host(`traefik.example.com`)', provider: 'internal' },
    { name: 'off@file', rule: 'Host(`off.example.com`)', status: 'disabled' },
    { name: 'plain@file', rule: 'Host(`plain.lan`)', entryPoints: ['web'] },
  ] } });
  const apps = await discoverTraefik({ url: 'http://traefik:8080' }, { http });
  assert.deepEqual(apps.map((a) => a.url), ['https://jf.example.com', 'http://plain.lan']);
  assert.ok(apps[0].iconCandidates.includes('jellyfin'));
  assert.equal(apps[0].group, 'Media');
  const only = await discoverTraefik({ url: 'http://traefik:8080', entrypoints: 'websecure' }, { http });
  assert.equal(only.length, 1);
});

test('nginx proxy manager: logs in, lists enabled hosts with TLS when a certificate is set', async () => {
  const http = fakeHttp({
    'POST /api/tokens': ({ body }) => ({ data: body.identity === 'a@b' && body.secret === 'pw' ? { token: 'T' } : {} }),
    'GET /api/nginx/proxy-hosts': ({ auth }) => ({ data: auth?.token === 'T' ? [
      { id: 1, domain_names: ['photos.example.com'], forward_host: 'immich', certificate_id: 3, enabled: 1 },
      { id: 2, domain_names: ['*.wild.com'], enabled: 1 },
      { id: 3, domain_names: ['off.example.com'], enabled: 0 },
    ] : null }),
  });
  const apps = await discoverNpm({ url: 'http://npm:81', email: 'a@b', password: 'pw' }, { http });
  assert.deepEqual(apps.map((a) => [a.id, a.url]), [['npm:1', 'https://photos.example.com']]);
  assert.ok(apps[0].iconCandidates.includes('immich'));
  await assert.rejects(discoverNpm({ url: 'http://npm:81', email: 'a@b', password: 'no' }, { http }), /did not accept/);
});

test('kubernetes ingresses: annotations, TLS hosts, hidden ones', () => {
  const apps = ingressApps([
    { metadata: { name: 'grafana', namespace: 'mon', annotations: { 'butler.io/group': 'Monitoring', 'gethomepage.dev/description': 'Dashboards' } },
      spec: { rules: [{ host: 'grafana.example.com', http: { paths: [{ path: '/' }] } }], tls: [{ hosts: ['grafana.example.com'] }] } },
    { metadata: { name: 'secret', annotations: { 'homefrost.io/hide': 'true' } }, spec: { rules: [{ host: 's.example.com' }] } },
    { metadata: { name: 'nohost' }, spec: { rules: [{}] } },
  ]);
  assert.deepEqual(apps.map((a) => [a.id, a.url, a.group, a.description]), [['k8s:mon/grafana', 'https://grafana.example.com', 'Monitoring', 'Dashboards']]);
});

test('mergeProxied: matching container apps take the proxy address; others become their own tiles', () => {
  const docker = [
    { id: 'docker:jellyfin', url: 'http://{host}:8096', iconCandidates: ['jellyfin'] },
    { id: 'docker:labelled', url: 'https://mine.example.com', labelUrl: true, iconCandidates: ['grafana'] },
  ];
  const extra = mergeProxied(docker, [
    { id: 'traefik:jf', source: 'traefik', url: 'https://jf.example.com', iconCandidates: ['jellyfin', 'jf'] },
    { id: 'npm:1', url: 'https://jf.example.com', iconCandidates: ['jf'] },
    { id: 'traefik:graf', url: 'https://grafana.example.com', iconCandidates: ['grafana'] },
  ]);
  assert.equal(docker[0].url, 'https://jf.example.com');
  assert.equal(docker[0].proxiedBy, 'traefik');
  assert.equal(docker[1].url, 'https://mine.example.com');
  assert.deepEqual(extra.map((a) => a.id), ['traefik:graf']);
});

test('backendOf: host:port from a URL or a host and a port', () => {
  assert.equal(backendOf('http://172.18.0.5:8096'), '172.18.0.5:8096');
  assert.equal(backendOf('https://Jellyfin'), 'jellyfin:443');
  assert.equal(backendOf('Immich', 2283), 'immich:2283');
  assert.equal(backendOf('bad host', 80), '');
  assert.equal(backendOf('not a url'), '');
});

test('targetsOf: container IPs, names and compose service with the inside port; published ports', () => {
  const t = targetsOf([{
    Names: ['/ix-jellyfin-jellyfin-1'], Labels: { 'com.docker.compose.service': 'jellyfin' },
    NetworkSettings: { Networks: { ix: { IPAddress: '172.16.5.2' } } },
    Ports: [{ Type: 'tcp', PrivatePort: 8096, PublicPort: 30013, IP: '0.0.0.0' }, { Type: 'tcp', PrivatePort: 9000, PublicPort: 9000, IP: '127.0.0.1' }, { Type: 'udp', PrivatePort: 7359 }],
  }]);
  assert.ok(t.addrs.includes('172.16.5.2:8096'));
  assert.ok(t.addrs.includes('ix-jellyfin-jellyfin-1:8096'));
  assert.ok(t.addrs.includes('jellyfin:8096'));
  assert.ok(!t.addrs.some((a) => a.endsWith(':7359')));
  assert.deepEqual(t.ports, [30013]);
});

test('traefik discovery: each router knows where its service sends traffic', async () => {
  const http = fakeHttp({
    'GET /api/http/routers': { data: [{ name: 'media@file', rule: 'Host(`tv.example.com`)', service: 'tv', tls: {} }] },
    'GET /api/http/services': { data: [{ name: 'tv@file', loadBalancer: { servers: [{ url: 'http://192.168.1.202:30013' }] } }] },
  });
  const [a] = await discoverTraefik({ url: 'http://traefik:8080' }, { http });
  assert.deepEqual(a.backends, ['192.168.1.202:30013']);
});

test('mergeProxied: matched by forwarded address or published port when the names differ', () => {
  const docker = [
    { id: 'docker:ix-jellyfin', url: 'http://{host}:30013', iconCandidates: ['ix-jellyfin'], targets: { addrs: ['172.16.5.2:8096'], ports: [30013] } },
    { id: 'docker:ix-immich', url: 'http://{host}:30041', iconCandidates: ['ix-immich'], targets: { addrs: ['immich-server:2283'], ports: [30041] } },
    { id: 'docker:web1', url: 'http://{host}:8080', iconCandidates: ['web1'], targets: { addrs: [], ports: [8080] } },
  ];
  const extra = mergeProxied(docker, [
    { id: 'traefik:tv', source: 'traefik', url: 'https://tv.example.com', iconCandidates: ['tv'], backends: ['192.168.1.202:30013'] },
    { id: 'npm:7', source: 'npm', url: 'https://photos.example.com', iconCandidates: ['photos'], backends: ['immich-server:2283'] },
    { id: 'traefik:other', source: 'traefik', url: 'https://other.example.com', iconCandidates: ['other'], backends: ['192.168.1.50:8080'] },
  ]);
  assert.equal(docker[0].url, 'https://tv.example.com');
  assert.equal(docker[1].url, 'https://photos.example.com');
  assert.equal(docker[2].url, 'http://{host}:8080', 'a common port alone is not enough');
  assert.deepEqual(extra.map((a) => a.id), ['traefik:other']);
});

test('mergeProxied: an address match wins over a name match on another site', () => {
  const docker = [{ id: 'docker:sonarr', url: 'http://{host}:8989', iconCandidates: ['sonarr'], targets: { addrs: ['sonarr:8989'], ports: [8989] } }];
  const extra = mergeProxied(docker, [
    { id: 'traefik:sonarr-old', source: 'traefik', url: 'https://sonarr-old.example.com', iconCandidates: ['sonarr'], backends: ['10.0.0.9:8989'] },
    { id: 'traefik:shows', source: 'traefik', url: 'https://shows.example.com', iconCandidates: ['shows'], backends: ['sonarr:8989'] },
  ]);
  assert.equal(docker[0].url, 'https://shows.example.com');
  assert.deepEqual(extra.map((a) => a.id), ['traefik:sonarr-old']);
});

test('restore gives odd or duplicate ids fresh ones', () => {
  const b = createBackup(sample());
  b.data.widgets[0].id = '../../evil id';
  b.data.widgets.push({ ...b.data.widgets[0] });
  b.data.bookmarks[0].id = '<b>';
  const { state } = restoreBackup(defaults(), b, { getType });
  assert.match(state.widgets[0].id, /^[\w-]{1,80}$/);
  assert.match(state.bookmarks[0].id, /^[\w-]{1,80}$/);
  assert.equal(new Set(state.widgets.map((w) => w.id)).size, state.widgets.length);
});
