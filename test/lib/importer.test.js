// Importing another dashboard (Homepage, Dashy, Heimdall, Homarr), and the YAML reader under it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseYaml } from '../../lib/yaml.js';
import { readDashboard, cleanUrl, iconOf } from '../../lib/importer.js';

test('yaml: mappings, sequences, quoting, flow lists, comments and block text', () => {
  const doc = parseYaml(`---
# comment
a: 1
b: "two # not a comment"
c: 'it''s'
d: [x, "y, z"]
e:
- one
- two: 2
  three: true
f: |
  line 1
  line 2
g: ~
url: http://host:8080/path#frag
`);
  assert.deepEqual(doc, { a: 1, b: 'two # not a comment', c: "it's", d: ['x', 'y, z'], e: ['one', { two: 2, three: true }], f: 'line 1\nline 2', g: null, url: 'http://host:8080/path#frag' });
  assert.throws(() => parseYaml('a:\n\tb: 1'), /tabs/);
  assert.equal(Object.getPrototypeOf(parseYaml('__proto__:\n  polluted: 1')), Object.prototype);
  assert.equal({}.polluted, undefined);
});

const HOMEPAGE = `
- Media:
    - Plex:
        icon: plex.png
        href: http://plex.local:32400/web
        description: Movies & TV
        widget:
          type: plex
          url: http://plex:32400
          key: SECRET-PLEX-TOKEN
    - Sonarr:
        href: http://user:pass@sonarr:8989/?apikey=zzz&view=1
        icon: mdi-television
- Network:
    - Inner:
        - Router:
            href: http://192.168.1.1
    - Broken:
        href: javascript:alert(1)
`;
const BOOKMARKS = `
- Developer:
    - Github:
        - abbr: GH
          href: https://github.com/
`;

test('homepage: groups, icons, cleaned addresses, widget hints, bookmarks; no keys come across', () => {
  const r = readDashboard('homepage', { main: HOMEPAGE, bookmarks: BOOKMARKS }, { existing: ['http://192.168.1.1/'] });
  assert.equal(r.source, 'Homepage');
  assert.deepEqual(r.groups.map((g) => [g.name, g.apps.map((a) => a.title)]), [['Media', ['Plex', 'Sonarr']]]);
  const [plex, sonarr] = r.groups[0].apps;
  assert.deepEqual(plex, { title: 'Plex', url: 'http://plex.local:32400/web', icon: 'plex', description: 'Movies & TV' });
  assert.equal(sonarr.url, 'http://sonarr:8989/?view=1');
  assert.equal(sonarr.icon, '');
  assert.equal(r.cleaned, 1);
  assert.deepEqual(r.widgets, [{ app: 'Plex', widget: 'Plex' }]);
  assert.deepEqual(r.bookmarks, [{ name: 'Developer', links: [{ title: 'Github', url: 'https://github.com/', icon: '' }] }]);
  assert.ok(r.skipped.some((s) => s.what === 'Router in Inner' && /already/.test(s.why)));
  assert.ok(r.skipped.some((s) => s.what === 'Broken in Network'));
  assert.ok(!JSON.stringify(r).includes('SECRET-PLEX-TOKEN'));
  assert.ok(!JSON.stringify(r).includes('zzz'));
});

test('dashy: sections and sub-items, hl- icons', () => {
  const r = readDashboard('dashy', { main: `pageInfo:
  title: Home
sections:
- name: Media
  items:
  - title: Jellyfin
    url: https://jf.example.com
    icon: hl-jellyfin
    subItems:
    - title: Admin
      url: https://jf.example.com/admin
  widgets:
  - type: clock
` });
  assert.deepEqual(r.groups[0].apps.map((a) => [a.title, a.icon]), [['Jellyfin', 'jellyfin'], ['Admin', '']]);
  assert.ok(r.skipped.some((s) => /clock widget/.test(s.what)));
});

test('heimdall and homarr: JSON exports', () => {
  const h = readDashboard('heimdall', { main: JSON.stringify([{ title: 'Grafana', url: 'https://g.example.com', description: 'Charts', tags: ['Monitoring'] }, { url: 'x' }]) });
  assert.deepEqual(h.groups, [{ name: 'Monitoring', apps: [{ title: 'Grafana', url: 'https://g.example.com', icon: '', description: 'Charts' }] }]);
  const m = readDashboard('homarr', { main: JSON.stringify({
    categories: [{ id: 'c1', name: 'Media' }],
    apps: [{ name: 'Radarr', url: 'http://radarr:7878', behaviour: { externalUrl: 'https://radarr.example.com' }, appearance: { iconUrl: 'https://cdn.example.com/radarr.png' }, area: { type: 'category', properties: { id: 'c1' } }, integration: { type: 'radarr' } }],
    widgets: [{ type: 'calendar' }],
  }) });
  assert.deepEqual(m.groups[0], { name: 'Media', apps: [{ title: 'Radarr', url: 'https://radarr.example.com', icon: 'https://cdn.example.com/radarr.png', description: '' }] });
  assert.deepEqual(m.widgets, [{ app: 'Radarr', widget: 'Radarr' }]);
  assert.throws(() => readDashboard('heimdall', { main: '{nope' }), /not valid JSON/);
  assert.throws(() => readDashboard('nope', { main: 'x' }), /Pick/);
  assert.throws(() => readDashboard('dashy', { main: 'title: x' }), /sections/);
});

test('cleanUrl and iconOf', () => {
  assert.equal(cleanUrl('ftp://x'), null);
  assert.deepEqual(cleanUrl('https://a.example/?token=1&q=2'), { url: 'https://a.example/?q=2', cleaned: true });
  assert.equal(iconOf('fas fa-film'), '');
  assert.equal(iconOf('si-github'), '');
  assert.equal(iconOf('Home-Assistant.svg'), 'home-assistant');
});
