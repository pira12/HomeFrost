// Bring your old dashboard: reads a Homepage, Dashy, Heimdall or Homarr config and turns its links into HomeFrost
// apps (in the same groups) and bookmark groups. Only names, addresses, icons and descriptions come across: no
// widget keys or passwords are kept, and a password or key inside an address is taken out of it.
import { parseYaml } from './yaml.js';
import { slugify } from './util.js';

export const SOURCES = { homepage: 'Homepage', dashy: 'Dashy', heimdall: 'Heimdall', homarr: 'Homarr' };

// Their widget names for services HomeFrost has a widget for, so the summary can say which to add.
const WIDGETS = {
  plex: 'Plex', jellyfin: 'Jellyfin', emby: 'Emby', sonarr: 'Sonarr', radarr: 'Radarr', lidarr: 'Lidarr', prowlarr: 'Prowlarr',
  qbittorrent: 'qBittorrent', transmission: 'Transmission', deluge: 'Deluge', sabnzbd: 'SABnzbd', nzbget: 'NZBGet',
  pihole: 'Pi-hole', adguard: 'AdGuard Home', traefik: 'Traefik', gluetun: 'Gluetun', proxmox: 'Proxmox VE', portainer: 'Portainer',
  immich: 'Immich', nextcloud: 'Nextcloud', paperlessngx: 'Paperless-ngx', paperless: 'Paperless-ngx', scrutiny: 'Scrutiny',
  uptimekuma: 'Uptime Kuma', homeassistant: 'Home Assistant', frigate: 'Frigate', glances: 'Glances', tautulli: 'Tautulli',
  overseerr: 'Seerr', jellyseerr: 'Seerr', seerr: 'Seerr', audiobookshelf: 'Audiobookshelf', speedtest: 'Speedtest Tracker',
  beszel: 'Beszel', openwebui: 'Open WebUI', ollama: 'Ollama', healthchecks: 'Healthchecks', miniflux: 'Miniflux',
  changedetectionio: 'changedetection.io', syncthing: 'Syncthing',
};

const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);
const arr = (v) => (Array.isArray(v) ? v : []);
const text = (v, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : typeof v === 'number' ? String(v) : '');
const SECRETISH = /key|token|secret|pass|auth|sig|session|credential/i;

/** An http(s) address without a password or key in it; `cleaned` says whether one was taken out. */
export function cleanUrl(raw) {
  const s = text(raw, 2048);
  if (!s) return null;
  let u;
  try { u = new URL(s); } catch { return null; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  let cleaned = !!(u.username || u.password);
  u.username = ''; u.password = '';
  for (const k of [...u.searchParams.keys()]) if (SECRETISH.test(k)) { u.searchParams.delete(k); cleaned = true; }
  return { url: cleaned ? u.href : s, cleaned };
}

/** An icon-library name or an image address. Icon-font names and files on the old dashboard's disk are dropped. */
export function iconOf(raw) {
  const s = text(raw, 2048);
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) return cleanUrl(s)?.url || '';
  const name = s.startsWith('hl-') ? s.slice(3) : s;
  if (/[/\s]/.test(name) || /^(mdi|si|sh|fa[a-z]?|favicon|generative|local)(-|$)/i.test(name)) return '';
  return slugify(name.replace(/\.(png|svg|webp|jpe?g)$/i, '')) || '';
}

const parse = (input, kind) => {
  if (kind === 'json') {
    try { return JSON.parse(input); } catch { throw new Error('This file is not valid JSON'); }
  }
  try { return parseYaml(input); } catch (e) { throw new Error(`This file could not be read: ${e.message.replace(/^YAML: /, '')}`); }
};

function homepage(files) {
  const doc = parse(files.main, 'yaml');
  if (!Array.isArray(doc)) throw new Error('Homepage\'s services.yaml is a list of groups, each a list of services; this file isn\'t');
  const out = { entries: [], bookmarks: [], skipped: [] };
  const walk = (list, group, depth) => {
    for (const item of arr(list)) for (const [name, v] of Object.entries(obj(item) || {})) {
      if (Array.isArray(v)) { if (depth < 4) walk(v, name, depth + 1); continue; }
      const p = obj(v);
      if (!p) { out.skipped.push({ what: `${name} in ${group}`, why: 'it has no settings' }); continue; }
      const w = obj(p.widget) || obj(arr(p.widgets)[0]);
      out.entries.push({ group, title: name, url: p.href, icon: p.icon, description: p.description, widget: text(w?.type, 40) });
    }
  };
  for (const g of doc) for (const [group, list] of Object.entries(obj(g) || {})) walk(list, group, 0);
  if (files.bookmarks) {
    const bm = parse(files.bookmarks, 'yaml');
    for (const g of arr(bm)) for (const [group, list] of Object.entries(obj(g) || {})) {
      const links = [];
      for (const item of arr(list)) for (const [name, v] of Object.entries(obj(item) || {})) {
        const p = obj(arr(v)[0]) || obj(v);
        if (p) links.push({ title: name, url: p.href, icon: p.icon });
      }
      out.bookmarks.push({ name: group, links });
    }
  }
  return out;
}

function dashy(files) {
  const doc = obj(parse(files.main, 'yaml'));
  if (!doc || !Array.isArray(doc.sections)) throw new Error('Dashy\'s conf.yml has a sections: list; this file doesn\'t');
  const out = { entries: [], bookmarks: [], skipped: [] };
  for (const s of doc.sections) {
    const sec = obj(s);
    if (!sec) continue;
    const group = text(sec.name, 40) || 'Links';
    for (const it of arr(sec.items).flatMap((i) => [i, ...arr(obj(i)?.subItems)])) {
      const p = obj(it);
      if (p && text(p.title)) out.entries.push({ group, title: p.title, url: p.url, icon: p.icon, description: p.description });
      else if (p) out.skipped.push({ what: `an item in ${group}`, why: 'it has no title' });
    }
    for (const w of arr(sec.widgets)) {
      const type = text(obj(w)?.type, 40);
      if (type) out.skipped.push({ what: `the ${type} widget in ${group}`, why: 'widgets are set up again under Widgets' });
    }
  }
  if (doc.pages) out.skipped.push({ what: 'its other pages', why: 'each is a file of its own: import them one at a time' });
  return out;
}

function heimdall(files) {
  const doc = parse(files.main, 'json');
  const list = Array.isArray(doc) ? doc : arr(obj(doc)?.items || obj(doc)?.apps || obj(doc)?.data);
  if (!list.length) throw new Error('Heimdall\'s export is a JSON list of apps, each with a title and a url; this file has none');
  const out = { entries: [], bookmarks: [], skipped: [] };
  for (const it of list) {
    const p = obj(it);
    const title = p && (text(p.title) || text(p.name));
    if (!title) { out.skipped.push({ what: 'an app', why: 'it has no title' }); continue; }
    const desc = text(p.description, 20000);
    const tags = arr(p.tags).map((t) => text(t, 40) || text(obj(t)?.title, 40)).filter(Boolean);
    out.entries.push({ group: text(p.tag, 40) || tags[0] || 'Apps', title, url: p.url, icon: '', description: desc.startsWith('{') ? text(p.appdescription) : desc });
  }
  return out;
}

function homarr(files) {
  const doc = obj(parse(files.main, 'json'));
  const apps = arr(doc?.apps).map(obj).filter(Boolean);
  if (!apps.length) throw new Error('A Homarr board\'s JSON has an apps list; this file has none');
  const out = { entries: [], bookmarks: [], skipped: [] };
  const categories = new Map(arr(doc.categories).map(obj).filter(Boolean).map((c) => [text(c.id), text(c.name, 40)]));
  for (const a of apps) {
    const title = text(a.name);
    if (!title) { out.skipped.push({ what: 'an app', why: 'it has no name' }); continue; }
    const area = obj(a.area);
    const behaviour = obj(a.behaviour);
    const group = (text(area?.type) === 'category' && categories.get(text(obj(area.properties)?.id))) || 'Apps';
    out.entries.push({ group, title, url: text(behaviour?.externalUrl, 2048) || a.url || a.href, icon: text(obj(a.appearance)?.iconUrl, 2048) || a.iconUrl,
      description: a.description || behaviour?.tooltipDescription, widget: text(obj(a.integration)?.type, 40) });
  }
  const widgets = new Set(arr(doc.widgets).map((w) => text(obj(w)?.type, 40)).filter(Boolean));
  if (widgets.size) out.skipped.push({ what: `its widgets (${[...widgets].slice(0, 10).join(', ')})`, why: 'widgets are set up again under Widgets' });
  return out;
}

const READERS = { homepage, dashy, heimdall, homarr };

/**
 * Reads another dashboard's config. `files` = { main, bookmarks? } (file contents as text). `existing` is the list
 * of addresses already on the dashboard: those are skipped. Returns what would be added and what was skipped.
 */
export function readDashboard(kind, files, { existing = [] } = {}) {
  if (!Object.hasOwn(READERS, kind)) throw new Error('Pick Homepage, Dashy, Heimdall or Homarr');
  if (typeof files?.main !== 'string' || !files.main.trim()) throw new Error('Choose the file to import');
  const raw = READERS[kind](files);
  const seen = new Set(existing.map((u) => String(u).replace(/\/+$/, '').toLowerCase()));
  const groups = new Map();
  const widgets = [];
  const skipped = [...raw.skipped];
  let cleaned = 0;
  for (const e of raw.entries) {
    const title = text(e.title, 80);
    const where = `${title} in ${text(e.group, 40) || 'Apps'}`;
    const u = cleanUrl(e.url);
    if (!u) { skipped.push({ what: where, why: e.url ? 'its address isn\'t an http(s) one' : 'it has no address' }); continue; }
    const key = u.url.replace(/\/+$/, '').toLowerCase();
    if (seen.has(key)) { skipped.push({ what: where, why: 'it is already on your dashboard' }); continue; }
    seen.add(key);
    if (u.cleaned) cleaned++;
    const group = text(e.group, 40) || 'Apps';
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push({ title, url: u.url, icon: iconOf(e.icon), description: text(e.description, 140) });
    const w = WIDGETS[String(e.widget || '').toLowerCase().replace(/[^a-z]/g, '')];
    if (w) widgets.push({ app: title, widget: w });
  }
  const bookmarks = [];
  for (const b of raw.bookmarks) {
    const links = [];
    for (const l of arr(b.links)) {
      const u = cleanUrl(l.url);
      if (!u) { skipped.push({ what: `the bookmark ${text(l.title, 80)}`, why: 'its address isn\'t an http(s) one' }); continue; }
      if (u.cleaned) cleaned++;
      links.push({ title: text(l.title, 80) || u.url, url: u.url, icon: iconOf(l.icon) });
    }
    if (links.length) bookmarks.push({ name: text(b.name, 40) || 'Bookmarks', links: links.slice(0, 50) });
  }
  return {
    source: SOURCES[kind],
    groups: [...groups].map(([name, apps]) => ({ name, apps })),
    bookmarks,
    widgets,
    skipped: skipped.slice(0, 100),
    cleaned,
    count: [...groups.values()].reduce((n, a) => n + a.length, 0),
  };
}
