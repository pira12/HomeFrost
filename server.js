// Glassboard — self-hosted, auto-discovering dashboard. Zero dependencies (Node 22.4+).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import * as store from './lib/store.js';
import * as auth from './lib/auth.js';
import { Discovery } from './lib/discovery.js';
import { slugify } from './lib/util.js';
import { str, validUrl, validIcon, validHost } from './lib/validate.js';
import { startIconLibrary, handleIconRequest } from './lib/icons.js';
import * as registry from './lib/widgets/registry.js';
import { WidgetEngine } from './lib/widgets/engine.js';
import { widgetRoutes } from './lib/widgets/routes.js';
import { createHttp } from './lib/widgets/http.js';
import { geocode } from './lib/widgets/geocode.js';

const PORT = Number(process.env.PORT || 7575);
const TRUST_PROXY = process.env.TRUST_PROXY === '1';
const PUBLIC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');

let state = store.load();
const persist = () => store.save(state);

// ---------- first-run admin ----------
if (process.env.RESET_ADMIN === '1' && state.admin) {
  state.admin = null; persist();
  console.log('[glassboard] RESET_ADMIN=1: admin password cleared. Remove the variable after setting a new one.');
}
if (!state.admin && process.env.ADMIN_PASSWORD) {
  if (process.env.ADMIN_PASSWORD.length < auth.MIN_PASSWORD) {
    console.error(`[glassboard] ADMIN_PASSWORD must be at least ${auth.MIN_PASSWORD} characters; ignoring it.`);
  } else {
    state.admin = await auth.hashPassword(process.env.ADMIN_PASSWORD); persist();
    console.log('[glassboard] Admin password set from ADMIN_PASSWORD. You can remove the variable now.');
  }
}
const setupCode = state.admin ? null : auth.makeSetupCode();
if (setupCode) {
  console.log('\n  ┌───────────────────────────────────────────┐');
  console.log(`  │  Glassboard setup code:  ${setupCode}        │`);
  console.log('  │  Open /admin and enter it to create the   │');
  console.log('  │  admin password.                          │');
  console.log('  └───────────────────────────────────────────┘\n');
}

const discovery = new Discovery(() => state.settings);
discovery.start();
startIconLibrary();

const widgetTypes = await registry.loadTypes();
const engine = new WidgetEngine({
  registry: widgetTypes,
  getWidgets: () => state.widgets,
  getSettings: () => state.settings,
  services: { truenas: () => discovery.client, system: () => discovery.system },
  demo: discovery.demo,
});
engine.start();
const geocodeHttp = createHttp({ timeout: 5000, maxBytes: 256 * 1024 });

// ---------- helpers ----------
const SECURITY_HEADERS = {
  'Content-Security-Policy': "default-src 'self'; img-src * data: blob:; style-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
};

function send(res, status, body, headers = {}) {
  const isJson = typeof body !== 'string' && !Buffer.isBuffer(body);
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    'Cache-Control': 'no-store',
    ...(isJson ? { 'Content-Type': 'application/json; charset=utf-8' } : {}),
    ...headers,
  });
  res.end(isJson ? JSON.stringify(body) : body);
}
const fail = (res, status, error) => send(res, status, { error });

function clientIp(req) {
  // Use the right-most entry: that's the address your proxy saw. Earlier entries come from
  // the client and can be forged to dodge the login rate limit.
  if (TRUST_PROXY && req.headers['x-forwarded-for']) {
    const hops = String(req.headers['x-forwarded-for']).split(',').map((h) => h.trim()).filter(Boolean);
    if (hops.length) return hops[hops.length - 1];
  }
  return req.socket.remoteAddress || 'unknown';
}
const isHttps = (req) => req.socket.encrypted || (TRUST_PROXY && req.headers['x-forwarded-proto'] === 'https');

function getCookie(req, name) {
  for (const part of (req.headers.cookie || '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return '';
}
function sessionCookie(req, token, maxAge) {
  return `gb_session=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${isHttps(req) ? '; Secure' : ''}`;
}
const authed = (req) => auth.checkSession(getCookie(req, 'gb_session'));

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > 64 * 1024) { reject(Object.assign(new Error('Request too large'), { status: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        const v = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        resolve(v && typeof v === 'object' && !Array.isArray(v) ? v : {});
      } catch { reject(Object.assign(new Error('Invalid JSON'), { status: 400 })); }
    });
    req.on('error', reject);
  });
}

// Blocks cross-site requests: state-changing calls must be same-origin JSON.
function sameOrigin(req) {
  if (!(req.headers['content-type'] || '').startsWith('application/json')) return false;
  const origin = req.headers.origin;
  if (!origin) return true; // same-origin fetches from older browsers; SameSite=Strict still applies
  try { return new URL(origin).host === req.headers.host; } catch { return false; }
}

function appFields(body, { requireCore }) {
  const out = {};
  const errors = [];
  if ('title' in body) out.title = str(body.title, 80);
  if ('url' in body) { const u = validUrl(body.url); if (u === null) errors.push('URL must start with http:// or https://'); else out.url = u; }
  if ('icon' in body) { const i = validIcon(body.icon); if (i === null) errors.push('Icon must be an icon name or an http(s) URL'); else out.icon = i; }
  if ('group' in body) out.group = str(body.group, 40);
  if ('description' in body) out.description = str(body.description, 140);
  if ('order' in body) { const n = Number(body.order); out.order = Number.isFinite(n) ? Math.max(0, Math.min(9999, Math.round(n))) : 100; }
  if ('hidden' in body) out.hidden = body.hidden === true;
  if (requireCore) {
    if (!out.title) errors.push('Name is required');
    if (!out.url) errors.push('URL is required');
  }
  return { fields: out, errors };
}

// ---------- app list ----------
function allApps({ includeHidden }) {
  const out = [];
  for (const a of discovery.apps) {
    const o = state.overrides[a.id] || {};
    if (o.hidden && !includeHidden) continue;
    const merged = { ...a, order: 100, hidden: !!o.hidden };
    // Discovered values come from container labels / TrueNAS, so they get the same checks as user input.
    merged.url = validUrl(a.url) || '';
    merged.icon = validIcon(a.icon) || '';
    for (const k of ['title', 'group', 'description']) merged[k] = str(a[k], k === 'description' ? 140 : 80);
    for (const k of ['title', 'url', 'icon', 'group', 'description']) if (o[k]) merged[k] = o[k];
    if (Number.isFinite(o.order)) merged.order = o.order;
    if (includeHidden) { merged.detected = a; merged.overridden = Object.keys(o).length > 0; }
    out.push(merged);
  }
  for (const m of state.apps) {
    if (m.hidden && !includeHidden) continue;
    out.push({
      ...m, source: 'manual', state: 'link', iconCandidates: [slugify(m.title)],
      group: m.group || 'Links', order: Number.isFinite(m.order) ? m.order : 100, hidden: !!m.hidden,
    });
  }
  return out;
}

function publicSettings() {
  const s = state.settings;
  return {
    title: s.title, publicHost: s.publicHost, openInNewTab: s.openInNewTab, showSystem: s.showSystem,
    wallpaper: s.wallpaper, wallpaperUrl: s.wallpaperUrl, groupOrder: s.groupOrder,
    showWidgets: s.showWidgets, units: s.units,
  };
}

function adminSettings() {
  const s = state.settings;
  return {
    ...publicSettings(),
    requireLogin: s.requireLogin,
    docker: { ...s.docker },
    truenas: { enabled: s.truenas.enabled, host: s.truenas.host, verifyTls: s.truenas.verifyTls, apiKeySet: !!s.truenas.apiKey },
  };
}

// ---------- routes ----------
const handleWidgets = widgetRoutes({
  getState: () => state, persist, engine, registry, authed, send, fail, readJson,
});

async function api(req, res, url) {
  const p = url.pathname;
  const m = req.method;

  if (m !== 'GET' && !sameOrigin(req)) return fail(res, 403, 'Cross-site request blocked');

  if (p === '/api/session' && m === 'GET') {
    return send(res, 200, { authenticated: authed(req), needsSetup: !state.admin, requireLogin: state.settings.requireLogin });
  }

  if (p === '/api/dashboard' && m === 'GET') {
    if (state.settings.requireLogin && !authed(req)) return fail(res, 401, 'Sign in required');
    return send(res, 200, {
      settings: publicSettings(),
      apps: allApps({ includeHidden: false }),
      system: state.settings.showSystem ? discovery.system : null,
      needsSetup: !state.admin,
    });
  }

  if (p === '/api/setup' && m === 'POST') {
    if (state.admin) return fail(res, 409, 'Already set up');
    const ip = clientIp(req);
    const wait = auth.throttleAttempt(ip);
    if (wait) return fail(res, 429, `Too many attempts. Try again in ${wait}s.`);
    const body = await readJson(req);
    if (!auth.safeEqual(str(body.code, 20).toUpperCase(), setupCode)) {
      return fail(res, 401, 'That setup code is not right. Check the container log.');
    }
    auth.throttleClear(ip); // right code; a too-short password shouldn't count as a failed guess
    if (typeof body.password !== 'string' || body.password.length < auth.MIN_PASSWORD) {
      return fail(res, 400, `Use at least ${auth.MIN_PASSWORD} characters.`);
    }
    state.admin = await auth.hashPassword(body.password);
    persist();
    auth.throttleClear(ip);
    const token = auth.createSession();
    return send(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie(req, token, auth.SESSION_TTL_MS / 1000) });
  }

  if (p === '/api/login' && m === 'POST') {
    if (!state.admin) return fail(res, 409, 'Setup required');
    const ip = clientIp(req);
    const wait = auth.throttleAttempt(ip);
    if (wait) return fail(res, 429, `Too many attempts. Try again in ${wait}s.`);
    const body = await readJson(req);
    if (!(await auth.verifyPassword(body.password, state.admin))) {
      await new Promise((r) => setTimeout(r, 400 + crypto.randomInt(300)));
      return fail(res, 401, 'Wrong password');
    }
    auth.throttleClear(ip);
    const token = auth.createSession();
    return send(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie(req, token, auth.SESSION_TTL_MS / 1000) });
  }

  if (p === '/api/logout' && m === 'POST') {
    auth.destroySession(getCookie(req, 'gb_session'));
    return send(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie(req, '', 0) });
  }

  if (await handleWidgets(req, res, url)) return;

  // ---- everything below requires an admin session ----
  if (!p.startsWith('/api/admin/')) return fail(res, 404, 'Not found');
  if (!authed(req)) return fail(res, 401, 'Sign in required');

  if (p === '/api/admin/state' && m === 'GET') {
    return send(res, 200, { settings: adminSettings(), apps: allApps({ includeHidden: true }), status: discovery.status });
  }

  if (p === '/api/admin/geocode' && m === 'GET') {
    if (discovery.demo) {
      return send(res, 200, [{ name: 'Amsterdam', country: 'Netherlands', admin1: 'North Holland', lat: 52.37403, lon: 4.88969 }, { name: 'Amsterdam', country: 'United States', admin1: 'New York', lat: 42.93869, lon: -74.18847 }]);
    }
    try { return send(res, 200, await geocode(geocodeHttp, url.searchParams.get('q'))); }
    catch { return fail(res, 502, 'Could not search for places right now'); }
  }

  if (p === '/api/admin/settings' && m === 'PUT') {
    const b = await readJson(req);
    const s = structuredClone(state.settings);
    const errors = [];
    if ('title' in b) s.title = str(b.title, 60) || 'Home';
    if ('publicHost' in b) { const h = validHost(b.publicHost); if (h === null) errors.push('Public host should be a hostname or IP'); else s.publicHost = h; }
    for (const k of ['openInNewTab', 'requireLogin', 'showSystem', 'showWidgets']) if (k in b) s[k] = b[k] === true;
    if ('units' in b && ['metric', 'imperial'].includes(b.units)) s.units = b.units;
    if ('wallpaper' in b && ['aurora', 'ocean', 'sunset', 'graphite', 'custom'].includes(b.wallpaper)) s.wallpaper = b.wallpaper;
    if ('wallpaperUrl' in b) { const u = validUrl(b.wallpaperUrl); if (u === null) errors.push('Wallpaper must be an http(s) URL'); else s.wallpaperUrl = u; }
    if ('groupOrder' in b && Array.isArray(b.groupOrder)) s.groupOrder = b.groupOrder.map((g) => str(g, 40)).filter(Boolean).slice(0, 50);
    if (b.docker && typeof b.docker === 'object') {
      if ('enabled' in b.docker) s.docker.enabled = b.docker.enabled === true;
      if ('endpoint' in b.docker) {
        const e = str(b.docker.endpoint, 255);
        if (e && !/^(\/[\w./-]+|tcp:\/\/[\w.-]+(:\d+)?|https?:\/\/[\w.-]+(:\d+)?)$/.test(e)) errors.push('Docker endpoint must be a socket path or tcp://host:port');
        else s.docker.endpoint = e;
      }
    }
    if (b.truenas && typeof b.truenas === 'object') {
      if ('enabled' in b.truenas) s.truenas.enabled = b.truenas.enabled === true;
      if ('verifyTls' in b.truenas) s.truenas.verifyTls = b.truenas.verifyTls === true;
      if ('host' in b.truenas) {
        const h = validHost(str(b.truenas.host, 255).replace(/^(wss?|https?):\/\//, '').replace(/\/.*$/, ''));
        if (h === null) errors.push('TrueNAS host should be a hostname or IP'); else s.truenas.host = h;
      }
      if (typeof b.truenas.apiKey === 'string' && b.truenas.apiKey.trim()) s.truenas.apiKey = b.truenas.apiKey.trim().slice(0, 512);
      if (b.truenas.clearApiKey === true) s.truenas.apiKey = '';
    }
    if (errors.length) return fail(res, 400, errors.join('. '));
    state.settings = s;
    persist();
    await discovery.refresh();
    return send(res, 200, { settings: adminSettings(), status: discovery.status });
  }

  if (p === '/api/admin/discover' && m === 'POST') {
    await discovery.refresh();
    return send(res, 200, { status: discovery.status, apps: allApps({ includeHidden: true }) });
  }

  if (p === '/api/admin/apps' && m === 'POST') {
    const { fields, errors } = appFields(await readJson(req), { requireCore: true });
    if (errors.length) return fail(res, 400, errors.join('. '));
    if (state.apps.length >= 500) return fail(res, 400, 'Too many apps');
    const app = { id: `manual:${crypto.randomUUID()}`, group: '', icon: '', description: '', order: 100, hidden: false, ...fields };
    state.apps.push(app); persist();
    return send(res, 201, app);
  }

  const appMatch = p.match(/^\/api\/admin\/apps\/(.+)$/);
  if (appMatch) {
    let id;
    try { id = decodeURIComponent(appMatch[1]); } catch { return fail(res, 400, 'Bad app id'); }
    if (id.startsWith('manual:')) {
      const idx = state.apps.findIndex((a) => a.id === id);
      if (idx < 0) return fail(res, 404, 'App not found');
      if (m === 'DELETE') { state.apps.splice(idx, 1); persist(); return send(res, 200, { ok: true }); }
      if (m === 'PUT') {
        const { fields, errors } = appFields(await readJson(req), { requireCore: false });
        const next = { ...state.apps[idx], ...fields };
        if (!next.title) errors.push('Name is required');
        if (!next.url) errors.push('URL is required');
        if (errors.length) return fail(res, 400, errors.join('. '));
        state.apps[idx] = next; persist();
        return send(res, 200, next);
      }
    } else if (/^(docker|truenas):/.test(id)) {
      // Discovered apps: edits are stored as overrides; DELETE resets to detected values.
      if (m === 'DELETE') { delete state.overrides[id]; persist(); return send(res, 200, { ok: true }); }
      if (m === 'PUT') {
        const { fields, errors } = appFields(await readJson(req), { requireCore: false });
        if (errors.length) return fail(res, 400, errors.join('. '));
        const o = { ...(state.overrides[id] || {}), ...fields };
        for (const k of Object.keys(o)) if (o[k] === '' || o[k] === false) delete o[k];
        if (o.order === 100) delete o.order;
        if (Object.keys(o).length) state.overrides[id] = o; else delete state.overrides[id];
        persist();
        return send(res, 200, { ok: true });
      }
    }
    return fail(res, 404, 'Not found');
  }

  if (p === '/api/admin/password' && m === 'POST') {
    const ip = clientIp(req);
    const wait = auth.throttleAttempt(ip);
    if (wait) return fail(res, 429, `Too many attempts. Try again in ${wait}s.`);
    const b = await readJson(req);
    if (!(await auth.verifyPassword(b.current, state.admin))) return fail(res, 401, 'Current password is wrong');
    auth.throttleClear(ip);
    if (typeof b.next !== 'string' || b.next.length < auth.MIN_PASSWORD) return fail(res, 400, `Use at least ${auth.MIN_PASSWORD} characters.`);
    state.admin = await auth.hashPassword(b.next);
    persist();
    auth.destroyAllSessions();
    const token = auth.createSession();
    return send(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie(req, token, auth.SESSION_TTL_MS / 1000) });
  }

  if (p === '/api/admin/logout-all' && m === 'POST') {
    auth.destroyAllSessions();
    return send(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie(req, '', 0) });
  }

  return fail(res, 404, 'Not found');
}

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json',
};

function serveStatic(req, res, url) {
  let rel = url.pathname === '/' ? '/index.html' : url.pathname === '/admin' ? '/admin.html' : url.pathname;
  let file;
  try { file = path.join(PUBLIC_DIR, path.normalize(decodeURIComponent(rel))); } catch { return fail(res, 400, 'Bad path'); }
  if (!file.startsWith(PUBLIC_DIR + path.sep)) return fail(res, 403, 'Forbidden');
  fs.readFile(file, (err, data) => {
    if (err) return send(res, 404, 'Not found', { 'Content-Type': 'text/plain' });
    send(res, 200, data, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    if (req.method !== 'GET' && req.method !== 'HEAD') return fail(res, 405, 'Method not allowed');
    if (url.pathname.startsWith('/icons/')) return await handleIconRequest(req, res, url.pathname);
    if (url.pathname === '/healthz') return send(res, 200, 'ok', { 'Content-Type': 'text/plain' });
    serveStatic(req, res, url);
  } catch (e) {
    if (!res.headersSent) fail(res, e.status || 500, e.status ? e.message : 'Server error');
    if (!e.status) console.error(e);
  }
});

server.listen(PORT, () => console.log(`[glassboard] listening on :${PORT}${discovery.demo ? ' (demo mode)' : ''}`));
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { server.close(); process.exit(0); });
