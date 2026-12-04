// Icon library for well-known self-hosted apps, backed by homarr-labs/dashboard-icons
// (https://dashboardicons.com, ~2000 apps). Butler keeps the library's index (names
// and aliases) and every icon it has shown in DATA_DIR/icons, and serves them itself:
//   - browsers never contact a third-party CDN (no leaking which apps you run),
//   - icons keep working when the internet is down once they have been seen once,
//   - names are matched smartly ("pihole" -> "pi-hole", "immich-server" -> "immich", aliases).
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './store.js';

const CDN = 'https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons';
const DIR = path.join(DATA_DIR, 'icons');
const INDEX_FILE = path.join(DIR, 'index.json');
const INDEX_MAX_AGE = 7 * 24 * 3600 * 1000;
const RETRY_AFTER_FAIL = 30 * 60 * 1000;
const MAX_ICON = 2 * 1024 * 1024;
const EXTS = ['svg', 'webp', 'png'];
const MIME = { svg: 'image/svg+xml', png: 'image/png', webp: 'image/webp' };
const NAME_RE = /^[a-z0-9][a-z0-9._-]{0,100}$/;

// Common names that differ from the library's file names. The library's own aliases
// (from its metadata.json) are added on top of these once the index is downloaded.
const BUILTIN_ALIASES = {
  pihole: 'pi-hole', adguard: 'adguard-home', adguardhome: 'adguard-home', homeassistant: 'home-assistant',
  hass: 'home-assistant', npm: 'nginx-proxy-manager', nginxproxymanager: 'nginx-proxy-manager', 'wg-easy': 'wireguard',
  qbittorrentvpn: 'qbittorrent', 'qbittorrent-nox': 'qbittorrent', nodered: 'node-red', paperless: 'paperless-ngx',
  'paperless-ng': 'paperless-ngx', calibreweb: 'calibre-web', firefly: 'firefly-iii', actual: 'actual-budget',
  'actual-server': 'actual-budget', 'code-server': 'vscode', openwebui: 'open-webui', uptimekuma: 'uptime-kuma',
  'bitwarden-rs': 'vaultwarden', 'unifi-controller': 'unifi', 'unifi-network-application': 'unifi',
  'eclipse-mosquitto': 'mosquitto', stirlingpdf: 'stirling-pdf',
};
// Suffixes and prefixes that image/container names often carry (immich-server, linuxserver-…).
const STRIP_SUFFIX = /-(server|srv|web|webui|ui|app|frontend|backend|api|ce|ee|oss|docker|stable|latest|main|core|community)$/;
const STRIP_PREFIX = /^(docker-|linuxserver-|lscr-|ix-|tteck-)/;

let index = null;          // { names: Map<name, Set<ext>>, byKey: Map<key, name>, fetched }
let indexLoading = null;
let lastFail = 0;
const inflight = new Map();
const missing = new Map(); // `${name}.${ext}` -> time it was found missing on the CDN

const key = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

function buildIndex(raw) {
  const names = new Map();
  for (const ext of EXTS) {
    for (const file of raw.files?.[ext] || []) {
      const name = file.replace(/\.[a-z]+$/, '');
      if (!NAME_RE.test(name)) continue;
      if (!names.has(name)) names.set(name, new Set());
      names.get(name).add(ext);
    }
  }
  const byKey = new Map();
  // Plain names first, then "-light"/"-dark" variants only if nothing else claims the key.
  const sorted = [...names.keys()].sort((a, b) => /-(light|dark)$/.test(a) - /-(light|dark)$/.test(b));
  for (const n of sorted) if (!byKey.has(key(n))) byKey.set(key(n), n);
  const aliases = { ...(raw.aliases || {}), ...BUILTIN_ALIASES };
  for (const [alias, target] of Object.entries(aliases)) {
    if (names.has(target) && !byKey.has(key(alias))) byKey.set(key(alias), target);
  }
  return { names, byKey, fetched: raw.fetched || 0 };
}

async function fetchLimited(url, max, timeout = 15000) {
  const res = await fetch(url, { signal: AbortSignal.timeout(timeout), redirect: 'follow' });
  if (!res.ok) { const e = new Error(`HTTP ${res.status}`); e.status = res.status; throw e; }
  const len = Number(res.headers.get('content-length') || 0);
  if (len > max) throw new Error('Too large');
  const chunks = []; let size = 0;
  for await (const c of res.body) {
    size += c.length;
    if (size > max) throw new Error('Too large');
    chunks.push(c);
  }
  return { body: Buffer.concat(chunks), type: res.headers.get('content-type') || '' };
}

async function downloadIndex() {
  const [tree, meta] = await Promise.all([
    fetchLimited(`${CDN}/tree.json`, 8 * 1024 * 1024).then((r) => JSON.parse(r.body)),
    fetchLimited(`${CDN}/metadata.json`, 16 * 1024 * 1024).then((r) => JSON.parse(r.body)).catch(() => ({})),
  ]);
  const files = {};
  for (const ext of EXTS) files[ext] = Array.isArray(tree[ext]) ? tree[ext].filter((f) => typeof f === 'string') : [];
  if (!files.svg.length && !files.png.length) throw new Error('Icon index is empty');
  const aliases = {};
  for (const [name, m] of Object.entries(meta || {})) {
    for (const a of Array.isArray(m?.aliases) ? m.aliases : []) {
      if (typeof a === 'string' && a.length <= 80) aliases[a] = name;
    }
  }
  const raw = { fetched: Date.now(), files, aliases };
  fs.mkdirSync(DIR, { recursive: true, mode: 0o700 });
  const tmp = `${INDEX_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(raw));
  fs.renameSync(tmp, INDEX_FILE);
  return raw;
}

// Loads the cached index, and refreshes it from the CDN when it is missing or a week old.
export function loadIndex({ force = false } = {}) {
  if (!index) {
    try { index = buildIndex(JSON.parse(fs.readFileSync(INDEX_FILE, 'utf8'))); } catch { /* not cached yet */ }
  }
  const stale = !index || Date.now() - index.fetched > INDEX_MAX_AGE;
  if ((stale || force) && !indexLoading && Date.now() - lastFail > (force ? 0 : RETRY_AFTER_FAIL)) {
    indexLoading = downloadIndex()
      .then((raw) => { index = buildIndex(raw); console.log(`[butler] icon library: ${index.names.size} icons`); })
      .catch((e) => { lastFail = Date.now(); console.warn(`[butler] could not download the icon library index (${e.message}); using ${index ? 'the cached copy' : 'direct names only'}.`); })
      .finally(() => { indexLoading = null; });
  }
  return indexLoading || Promise.resolve();
}

export function startIconLibrary() {
  if ((process.env.BUTLER_NO_ICON_FETCH || process.env.HOMEFROST_NO_ICON_FETCH) === '1') return; // tests and offline runs
  loadIndex();
  setInterval(() => loadIndex(), 6 * 3600 * 1000).unref();
}

const pickExt = (exts, wanted) => (wanted && exts.has(wanted) ? wanted : EXTS.find((e) => exts.has(e)));

function variants(name) {
  const s = name.toLowerCase().trim();
  const out = [s];
  const noPrefix = s.replace(STRIP_PREFIX, '');
  out.push(noPrefix);
  let cur = noPrefix;
  for (let i = 0; i < 2 && STRIP_SUFFIX.test(cur); i++) { cur = cur.replace(STRIP_SUFFIX, ''); out.push(cur); }
  return [...new Set(out.filter(Boolean))];
}

// Finds the best icon for a name ("jellyfin", "pihole", "immich-server", "jellyfin.png").
// Returns { name, ext } or null.
export function resolveIcon(input) {
  if (typeof input !== 'string') return null;
  let s = input.toLowerCase().trim();
  let wanted = null;
  const m = s.match(/^(.+)\.(svg|png|webp)$/);
  if (m) { s = m[1]; wanted = m[2]; }
  if (!s || s.length > 100) return null;
  if (!index) return NAME_RE.test(s) ? { name: s, ext: wanted || 'svg', guess: true } : null;
  for (const v of variants(s)) {
    let name = index.names.has(v) ? v : index.byKey.get(key(v));
    if (!name && BUILTIN_ALIASES[v] && index.names.has(BUILTIN_ALIASES[v])) name = BUILTIN_ALIASES[v];
    if (name) return { name, ext: pickExt(index.names.get(name), wanted) };
  }
  return null;
}

function cachePath(name, ext) { return path.join(DIR, ext, `${name}.${ext}`); }

// Returns { body, type } for a library icon, from the local cache or the CDN. Null if it doesn't exist.
async function getIcon(name, ext) {
  if (!NAME_RE.test(name) || !MIME[ext]) return null;
  if (index && !index.names.get(name)?.has(ext)) return null; // only names the library actually has
  const file = cachePath(name, ext);
  try { return { body: await fs.promises.readFile(file), type: MIME[ext] }; } catch { /* not cached */ }
  const k = `${name}.${ext}`;
  if (Date.now() - (missing.get(k) || 0) < RETRY_AFTER_FAIL) return null;
  if (!inflight.has(k)) {
    inflight.set(k, (async () => {
      try {
        const { body } = await fetchLimited(`${CDN}/${ext}/${name}.${ext}`, MAX_ICON);
        if (!looksLike(body, ext)) throw new Error('Not an image');
        await fs.promises.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
        await fs.promises.writeFile(file, body);
        return { body, type: MIME[ext] };
      } catch (e) {
        missing.set(k, Date.now());
        if (missing.size > 5000) missing.clear();
        return null;
      } finally { inflight.delete(k); }
    })());
  }
  return inflight.get(k);
}

function looksLike(buf, ext) {
  if (ext === 'png') return buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (ext === 'webp') return buf.subarray(0, 4).toString() === 'RIFF' && buf.subarray(8, 12).toString() === 'WEBP';
  return /<svg[\s>]/i.test(buf.subarray(0, 4096).toString('utf8'));
}

// Icons are served with a sandboxing CSP so an SVG opened directly can never run script
// on Butler's origin (inside <img> they can't anyway).
const ICON_HEADERS = {
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
  'X-Content-Type-Options': 'nosniff',
  'Cross-Origin-Resource-Policy': 'same-origin',
};

// Handles GET /icons/<name>.<ext>  (a library file)
//     and GET /icons/auto/<name>    (best match for a name, redirects to the file)
export async function handleIconRequest(req, res, pathname) {
  const notFound = () => { res.writeHead(404, { ...ICON_HEADERS, 'Content-Type': 'text/plain', 'Cache-Control': 'public, max-age=3600' }); res.end('Not found'); };
  let rest;
  try { rest = decodeURIComponent(pathname.slice('/icons/'.length)); } catch { return notFound(); }

  if (rest.startsWith('auto/')) {
    if (indexLoading && !index) await indexLoading;
    const hit = resolveIcon(rest.slice(5));
    if (!hit) return notFound();
    const exts = index?.names.get(hit.name);
    // Without an index (offline first start) try the formats one by one.
    for (const ext of hit.guess ? [hit.ext, ...EXTS.filter((e) => e !== hit.ext)] : [hit.ext]) {
      if (exts && !exts.has(ext)) continue;
      if (hit.guess && !(await getIcon(hit.name, ext))) continue;
      res.writeHead(302, { ...ICON_HEADERS, Location: `/icons/${hit.name}.${ext}`, 'Cache-Control': 'public, max-age=3600' });
      return res.end();
    }
    return notFound();
  }

  const m = rest.match(/^([a-z0-9][a-z0-9._-]{0,100})\.(svg|png|webp)$/);
  if (!m) return notFound();
  const icon = await getIcon(m[1], m[2]);
  if (!icon) return notFound();
  res.writeHead(200, { ...ICON_HEADERS, 'Content-Type': icon.type, 'Cache-Control': 'public, max-age=604800' });
  res.end(req.method === 'HEAD' ? undefined : icon.body);
}
