import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaults, normalize } from '../../lib/store.js';
import { applySettings, adminView, publicView, cleanPages } from '../../lib/settings.js';

const base = () => defaults().settings;

test('pages: ids from names, unique, groups trimmed; start page must exist', () => {
  const errors = [];
  const pages = cleanPages([{ name: 'Home', groups: ['Media ', ''] }, { name: 'Home' }, { name: '' }, { id: 'BAD ID', name: 'Net' }], errors);
  assert.deepEqual(pages.map((p) => p.id), ['home', 'home-2', 'net']);
  assert.deepEqual(pages[0].groups, ['Media']);
  assert.deepEqual(errors, ['Every page needs a name']);
  const { settings } = applySettings(base(), { pages: [{ name: 'A' }, { name: 'B' }], startPage: 'b' });
  assert.equal(settings.startPage, 'b');
  assert.equal(applySettings(settings, { pages: [{ name: 'A' }] }).settings.startPage, '');
});

test('accent, custom CSS and search are validated', () => {
  assert.equal(applySettings(base(), { accent: '#BF5AF2' }).settings.accent, '#bf5af2');
  assert.match(applySettings(base(), { accent: 'red' }).errors[0], /Accent/);
  assert.match(applySettings(base(), { customCss: '</style><script>' }).errors[0], /style/);
  assert.match(applySettings(base(), { customCss: '@import url(x)' }).errors[0], /@import/);
  assert.match(applySettings(base(), { customCss: 'x'.repeat(20001) }).errors[0], /at most/);
  assert.match(applySettings(base(), { search: { engine: 'custom', customUrl: 'https://s.test/?q=' } }).errors[0], /%s/);
  const ok = applySettings(base(), { search: { engine: 'custom', customUrl: 'https://s.test/?q=%s', suggestions: true } }).settings;
  assert.deepEqual(publicView(ok).search, { engine: 'custom', name: 'Custom', url: 'https://s.test/?q=%s', suggestions: false });
  assert.equal(publicView(applySettings(base(), { search: { engine: 'nope' } }).settings).search.engine, 'duckduckgo');
});

test('secrets are write-only: empty keeps, clear removes, never in the admin view', () => {
  let s = applySettings(base(), { traefik: { url: 'http://traefik:8080/', password: 'p1' }, oidc: { issuer: 'https://id.test', clientId: 'c', clientSecret: 'S' } }).settings;
  assert.equal(s.traefik.url, 'http://traefik:8080');
  s = applySettings(s, { traefik: { password: '' }, oidc: { clientSecret: '' } }).settings;
  assert.equal(s.traefik.password, 'p1');
  assert.equal(s.oidc.clientSecret, 'S');
  const view = JSON.stringify(adminView(s));
  assert.ok(!view.includes('p1') && !view.includes('"S"'));
  assert.equal(adminView(s).traefik.passwordSet, true);
  s = applySettings(s, { traefik: { clearPassword: true } }).settings;
  assert.equal(s.traefik.password, '');
});

test('service URLs reject credentials and {host}; SSO and header auth need their essentials', () => {
  assert.match(applySettings(base(), { npm: { url: 'http://u:p@npm:81' } }).errors[0], /username and password/);
  assert.match(applySettings(base(), { kubernetes: { apiUrl: 'http://{host}:6443' } }).errors[0], /http/);
  assert.match(applySettings(base(), { oidc: { enabled: true } }).errors[0], /issuer URL and a client ID/);
  assert.match(applySettings(base(), { headerAuth: { enabled: true, allowedUsers: [] } }).errors[0], /at least one user/);
  assert.match(applySettings(base(), { headerAuth: { header: 'Bad Header' } }).errors[0], /Header name/);
  assert.deepEqual(applySettings(base(), { headerAuth: { enabled: true, allowedUsers: 'alice\nbob' } }).settings.headerAuth.allowedUsers, ['alice', 'bob']);
  assert.equal(applySettings(base(), { docker: { endpoint: 'unix:///run/podman/podman.sock' } }).settings.docker.endpoint, '/run/podman/podman.sock');
});

test('normalize fills new sections into an old settings file', () => {
  const s = normalize({ settings: { title: 'Old', docker: { enabled: false } }, apps: [] });
  assert.equal(s.settings.title, 'Old');
  assert.equal(s.settings.docker.enabled, false);
  assert.equal(s.settings.search.engine, 'duckduckgo');
  assert.deepEqual(s.bookmarks, []);
  assert.deepEqual(s.notes, {});
  assert.deepEqual(s.settings.pages, []);
});

test('navbar position and page icons: chosen, guessed from the name, or rejected', async () => {
  const { guessPageIcon } = await import('../../lib/settings.js');
  const s = applySettings(base(), { navPosition: 'side', pages: [{ name: 'Media' }, { name: 'Lab', icon: 'gamepad' }, { name: 'Odd', icon: '<svg>' }] }).settings;
  assert.equal(s.navPosition, 'side');
  assert.deepEqual(s.pages.map((p) => p.icon), ['film', 'gamepad', 'grid']);
  assert.equal(applySettings(base(), { navPosition: 'floating' }).settings.navPosition, 'bottom');
  assert.equal(publicView(s).navPosition, 'side');
  assert.equal(publicView(s).pages[1].icon, 'gamepad');
  assert.deepEqual(['Home & IoT', 'Downloads', 'Monitoring', 'Photos'].map(guessPageIcon), ['house', 'download', 'activity', 'image']);
});

test('group widths and page width are checked', async () => {
  const { applySettings, cleanGroupSizes } = await import('../../lib/settings.js');
  const { defaults } = await import('../../lib/store.js');
  assert.deepEqual(cleanGroupSizes({ Media: 3, Tools: 6, Bad: 13, Zero: 0, x: 'a', ' Net ': 2 }), { media: 3, tools: 6, net: 2 });
  const { settings } = applySettings(defaults().settings, { pageWidth: 'wide', groupSizes: { Media: 4 } });
  assert.equal(settings.pageWidth, 'wide');
  assert.deepEqual(settings.groupSizes, { media: 4 });
  assert.equal(applySettings(defaults().settings, { pageWidth: 'huge' }).settings.pageWidth, 'standard');
});
