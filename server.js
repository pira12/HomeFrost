// Butler — self-hosted, auto-discovering dashboard. Zero dependencies (Node 22.4+).
import { cleanAddress } from './public/js/address.js';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import * as store from './lib/store.js';
import * as auth from './lib/auth.js';
import { Discovery } from './lib/discovery.js';
import { demoBookmarks } from './lib/demo.js';
import { slugify } from './lib/util.js';
import { str, validUrl, validIcon } from './lib/validate.js';
import { applySettings, adminView, publicView, PAGE_WIDTHS, WIDGET_POSITIONS, cleanGroupSizes } from './lib/settings.js';
import { appFields, cleanBookmarkGroup, MAX_BOOKMARK_GROUPS } from './lib/apps.js';
import { createBackup, restoreBackup, cleanNotes } from './lib/backup.js';
import { StatusChecker, checkTarget } from './lib/status.js';
import { TelegramChat } from './lib/telegram.js';
import { AlertMonitor, sendAlert, testMessage, ALERT_KINDS as ALERT_KIND_NAMES } from './lib/alerts.js';
import { RuleMonitor, cleanRule, describeRule, MAX_RULES } from './lib/rules.js';
import { createSuggester } from './lib/search.js';
import * as oidc from './lib/oidc.js';
import { startIconLibrary, handleIconRequest } from './lib/icons.js';
import { saveWallpaperStream, pruneWallpapers, serveWallpaper } from './lib/wallpaper.js';
import { themeCss, themeParts } from './public/js/theme.js';
import * as registry from './lib/widgets/registry.js';
import { WidgetEngine } from './lib/widgets/engine.js';
import { widgetRoutes } from './lib/widgets/routes.js';
import { validateWidget } from './lib/widgets/validate.js';
import { actionList, cleanArgs } from './lib/widgets/actions.js';
import { cleanTerm } from './lib/widgets/search.js';
import { randomUUID } from 'node:crypto';
import { createHttp } from './lib/widgets/http.js';
import { geocode } from './lib/widgets/geocode.js';
import { renameGroup, groupName, addGroup, removeGroup } from './lib/groups.js';
import { siteIcon } from './lib/siteicon.js';
import { readDashboard } from './lib/importer.js';
import * as assistant from './lib/assistant.js';
import { hostStats } from './lib/host-stats.js';
import { LiveHub } from './lib/live.js';

const PORT = Number(process.env.PORT || 7575);
const TRUST_PROXY = process.env.TRUST_PROXY === '1';
const PUBLIC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');
const DISCOVERED = /^(docker|truenas|traefik|npm|k8s):/;

let state = store.load();
const persist = () => store.save(state);

// ---------- first-run admin ----------
if (process.env.RESET_ADMIN === '1' && state.admin) {
  state.admin = null; persist();
  console.log('[butler] RESET_ADMIN=1: admin password cleared. Remove the variable after setting a new one.');
}
if (!state.admin && process.env.ADMIN_PASSWORD) {
  if (process.env.ADMIN_PASSWORD.length < auth.MIN_PASSWORD) {
    console.error(`[butler] ADMIN_PASSWORD must be at least ${auth.MIN_PASSWORD} characters; ignoring it.`);
  } else {
    state.admin = await auth.hashPassword(process.env.ADMIN_PASSWORD); persist();
    console.log('[butler] Admin password set from ADMIN_PASSWORD. You can remove the variable now.');
  }
}
const setupCode = state.admin ? null : auth.makeSetupCode();
if (setupCode) {
  console.log('\n  ┌───────────────────────────────────────────┐');
  console.log(`  │  Butler setup code:  ${setupCode}        │`);
  console.log('  │  Open /admin and enter it to create the   │');
  console.log('  │  admin password.                          │');
  console.log('  └───────────────────────────────────────────┘\n');
}

const discovery = new Discovery(() => state.settings);
discovery.start();
startIconLibrary();

const DEMO_NOTES = {
  text: 'Router admin is on 192.168.1.1.\nBackups run nightly at 03:00.',
  items: [{ id: 'd1', text: 'Renew the domain', done: false }, { id: 'd2', text: 'Swap the old 4 TB disk', done: false }, { id: 'd3', text: 'Update Proxmox', done: true }],
};
const widgetTypes = await registry.loadTypes();
const engine = new WidgetEngine({
  registry: widgetTypes,
  getWidgets: () => state.widgets,
  getSettings: () => state.settings,
  // a widget a rule watches keeps refreshing with nobody looking, so the rule sees fresh numbers
  watched: () => new Set(alertsOn() ? activeRules().map((x) => x.widgetId) : []),
  services: {
    truenas: () => discovery.client,
    system: () => discovery.system,
    notes: (id) => state.notes[id] || (discovery.demo && id.startsWith('demo-') ? DEMO_NOTES : null),
  },
  demo: discovery.demo,
});
engine.start();
const geocodeHttp = createHttp({ timeout: 5000, maxBytes: 256 * 1024 });
const suggest = createSuggester();

// ---------- helpers ----------
const SECURITY_HEADERS = {
  'Content-Security-Policy': "default-src 'self'; img-src * data: blob:; style-src 'self'; script-src 'self'; connect-src 'self'; media-src 'self' blob:; manifest-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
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
const redirect = (res, location, headers = {}) => send(res, 302, '', { Location: location, ...headers });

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
  return `hf_session=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${isHttps(req) ? '; Secure' : ''}`;
}

// Signed in by a trusted reverse proxy (Authelia, Authentik, oauth2-proxy…). Only with TRUST_PROXY=1,
// since without a proxy in front anyone could send the header.
function headerUser(req) {
  const h = state.settings.headerAuth;
  if (!TRUST_PROXY || !h.enabled || !h.allowedUsers.length) return '';
  const v = String(req.headers[String(h.header || 'Remote-User').toLowerCase()] || '').trim();
  return v && h.allowedUsers.some((u) => u.toLowerCase() === v.toLowerCase()) ? v : '';
}
const authed = (req) => auth.checkSession(getCookie(req, 'hf_session')) || !!headerUser(req);

function readJson(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(Object.assign(new Error('Request too large'), { status: 413 })); req.destroy(); return; }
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

// Blocks cross-site requests: state-changing calls must be same-origin JSON. A wallpaper upload sends the file
// itself instead, with a header of Butler's own: a browser won't add one to a request from another site
// without a CORS preflight, which Butler never answers.
function sameOrigin(req, path) {
  const type = req.headers['content-type'] || '';
  const upload = path === '/api/admin/wallpaper' && type === 'application/octet-stream' && req.headers['x-butler-upload'] === '1';
  if (!type.startsWith('application/json') && !upload) return false;
  const origin = req.headers.origin;
  if (!origin) return true; // same-origin fetches from older browsers; SameSite=Strict still applies
  try { return new URL(origin).host === req.headers.host; } catch { return false; }
}

// ---------- app list ----------
function allApps({ includeHidden }) {
  const out = [];
  for (const a of discovery.apps) {
    const o = state.overrides[a.id] || {};
    if (o.hidden && !includeHidden) continue;
    const merged = { ...a, order: 100, hidden: !!o.hidden };
    delete merged.labelUrl;
    // the container's own address behind a reverse proxy: the admin page fills it into new widgets; not on the dashboard
    if (includeHidden && a.directUrl) merged.directUrl = validUrl(a.directUrl) || ''; else delete merged.directUrl;
    // Discovered values come from container labels / TrueNAS / proxies, so they get the same checks as user input.
    merged.url = validUrl(a.url) || '';
    merged.icon = validIcon(a.icon) || '';
    for (const k of ['title', 'group', 'description']) merged[k] = str(a[k], k === 'description' ? 140 : 80);
    merged.group = groupName(state.settings.groupNames, merged.group); // an automatic group the admin renamed
    for (const k of ['title', 'url', 'icon', 'group', 'description', 'checkUrl']) if (o[k]) merged[k] = o[k];
    if (o.check === false) merged.check = false;
    if (Number.isFinite(o.order)) merged.order = o.order;
    if (includeHidden) { merged.detected = { ...a, group: groupName(state.settings.groupNames, str(a.group, 80)) }; merged.overridden = Object.keys(o).length > 0; }
    out.push(merged);
  }
  for (const m of state.apps) {
    if (m.hidden && !includeHidden) continue;
    out.push({
      ...m, source: 'manual', state: 'link', iconCandidates: [slugify(m.title)],
      group: m.group || groupName(state.settings.groupNames, 'Links'), order: Number.isFinite(m.order) ? m.order : 100, hidden: !!m.hidden,
    });
  }
  return out;
}

const alertsOn = () => state.settings.alerts.enabled && !!state.settings.alerts.url;
const statusChecker = new StatusChecker({
  getTargets: () => (state.settings.statusChecks ? allApps({ includeHidden: false }).map((a) => checkTarget(a, state.settings.publicHost)).filter(Boolean) : []),
  keepAwake: alertsOn, // alerts need checks while nobody has the dashboard open
});
statusChecker.start();

// Uptime history survives restarts: saved next to the settings every few minutes and on shutdown.
const HISTORY_FILE = path.join(store.DATA_DIR, 'status-history.json');
try { statusChecker.importHistory(JSON.parse(fs.readFileSync(HISTORY_FILE, 'utf8'))); }
catch (e) { if (e.code !== 'ENOENT') console.warn(`[butler] uptime history not loaded: ${e.message}`); }
function saveHistory() {
  if (!statusChecker.changed) return;
  try {
    fs.mkdirSync(store.DATA_DIR, { recursive: true, mode: 0o700 });
    const tmp = `${HISTORY_FILE}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(statusChecker.exportHistory()), { mode: 0o600 });
    fs.renameSync(tmp, HISTORY_FILE);
  } catch (e) { console.warn(`[butler] uptime history not saved: ${e.message}`); }
}
setInterval(saveHistory, 5 * 60 * 1000).unref();

// Alerts: looks at the apps twice a minute, the way their dots show them.
const alertMonitor = new AlertMonitor({ getConfig: () => state.settings.alerts });
function alertApps() {
  const host = state.settings.publicHost;
  return withStatus(allApps({ includeHidden: false })).map((a) => ({
    id: a.id, title: a.title, group: a.group,
    url: host ? (a.url || '').replaceAll('{host}', host) : (a.url || '').includes('{host}') ? '' : a.url || '',
    down: a.state === 'starting' || a.state === 'stopping' ? null : a.state === 'stopped' || a.state === 'error',
    error: a.state === 'stopped' ? 'Stopped' : a.status && !a.status.up ? a.status.error || 'Not responding' : a.state === 'error' ? 'Unhealthy' : '',
  }));
}
setInterval(() => { alertMonitor.observe(alertsOn() ? alertApps() : []).catch((e) => console.warn(`[butler] alerts: ${e.message}`)); }, 30 * 1000).unref();

// Rules ("tell me when the Sonarr queue is over 10"): checked twice a minute, sent through the alert channel.
const widgetName = (id) => { const w = engine.widgets().find((x) => x.id === id); const type = w && registry.getType(w.type); return w ? w.title || type?.name || w.type : 'A removed widget'; };
// rules of widgets that still exist (a removed widget's rules go with it)
function activeRules() {
  const ids = new Set(engine.widgets().map((w) => w.id));
  return state.rules.filter((x) => ids.has(x.widgetId));
}
const ruleMonitor = new RuleMonitor({
  getRules: () => activeRules(), getResult: (id) => engine.results().get(id), getConfig: () => state.settings.alerts, widgetName, send: sendAlert,
});
setInterval(() => { ruleMonitor.check().catch((e) => console.warn(`[butler] rules: ${e.message}`)); }, 30 * 1000).unref();
const ruleView = (x) => ({ id: x.id, name: x.name, widget: widgetName(x.widgetId), widgetId: x.widgetId, rule: describeRule(x, widgetName(x.widgetId)), enabled: x.enabled !== false, ...ruleMonitor.status(x) });

function withStatus(apps, { history = false } = {}) {
  if (!state.settings.statusChecks) return apps;
  return apps.map((a) => {
    const target = checkTarget(a, state.settings.publicHost);
    const r = target ? statusChecker.get(target) : null;
    if (!r) return a;
    const status = { up: r.up, ms: r.ms, error: r.error, uptime: statusChecker.uptime(target) };
    if (history) status.history = statusChecker.history(target, 24);
    // Links and proxy apps have no container state of their own: the check decides.
    return a.state === 'link' ? { ...a, status, state: r.up ? 'running' : 'error' } : { ...a, status };
  });
}

// ---------- assistant ----------
// Its settings: the saved ones, or in demo mode (with none saved) a scripted stand-in, so the chat can be tried.
function assistantConfig() {
  const a = state.settings.assistant;
  if (a.enabled) return a;
  return discovery.demo ? { enabled: true, provider: 'demo', access: 'everyone', notes: '' } : null;
}
// The models a chat may pick from: the default first. Demo mode offers two made-up ones, so the menu can be tried.
function assistantModels() {
  const a = assistantConfig();
  if (!a) return [];
  if (a.provider === 'demo') return ['demo-large', 'demo-small'];
  return a.models?.length ? [a.model, ...a.models] : [];
}
function assistantAllowed(req) {
  const a = assistantConfig();
  if (!a) return false;
  if (state.settings.requireLogin && !authed(req)) return false;
  return a.access === 'everyone' || authed(req);
}
// Searching inside services (⌘K) can show more than the widgets do (document titles, the whole library), so it's
// for the signed-in admin only; demo mode answers with made-up results, so anyone can try it there.
const serviceSearchAllowed = (req) => authed(req) || discovery.demo;
// The buttons on wall cards: as the owner set them (off, signed in, everyone); demo mode lets anyone try them.
function wallControlsAllowed(req) {
  if (state.settings.requireLogin && !authed(req)) return false;
  if (discovery.demo) return true;
  const c = state.settings.wall?.controls;
  return c === 'everyone' || (c === 'signed-in' && authed(req));
}
const wallActionUse = new Map();   // address -> recent taps
function wallActionRateOk(ip) {
  const now = Date.now();
  const recent = (wallActionUse.get(ip) || []).filter((t) => now - t < 60_000);
  if (recent.length >= 10) return false;
  recent.push(now);
  wallActionUse.set(ip, recent);
  if (wallActionUse.size > 2000) wallActionUse.delete(wallActionUse.keys().next().value);
  return true;
}
// What the assistant's tools read: the same things the dashboard shows, never a key or password.
const assistantView = {
  apps: () => withStatus(allApps({ includeHidden: false })),
  statusChecks: () => !!state.settings.statusChecks,
  widgets: () => {
    const results = engine.results();
    const pages = new Map(state.settings.pages.map((p) => [p.id, p.name]));
    return engine.widgets().filter((w) => registry.getType(w.type)).map((w) => {
      const r = results.get(w.id) || {};
      const actions = actionList(registry.getType(w.type));
      return { id: w.id, service: registry.getType(w.type).name, title: w.title || registry.getType(w.type).name, page: pages.get(w.page) || undefined,
        updated: r.updatedAt ? new Date(r.updatedAt).toISOString() : 'not yet', error: r.error || undefined, stale: r.stale || undefined,
        ...(actions.length ? { actions } : {}) };
    });
  },
  widget: (id) => {
    const w = engine.widgets().find((x) => x.id === id);
    const type = w && registry.getType(w.type);
    if (!type) return null;
    const r = engine.results().get(id) || {};
    return { id, service: type.name, title: w.title || type.name, view: type.views?.[w.view] || w.view, data: r.data ?? null, badge: r.badge ?? undefined, error: r.error || undefined,
      updated: r.updatedAt ? new Date(r.updatedAt).toISOString() : 'not yet' };
  },
  system: () => ({ ...(discovery.system || {}), discovery: discovery.status }),
  bookmarks: () => (discovery.demo && !state.bookmarks.length ? demoBookmarks() : state.bookmarks).map((g) => ({ group: g.name, links: (g.links || []).map((l) => ({ title: l.title, url: l.url })) })),
  widgetTypes: (search) => {
    const q = String(search || '').trim().toLowerCase();
    const all = registry.catalog().filter((t) => !q || `${t.id} ${t.name} ${t.category} ${t.description}`.toLowerCase().includes(q));
    return all.slice(0, 15).map((t) => ({
      id: t.id, name: t.name, category: t.category, about: t.description, views: t.views, sizes: t.sizes,
      settings: t.fields.map((f) => ({ key: f.key, label: f.label, required: !!f.required, ...(f.type === 'secret' ? { secret: true } : {}), ...(f.options ? { choices: f.options.map((o) => o.value ?? o) } : {}) })),
    })).concat(all.length > 15 ? [{ note: `${all.length - 15} more; search for something narrower.` }] : []);
  },
  rules: () => ({ alerts: alertsOn() ? state.settings.alerts.kind : 'not set up', rules: activeRules().map(ruleView) }),
  // Changes: each returns a plan { title, detail, run } for the admin to approve. Nothing happens until run().
  planAddRule: (a) => {
    if (!alertsOn() && !discovery.demo) throw new Error('Rules send their message through Alerts, which are not set up yet. The owner can set them up under Admin → Status & alerts (ntfy, Gotify, Discord, Telegram or a webhook); then ask again.');
    if (activeRules().length >= MAX_RULES) throw new Error(`There are already ${MAX_RULES} rules, the most Butler keeps. Remove one first.`);
    const rule = cleanRule({ widgetId: a.widget_id, path: a.path, op: a.op, value: a.value, forMinutes: a.for_minutes, name: a.name },
      { widgets: engine.widgets(), current: (id) => engine.results().get(id) });
    const now = ruleMonitor.status(rule).value;
    const where = alertsOn() ? (ALERT_KIND_NAMES[state.settings.alerts.kind] || state.settings.alerts.kind) : 'your alert channel';
    return {
      title: `Add a rule: ${rule.name}`,
      widget: rule.widgetId,
      detail: [describeRule(rule, widgetName(rule.widgetId)), now != null ? `now ${typeof now === 'string' ? `"${now}"` : now}` : '', `message via ${where}`].filter(Boolean).join(' · '),
      run: () => {
        if (discovery.demo) return 'Added (demo mode, so it isn\'t saved and sends nothing).';
        state.rules.push(rule);
        persist();
        return `Added. You'll get a message through ${where} when it happens.`;
      },
    };
  },
  planRemoveRule: (id) => {
    const rule = state.rules.find((x) => x.id === id);
    if (!rule) throw new Error(`No rule with id "${id}". Use list_rules for the ids.`);
    return {
      title: `Remove the rule “${rule.name}”`,
      widget: rule.widgetId,
      detail: describeRule(rule, widgetName(rule.widgetId)),
      run: () => { state.rules = state.rules.filter((x) => x.id !== id); persist(); return 'Removed.'; },
    };
  },
  planAction: (widgetId, actionId, raw) => {
    const w = engine.widgets().find((x) => x.id === widgetId);
    const type = w && registry.getType(w.type);
    if (!type) throw new Error(`No widget with id "${widgetId}". Use list_widgets for the ids.`);
    const action = type.actions?.[actionId];
    if (!action) throw new Error(`${type.name} has no action "${actionId}". Its actions: ${actionList(type).map((a) => a.id).join(', ') || 'none'}.`);
    const args = cleanArgs(action, raw);
    if (args instanceof Error) throw args;
    return { title: action.describe(args), detail: w.title && w.title !== type.name ? `${w.title} (${type.name})` : type.name, widget: w.id, run: () => engine.act(w.id, actionId, args) };
  },
  planAddWidget: (a) => {
    const type = registry.getType(String(a.type || ''));
    if (!type) throw new Error(`There is no widget type "${a.type}". Use find_widget_types.`);
    const given = a.settings && typeof a.settings === 'object' && !Array.isArray(a.settings) ? a.settings : {};
    const config = {};
    for (const f of type.fields) {
      if (!(f.key in given)) continue;
      if (f.type === 'secret') throw new Error(`"${f.label}" is a key or password: the owner adds this card in Admin → Widgets and enters it there.`);
      config[f.key] = given[f.key];
    }
    const missing = type.fields.filter((f) => f.required && f.type === 'secret');
    if (missing.length) throw new Error(`${type.name} needs ${missing.map((f) => f.label).join(' and ')}, which only the owner can enter: add it in Admin → Widgets.`);
    const page = typeof a.page === 'string' && a.page.trim() ? state.settings.pages.find((p) => p.name.toLowerCase() === a.page.trim().toLowerCase()) : null;
    if (a.page && !page) throw new Error(`There is no page called "${a.page}". Pages: ${state.settings.pages.map((p) => p.name).join(', ') || 'just the one'}.`);
    const body = { type: type.id, title: typeof a.title === 'string' ? a.title.trim().slice(0, 80) : '', view: a.view, size: a.size, page: page?.id || '', config, secrets: {} };
    const { widget, errors } = validateWidget(body, type);
    if (errors.length) throw new Error(errors.join('. '));
    if (state.widgets.length >= 100) throw new Error('The dashboard already has the most widgets it can hold (100).');
    const shown = type.fields.filter((f) => f.key in config && config[f.key] !== '' && config[f.key] != null).map((f) => `${f.label}: ${String(widget.config[f.key]).slice(0, 80)}`);
    return {
      title: `Add a “${widget.title || type.name}” card`,
      detail: [type.name, type.views[widget.view], widget.size, page ? `on ${page.name}` : '', ...shown].filter(Boolean).join(' · '),
      run: () => {
        if (discovery.demo) return 'Added (demo mode, so it isn\'t saved).';
        widget.order = state.widgets.reduce((m, x) => Math.max(m, (x.order ?? 0) + 1), 0);
        state.widgets.push(widget);
        persist();
        return `Added the ${widget.title || type.name} card${page ? ` on ${page.name}` : ''}.`;
      },
    };
  },
};

// Live updates (GET /api/live): open dashboards hear at once when apps, their status or a widget change.
const liveHub = new LiveHub({
  snapshot: {
    // what /api/dashboard shows, without the numbers that tick by themselves (uptime, load, CPU/RAM/storage)
    dashboard: () => {
      const { uptime, load, ...sys } = discovery.system || {};
      return JSON.stringify([publicView(state.settings), withStatus(allApps({ includeHidden: false })), state.bookmarks, state.settings.showSystem ? sys : null, state.admin ? 1 : 0]);
    },
    widgets: () => {
      const results = engine.results();
      return JSON.stringify(engine.widgets().map((w) => { const r = results.get(w.id) || {}; return [w.id, w.title, w.size, w.view, w.page, w.order, r.data, r.error, r.badge, r.stale]; }));
    },
  },
  stats: async () => (state.settings.showSystem && discovery.system ? hostStats({ demo: discovery.demo }) : null),
  touch: () => {
    statusChecker.touch();
    if (state.settings.showWidgets !== false || engine.widgets().some((w) => w.badgeApp)) engine.touch();
  },
});

// Approvals for the assistant's changes: a card in the chat, answered with POST /api/assistant/confirm by a signed-in
// admin. The answer waits; nobody answering in time, or closing the chat, counts as no.
const APPROVAL_MS = 3 * 60_000;
const approvals = new Map(); // id -> resolve(ok)
function confirmer(emit, signal) {
  return (plan) => new Promise((resolve) => {
    const id = randomUUID();
    const done = (ok, why) => { clearTimeout(timer); signal.removeEventListener('abort', onAbort); approvals.delete(id); emit({ t: 'decided', id, ok }); resolve({ ok, id, why }); };
    const timer = setTimeout(() => done(false, 'timeout'), APPROVAL_MS);
    const onAbort = () => done(false, 'stopped');
    signal.addEventListener('abort', onAbort);
    approvals.set(id, done);
    emit({ t: 'confirm', id, title: String(plan.title).slice(0, 200), detail: String(plan.detail || '').slice(0, 400), kind: String(plan.kind || ''), widget: String(plan.widget || '') });
  });
}
// A few questions a minute per address, more when signed in: every question costs a model call.
const assistantUse = new Map();
function assistantRateOk(req) {
  const key = authed(req) ? 'admin' : clientIp(req);
  const now = Date.now();
  const recent = (assistantUse.get(key) || []).filter((t) => now - t < 10 * 60_000);
  if (recent.length >= (key === 'admin' ? 120 : 20)) return false;
  recent.push(now);
  assistantUse.set(key, recent);
  if (assistantUse.size > 5000) assistantUse.delete(assistantUse.keys().next().value);
  return true;
}
async function assistantChat(req, res) {
  if (!assistantAllowed(req)) return fail(res, 403, 'The assistant is not available here');
  const body = await readJson(req, 256 * 1024);
  const history = assistant.cleanHistory(body.messages);
  if (!history) return fail(res, 400, 'Ask something first');
  if (!assistantRateOk(req)) return fail(res, 429, 'Too many questions for now. Try again in a few minutes.');
  const picked = typeof body.model === 'string' && assistantModels().includes(body.model) ? body.model : null;
  const cfg = { ...assistantConfig(), ...(picked ? { model: picked } : {}) };
  res.writeHead(200, { ...SECURITY_HEADERS, 'Cache-Control': 'no-store', 'Content-Type': 'application/x-ndjson; charset=utf-8', 'X-Accel-Buffering': 'no' });
  const stop = new AbortController();
  res.on('close', () => { if (!res.writableEnded) stop.abort(); });
  const emit = (e) => { if (!res.writableEnded) res.write(`${JSON.stringify(e)}\n`); };
  const language = typeof body.language === 'string' && /^[a-z]{2}(-[A-Za-z]{2})?$/.test(body.language) ? body.language : undefined;
  try {
    // only a signed-in admin can approve changes, so only they get the tools that make them
    const canAct = authed(req);
    const confirm = canAct ? confirmer(emit, stop.signal) : null;
    const system = assistant.systemPrompt({ title: state.settings.title, address: state.settings.address, language, units: state.settings.units, notes: cfg.notes, zone: process.env.TZ || undefined, canAct });
    if (cfg.provider === 'demo') await assistant.demoAnswer({ history, hf: assistantView, emit, confirm, address: state.settings.address });
    else await assistant.answer(cfg, { history, system, hf: assistantView, emit, signal: stop.signal, confirm, tools: [...assistant.TOOLS, ...assistant.ACTION_TOOLS] });
  } catch (e) {
    if (!e?.stopped) emit({ t: 'error', message: e instanceof Error && e.message ? e.message.slice(0, 400) : 'The assistant could not answer' });
  }
  res.end();
}

// Questions from the Telegram chat that alerts go to (when "Answer questions in this chat" is on). That chat is the
// owner's, but nobody there can approve a change, so the assistant only looks things up.
const telegramChatOn = () => {
  const a = state.settings.alerts;
  return alertsOn() && a.kind === 'telegram' && a.chat && !!a.token && !!a.chatId && !!assistantConfig();
};
const telegramChat = new TelegramChat({
  getConfig: () => state.settings.alerts,
  enabled: telegramChatOn,
  ask: async (history) => {
    const cfg = assistantConfig();
    let said = '';
    const emit = (e) => { if (e.t === 'text') said += e.v; else if (e.t === 'error') throw new Error(e.message); };
    if (cfg.provider === 'demo') await assistant.demoAnswer({ history, hf: assistantView, emit, address: state.settings.address });
    else {
      const system = `${assistant.systemPrompt({ title: state.settings.title, address: state.settings.address, units: state.settings.units, notes: cfg.notes, zone: process.env.TZ || undefined })}\nThis chat is in Telegram: plain text, short answers. Changes (pausing, adding widgets, rules) are made in the dashboard.`;
      await assistant.answer(cfg, { history, system, hf: assistantView, emit, tools: assistant.TOOLS });
    }
    return said;
  },
});
telegramChat.start();

// ---------- routes ----------
const handleWidgets = widgetRoutes({
  getState: () => state, persist, engine, registry, authed, send, fail, readJson,
});

function redirectUri(req) {
  const host = String(req.headers.host || '');
  if (!/^[a-z0-9.:[\]-]+$/i.test(host)) return null;
  return `${isHttps(req) ? 'https' : 'http'}://${host}/api/auth/oidc/callback`;
}
// The sign-in in progress is tied to this browser by a cookie. SameSite=Lax, because the provider sends the
// browser back with a cross-site redirect, on which Strict cookies are not sent.
function oidcCookie(req, value, maxAge) {
  return `hf_oidc=${value}; Path=/api/auth/oidc; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${isHttps(req) ? '; Secure' : ''}`;
}
// Starting a sign-in is open to anyone: limit it per address so pending sign-ins can't be crowded out.
const oidcStarts = new Map(); // throttle key -> { n, since }
function oidcStartAllowed(ip) {
  const k = auth.throttleKey(ip);
  const now = Date.now();
  const e = oidcStarts.get(k);
  if (!e || now - e.since > 60000) { oidcStarts.set(k, { n: 1, since: now }); if (oidcStarts.size > 5000) oidcStarts.clear(); return true; }
  return ++e.n <= 20;
}
const oidcReady = () => state.settings.oidc.enabled && !!state.settings.oidc.issuer && !!state.settings.oidc.clientId;
const safeNext = (v) => (v === '/admin' || v === '/wall' ? v : '/');

async function api(req, res, url) {
  const p = url.pathname;
  const m = req.method;

  if (m !== 'GET' && !sameOrigin(req, p)) return fail(res, 403, 'Cross-site request blocked');

  if (p === '/api/session' && m === 'GET') {
    return send(res, 200, {
      authenticated: authed(req), needsSetup: !state.admin, requireLogin: state.settings.requireLogin,
      oidc: oidcReady() ? { label: state.settings.oidc.label || 'single sign-on' } : null,
      proxyUser: headerUser(req) || null,
    });
  }

  if (p === '/api/dashboard' && m === 'GET') {
    const admin = authed(req);
    if (state.settings.requireLogin && !admin) return fail(res, 401, 'Sign in required');
    statusChecker.touch();
    return send(res, 200, {
      settings: publicView(state.settings),
      apps: withStatus(allApps({ includeHidden: false })),
      bookmarks: (discovery.demo && !state.bookmarks.length ? demoBookmarks() : [...state.bookmarks]).sort((a, b) => a.order - b.order || a.name.localeCompare(b.name)),
      system: state.settings.showSystem && discovery.system ? { ...discovery.system, live: await hostStats({ demo: discovery.demo }) } : null,
      needsSetup: !state.admin,
      admin,
      assistant: assistantAllowed(req),
      assistantModels: assistantAllowed(req) ? assistantModels() : [],
      serviceSearch: serviceSearchAllowed(req),
      wallControls: wallControlsAllowed(req),
    });
  }

  // The buttons on wall cards. Tapping one on the wall, and confirming there, is the approval: the wall is a screen
  // in your home, and the owner chose who may use them (Dashboard → Wall display → Controls).
  if (p === '/api/wall/action' && m === 'POST') {
    if (!wallControlsAllowed(req)) return fail(res, 403, 'Controls are off on the wall display');
    if (!wallActionRateOk(clientIp(req))) return fail(res, 429, 'Too many at once. Try again in a minute.');
    const body = await readJson(req);
    const w = engine.widgets().find((x) => x.id === body.widgetId);
    const type = w && registry.getType(w.type);
    const action = type?.actions?.[body.action];
    if (!action) return fail(res, 404, 'That widget has no such control');
    const args = cleanArgs(action, body.minutes != null ? { minutes: body.minutes } : {});
    if (args instanceof Error) return fail(res, 400, args.message);
    try {
      const message = await engine.act(w.id, body.action, args);
      console.log(`[butler] wall: ${action.describe(args)} (${w.title || type.name})`);
      return send(res, 200, { ok: true, message });
    } catch (e) { return fail(res, 502, e.message || 'It did not work'); }
  }

  if (p === '/api/live' && m === 'GET') {
    if (state.settings.requireLogin && !authed(req)) return fail(res, 401, 'Sign in required');
    if (!liveHub.handle(req, res, SECURITY_HEADERS)) return fail(res, 503, 'Too many open dashboards');
    return;
  }

  if (p === '/api/assistant' && m === 'POST') return assistantChat(req, res);
  if (p === '/api/assistant/confirm' && m === 'POST') {
    if (!authed(req)) return fail(res, 401, 'Sign in as an admin to approve changes');
    const { id, approve } = await readJson(req);
    const done = typeof id === 'string' ? approvals.get(id) : null;
    if (!done) return fail(res, 404, 'That request is no longer waiting');
    done(approve === true, approve === true ? '' : 'declined');
    return send(res, 200, { ok: true });
  }

  if (p === '/api/search/services' && m === 'GET') {
    if (!serviceSearchAllowed(req)) return fail(res, 401, 'Sign in to search inside your services');
    const term = cleanTerm(url.searchParams.get('q'));
    if (!term) return send(res, 200, { services: [] });
    const found = await engine.search(term);
    return send(res, 200, { services: found.map((r) => ({ ...r, icon: registry.getType(r.type)?.icon || '' })) }, { 'Cache-Control': 'no-store' });
  }

  if (p === '/api/search/suggest' && m === 'GET') {
    if (state.settings.requireLogin && !authed(req)) return fail(res, 401, 'Sign in required');
    const view = publicView(state.settings).search;
    if (!view.suggestions) return send(res, 200, []);
    return send(res, 200, await suggest(view.engine, url.searchParams.get('q')));
  }

  // ---- single sign-on ----
  if (p === '/api/auth/oidc/start' && m === 'GET') {
    if (!oidcReady()) return fail(res, 404, 'Single sign-on is not set up');
    const uri = redirectUri(req);
    if (!uri) return fail(res, 400, 'Bad host');
    if (!oidcStartAllowed(clientIp(req))) return redirect(res, `/admin?sso_error=${encodeURIComponent('Too many sign-in attempts. Wait a minute.')}`);
    try {
      const { url: to, binding } = await oidc.beginLogin(state.settings.oidc, { redirectUri: uri, next: safeNext(url.searchParams.get('next')) });
      return redirect(res, to, { 'Set-Cookie': oidcCookie(req, binding, 600) });
    } catch (e) {
      console.warn(`[butler] single sign-on: ${e.message}`);
      return redirect(res, `/admin?sso_error=${encodeURIComponent('Could not reach the sign-in provider')}`);
    }
  }
  if (p === '/api/auth/oidc/callback' && m === 'GET') {
    if (!oidcReady()) return fail(res, 404, 'Single sign-on is not set up');
    const ip = clientIp(req);
    const wait = auth.throttleAttempt(ip);
    if (wait) return redirect(res, `/admin?sso_error=${encodeURIComponent(`Too many attempts. Try again in ${wait}s.`)}`);
    try {
      const r = await oidc.finishLogin(state.settings.oidc, url.searchParams, { binding: getCookie(req, 'hf_oidc') });
      auth.throttleClear(ip);
      console.log(`[butler] ${r.user} signed in with single sign-on`);
      return redirect(res, r.next, { 'Set-Cookie': [sessionCookie(req, auth.createSession(), auth.SESSION_TTL_MS / 1000), oidcCookie(req, '', 0)] });
    } catch (e) {
      console.warn(`[butler] single sign-on failed: ${e.message}`);
      return redirect(res, `/admin?sso_error=${encodeURIComponent(e.message)}`, { 'Set-Cookie': oidcCookie(req, '', 0) });
    }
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
    if ('address' in body) state.settings.address = cleanAddress(body.address);   // how Butler will address you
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
    auth.destroySession(getCookie(req, 'hf_session'));
    return send(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie(req, '', 0) });
  }

  // ---- notes widget: anyone may read it with the dashboard, only the admin may change it ----
  const notesMatch = p.match(/^\/api\/notes\/([\w-]{1,80})$/);
  if (notesMatch && m === 'PUT') {
    if (!authed(req)) return fail(res, 401, 'Sign in to edit notes');
    const w = state.widgets.find((x) => x.id === notesMatch[1] && x.type === 'notes');
    if (!w) return fail(res, 404, 'Notes widget not found');
    // Partial update: the note view sends { text }, the to-do view sends { items }.
    const b = await readJson(req, 256 * 1024);
    const old = state.notes[w.id] || { text: '', items: [] };
    state.notes[w.id] = cleanNotes({ text: 'text' in b ? b.text : old.text, items: 'items' in b ? b.items : old.items });
    persist();
    return send(res, 200, state.notes[w.id]);
  }

  if (await handleWidgets(req, res, url)) return;

  // ---- everything below requires an admin session ----
  if (!p.startsWith('/api/admin/')) return fail(res, 404, 'Not found');
  if (!authed(req)) return fail(res, 401, 'Sign in required');

  if (p === '/api/admin/state' && m === 'GET') {
    return send(res, 200, {
      settings: adminView(state.settings), apps: withStatus(allApps({ includeHidden: true }), { history: true }), status: discovery.status,
      alertError: alertsOn() ? alertMonitor.lastError || ruleMonitor.lastError || (telegramChatOn() ? telegramChat.lastError : null) : null,
      bookmarks: state.bookmarks, redirectUri: redirectUri(req), trustProxy: TRUST_PROXY,
    });
  }

  if (p === '/api/admin/geocode' && m === 'GET') {
    if (discovery.demo) {
      return send(res, 200, [{ name: 'Amsterdam', country: 'Netherlands', admin1: 'North Holland', lat: 52.37403, lon: 4.88969 }, { name: 'Amsterdam', country: 'United States', admin1: 'New York', lat: 42.93869, lon: -74.18847 }]);
    }
    try { return send(res, 200, await geocode(geocodeHttp, url.searchParams.get('q'))); }
    catch { return fail(res, 502, 'Could not search for places right now'); }
  }

  if (p === '/api/admin/settings' && m === 'PUT') {
    const { settings, errors } = applySettings(state.settings, await readJson(req));
    if (errors.length) return fail(res, 400, errors.join('. '));
    state.settings = settings;
    persist();
    await discovery.refresh({ force: true });
    return send(res, 200, { settings: adminView(state.settings), status: discovery.status });
  }

  if (p === '/api/admin/rules' && m === 'GET') return send(res, 200, { rules: activeRules().map(ruleView) });
  if (p.startsWith('/api/admin/rules/') && (m === 'DELETE' || m === 'PATCH')) {
    const id = decodeURIComponent(p.slice('/api/admin/rules/'.length));
    const rule = state.rules.find((x) => x.id === id);
    if (!rule) return fail(res, 404, 'No such rule');
    if (m === 'DELETE') state.rules = state.rules.filter((x) => x.id !== id);
    else { const b = await readJson(req); if (typeof b.enabled === 'boolean') rule.enabled = b.enabled; }
    persist();
    return send(res, 200, { rules: activeRules().map(ruleView) });
  }

  if (p === '/api/admin/alerts/test' && m === 'POST') {
    // Sends a test with what the form holds now, saved or not; an empty token field uses the saved one.
    const { settings, errors } = applySettings(state.settings, { alerts: { ...(await readJson(req)), enabled: true } });
    if (errors.length) return fail(res, 400, errors.join('. '));
    try { await sendAlert(settings.alerts, testMessage()); }
    catch (e) { return fail(res, 502, `Not sent: ${e.message}`); }
    return send(res, 200, { ok: true });
  }

  if (p === '/api/admin/assistant/test' && m === 'POST') {
    // Tries what the form holds now, saved or not; an empty key field uses the saved one (for the same server).
    const { settings, errors } = applySettings(state.settings, { assistant: { ...(await readJson(req)), enabled: true } });
    if (errors.length) return fail(res, 400, errors.join('. '));
    try { return send(res, 200, { ok: true, reply: await assistant.ping(settings.assistant) }); }
    catch (e) { return fail(res, 502, e.message || 'No answer'); }
  }

  if (p === '/api/admin/discover' && m === 'POST') {
    await discovery.refresh({ force: true });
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
    } else if (DISCOVERED.test(id)) {
      // Discovered apps: edits are stored as overrides; DELETE resets to detected values.
      if (m === 'DELETE') { delete state.overrides[id]; persist(); return send(res, 200, { ok: true }); }
      if (m === 'PUT') {
        const { fields, errors } = appFields(await readJson(req), { requireCore: false });
        if (errors.length) return fail(res, 400, errors.join('. '));
        const o = { ...(state.overrides[id] || {}), ...fields };
        for (const k of Object.keys(o)) if (o[k] === '' || (o[k] === false && k !== 'check')) delete o[k];
        if (o.order === 100) delete o.order;
        if (o.check === true) delete o.check;
        if (Object.keys(o).length) state.overrides[id] = o; else delete state.overrides[id];
        persist();
        return send(res, 200, { ok: true });
      }
    }
    return fail(res, 404, 'Not found');
  }

  // ---- bookmarks ----
  if (p === '/api/admin/bookmarks' && m === 'POST') {
    if (state.bookmarks.length >= MAX_BOOKMARK_GROUPS) return fail(res, 400, `You can add at most ${MAX_BOOKMARK_GROUPS} bookmark groups`);
    const body = await readJson(req, 256 * 1024);
    const { group, errors } = cleanBookmarkGroup(body, { order: state.bookmarks.reduce((mx, b) => Math.max(mx, b.order + 1), 0) });
    if (errors.length) return fail(res, 400, errors.join('. '));
    state.bookmarks.push(group); persist();
    return send(res, 201, group);
  }
  const bmMatch = p.match(/^\/api\/admin\/bookmarks\/([\w-]{1,80})$/);
  if (bmMatch) {
    const idx = state.bookmarks.findIndex((b) => b.id === bmMatch[1]);
    if (idx < 0) return fail(res, 404, 'Bookmark group not found');
    if (m === 'DELETE') { state.bookmarks.splice(idx, 1); persist(); return send(res, 200, { ok: true }); }
    if (m === 'PUT') {
      const { group, errors } = cleanBookmarkGroup(await readJson(req, 256 * 1024), state.bookmarks[idx]);
      if (errors.length) return fail(res, 400, errors.join('. '));
      state.bookmarks[idx] = group; persist();
      return send(res, 200, group);
    }
    return fail(res, 405, 'Method not allowed');
  }

  // ---- rename an app group everywhere (merges into an existing group of that name) ----
  if (p === '/api/admin/groups/rename' && m === 'POST') {
    const b = await readJson(req, 4096);
    const r = renameGroup(state, typeof b.from === 'string' ? b.from : '', b.to);
    if (r.error) return fail(res, 400, r.error);
    persist();
    return send(res, 200, { name: r.name, settings: adminView(state.settings) });
  }

  // ---- add an empty group, or remove one (its apps move to another group) ----
  if (p === '/api/admin/groups' && m === 'POST') {
    const b = await readJson(req, 4096);
    const r = addGroup(state, b.name);
    if (r.error) return fail(res, 400, r.error);
    // Put it on the page it was added from (groups on no page show on the first).
    const page = state.settings.pages.find((pg) => pg.id === b.page);
    if (page && page !== state.settings.pages[0] && !page.groups.some((g) => g.toLowerCase() === r.name.toLowerCase()) && page.groups.length < 100) {
      for (const pg of state.settings.pages) pg.groups = pg.groups.filter((g) => g.toLowerCase() !== r.name.toLowerCase());
      page.groups.push(r.name);
    }
    persist();
    return send(res, 200, { name: r.name, settings: adminView(state.settings) });
  }
  if (p === '/api/admin/groups/remove' && m === 'POST') {
    const b = await readJson(req, 4096);
    const r = removeGroup(state, typeof b.name === 'string' ? b.name : '', typeof b.into === 'string' ? b.into : undefined);
    if (r.error) return fail(res, 400, r.error);
    persist();
    return send(res, 200, { name: r.name, settings: adminView(state.settings) });
  }

  // ---- layout from the dashboard's edit mode: order and group of tiles, order of widgets and bookmarks ----
  if (p === '/api/admin/layout' && m === 'POST') {
    const b = await readJson(req, 256 * 1024);
    const known = new Map(allApps({ includeHidden: true }).map((a) => [a.id, a]));
    for (const item of (Array.isArray(b.apps) ? b.apps : []).slice(0, 2000)) {
      if (!item || typeof item.id !== 'string' || !known.has(item.id)) continue;
      const { fields } = appFields({ order: item.order, ...(typeof item.group === 'string' ? { group: item.group } : {}) }, { requireCore: false });
      if (item.id.startsWith('manual:')) {
        const a = state.apps.find((x) => x.id === item.id);
        if (a) Object.assign(a, fields);
      } else if (DISCOVERED.test(item.id)) {
        const o = { ...(state.overrides[item.id] || {}), ...fields };
        if (o.group && o.group === known.get(item.id).detected?.group) delete o.group;
        if (o.group === '') delete o.group;
        state.overrides[item.id] = o;
      }
    }
    const reorder = (items, ids) => {
      if (!Array.isArray(ids)) return;
      const pos = new Map(ids.filter((id) => typeof id === 'string').map((id, i) => [id, i]));
      [...items].sort((x, y) => (pos.get(x.id) ?? Infinity) - (pos.get(y.id) ?? Infinity) || (x.order ?? 0) - (y.order ?? 0))
        .forEach((x, i) => { x.order = i; });
    };
    reorder(state.widgets, b.widgets);
    reorder(state.bookmarks, b.bookmarks);
    // Moves to another page (dropped on a navbar tab, or a group's page picker). '' = the first page.
    const pageIds = new Set(state.settings.pages.map((p) => p.id));
    const pageOk = (v) => typeof v === 'string' && (v === '' || pageIds.has(v));
    for (const [id, pg] of Object.entries(b.widgetPages && typeof b.widgetPages === 'object' ? b.widgetPages : {}).slice(0, 200)) {
      const w = state.widgets.find((x) => x.id === id);
      if (w && pageOk(pg)) w.page = pg === state.settings.pages[0]?.id ? '' : pg;
    }
    for (const [id, pg] of Object.entries(b.bookmarkPages && typeof b.bookmarkPages === 'object' ? b.bookmarkPages : {}).slice(0, 200)) {
      const g = state.bookmarks.find((x) => x.id === id);
      if (g && pageOk(pg)) g.page = pg === state.settings.pages[0]?.id ? '' : pg;
    }
    for (const [group, pg] of Object.entries(b.groupPages && typeof b.groupPages === 'object' ? b.groupPages : {}).slice(0, 200)) {
      const name = str(group, 40);
      if (!name || !pageOk(pg)) continue;
      // a group lives on one page: take it off the others first
      for (const p of state.settings.pages) p.groups = p.groups.filter((x) => x.toLowerCase() !== name.toLowerCase());
      const target = state.settings.pages.find((p) => p.id === pg) || state.settings.pages[0];
      if (target && target.groups.length < 100) target.groups.push(name);
    }
    // Group widths set with the resize handle in edit mode.
    if (b.groupSizes && typeof b.groupSizes === 'object') {
      state.settings.groupSizes = cleanGroupSizes({ ...state.settings.groupSizes, ...b.groupSizes });
    }
    // Groups dragged into a new order, and groups made into folders (or back), checked like an admin-page save.
    const groupPatch = {};
    if (Array.isArray(b.groupOrder)) groupPatch.groupOrder = b.groupOrder;
    if (Array.isArray(b.groupFolders)) groupPatch.groupFolders = b.groupFolders;
    if (Object.keys(groupPatch).length) {
      const { settings } = applySettings(state.settings, groupPatch);
      if ('groupOrder' in groupPatch) state.settings.groupOrder = settings.groupOrder;
      if ('groupFolders' in groupPatch) state.settings.groupFolders = settings.groupFolders;
    }
    persist();
    return send(res, 200, { ok: true });
  }

  // ---- wallpaper upload ----
  if (p === '/api/admin/wallpaper' && m === 'POST') {
    // the raw file as the body (see sameOrigin); checked and size-capped while it streams to disk
    if (req.headers['content-type'] !== 'application/octet-stream') return fail(res, 400, 'Send the file itself');
    const name = await saveWallpaperStream(req);
    state.settings.wallImage = name;
    state.settings.wallpaper = 'custom';
    persist();
    pruneWallpapers(name);
    return send(res, 200, { settings: adminView(state.settings) });
  }
  if (p === '/api/admin/wallpaper' && m === 'DELETE') {
    state.settings.wallImage = '';
    if (state.settings.wallpaper === 'custom' && !state.settings.wallpaperUrl) state.settings.wallpaper = 'aurora';
    persist();
    pruneWallpapers('');
    return send(res, 200, { settings: adminView(state.settings) });
  }

  // ---- backup ----
  if (p === '/api/admin/backup' && m === 'GET') {
    const withSecrets = url.searchParams.get('secrets') === '1';
    const day = new Date().toISOString().slice(0, 10);
    return send(res, 200, JSON.stringify(createBackup(state, { includeSecrets: withSecrets }), null, 2), {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="butler-backup-${day}${withSecrets ? '-with-secrets' : ''}.json"`,
    });
  }
  if (p === '/api/admin/restore' && m === 'POST') {
    const { state: next, errors, warnings } = restoreBackup(state, await readJson(req, 8 * 1024 * 1024), { getType: registry.getType });
    if (!next) return fail(res, 400, errors.join('. '));
    state = next;
    persist();
    for (const w of engine.widgets()) engine.forget(w.id);
    await discovery.refresh({ force: true });
    return send(res, 200, { ok: true, warnings });
  }

  // ---- import another dashboard's config (Homepage, Dashy, Heimdall, Homarr): a preview, then the real thing ----
  if (p === '/api/admin/import' && m === 'POST') {
    const b = await readJson(req, 4 * 1024 * 1024);
    let r;
    const existing = allApps({ includeHidden: true }).map((a) => a.url).filter(Boolean);
    try { r = readDashboard(b.kind, { main: b.main, bookmarks: typeof b.bookmarks === 'string' ? b.bookmarks : '' }, { existing }); }
    catch (e) { return fail(res, 400, e.message); }
    if (b.apply !== true) return send(res, 200, r);
    let apps = 0;
    for (const g of r.groups) {
      for (const a of g.apps) {
        if (state.apps.length >= 500) break;
        const { fields, errors } = appFields({ ...a, group: g.name }, { requireCore: true });
        if (errors.length) continue;
        state.apps.push({ id: `manual:${crypto.randomUUID()}`, group: '', icon: '', description: '', order: 100, hidden: false, ...fields });
        apps++;
      }
    }
    let groups = 0;
    for (const bm of r.bookmarks) {
      if (state.bookmarks.length >= MAX_BOOKMARK_GROUPS) break;
      const { group, errors } = cleanBookmarkGroup(bm, { order: state.bookmarks.reduce((mx, x) => Math.max(mx, x.order + 1), 0) });
      if (errors.length) continue;
      state.bookmarks.push(group);
      groups++;
    }
    persist();
    return send(res, 200, { ...r, added: { apps, bookmarks: groups } });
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

// ---------- generated files ----------
function customCss() {
  return `/* Generated from Admin → Appearance */\n${themeCss(state.settings)}${state.settings.customCss || ''}`;
}

// The dashboard and admin pages get the theme's attributes on <html> before anything renders, so they never
// flash the default look while the scripts load.
const escAttr = (v) => String(v).replace(/[&"<>]/g, (c) => ({ '&': '&amp;', '"': '&quot;', '<': '&lt;', '>': '&gt;' })[c]);
function themed(html) {
  const s = state.settings;
  const { attrs } = themeParts(s);
  const all = { ...attrs, 'data-nav': ['bottom', 'side', 'top'].includes(s.navPosition) ? s.navPosition : 'bottom', 'data-width': PAGE_WIDTHS.includes(s.pageWidth) ? s.pageWidth : 'standard', 'data-widgets': WIDGET_POSITIONS.includes(s.widgetsPosition) ? s.widgetsPosition : 'top', 'data-lang': publicView(s).language };
  const text = Object.entries(all).map(([k, v]) => ` ${k}="${escAttr(v)}"`).join('');
  return html.toString('utf8').replace('<html lang="en">', `<html lang="en"${text}>`);
}

function manifest() {
  const s = state.settings;
  return JSON.stringify({
    name: s.title || 'Butler', short_name: (s.title || 'Butler').slice(0, 12), id: '/',
    start_url: s.startPage ? `/#${s.startPage}` : '/', scope: '/', display: 'standalone',
    background_color: '#0b0d1a', theme_color: '#0b0d1a', description: 'Your homelab start page',
    icons: [
      { src: '/icons-app/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icons-app/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icons-app/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  });
}

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
};

function serveStatic(req, res, url) {
  const PAGES = { '/': '/index.html', '/admin': '/admin.html', '/wall': '/wall.html' };
  let rel = PAGES[url.pathname] || url.pathname;
  let file;
  try { file = path.join(PUBLIC_DIR, path.normalize(decodeURIComponent(rel))); } catch { return fail(res, 400, 'Bad path'); }
  if (!file.startsWith(PUBLIC_DIR + path.sep)) return fail(res, 403, 'Forbidden');
  fs.readFile(file, (err, data) => {
    if (err) return send(res, 404, 'Not found', { 'Content-Type': 'text/plain' });
    const page = Object.values(PAGES).includes(rel);
    // fonts never change under the same name: cache them for good
    const cache = path.extname(file) === '.woff2' ? 'public, max-age=31536000, immutable' : 'no-cache';
    send(res, 200, page ? themed(data) : data, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': cache });
  });
}

// GET /icons/site/<app id>: the icon from an app's own website. Only addresses of apps on the dashboard are
// fetched, so nobody can make Butler request an address of their choosing.
const SITE_ICON_HEADERS = { 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox", 'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'same-origin' };
async function siteIconRequest(req, res, pathname) {
  if (state.settings.requireLogin && !authed(req)) return fail(res, 401, 'Sign in required');
  const none = () => send(res, 404, 'Not found', { ...SITE_ICON_HEADERS, 'Content-Type': 'text/plain', 'Cache-Control': 'public, max-age=3600' });
  let id;
  try { id = decodeURIComponent(pathname.slice('/icons/site/'.length)); } catch { return none(); }
  const app = id.length <= 200 ? allApps({ includeHidden: false }).find((a) => a.id === id) : null;
  let target = app?.url || '';
  if (target.includes('{host}')) target = state.settings.publicHost ? target.replaceAll('{host}', state.settings.publicHost) : '';
  if (!/^https?:\/\//i.test(target)) return none();
  const icon = await siteIcon(target);
  if (!icon) return none();
  return send(res, 200, req.method === 'HEAD' ? '' : icon.body, { ...SITE_ICON_HEADERS, 'Content-Type': icon.type, 'Cache-Control': 'public, max-age=86400' });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    if (req.method !== 'GET' && req.method !== 'HEAD') return fail(res, 405, 'Method not allowed');
    if (url.pathname.startsWith('/icons/site/')) return await siteIconRequest(req, res, url.pathname);
    if (url.pathname.startsWith('/icons/')) return await handleIconRequest(req, res, url.pathname);
    if (url.pathname === '/healthz') return send(res, 200, 'ok', { 'Content-Type': 'text/plain' });
    if (url.pathname.startsWith('/wallpaper/')) {
      if (state.settings.requireLogin && !authed(req)) return fail(res, 401, 'Sign in required');
      const sent = serveWallpaper(req, res, url.pathname.slice('/wallpaper/'.length),
        { ...SECURITY_HEADERS, 'Cache-Control': 'private, max-age=31536000, immutable', 'Content-Security-Policy': "default-src 'none'; sandbox" });
      if (!sent) return send(res, 404, 'Not found', { 'Content-Type': 'text/plain' });
      return;
    }
    if (url.pathname === '/custom.css') return send(res, 200, customCss(), { 'Content-Type': 'text/css; charset=utf-8', 'Cache-Control': 'no-cache' });
    if (url.pathname === '/manifest.webmanifest') return send(res, 200, manifest(), { 'Content-Type': 'application/manifest+json', 'Cache-Control': 'no-cache' });
    serveStatic(req, res, url);
  } catch (e) {
    if (!res.headersSent) fail(res, e.status || 500, e.status ? e.message : 'Server error');
    if (!e.status) console.error(e);
  }
});

server.listen(PORT, () => console.log(`[butler] listening on :${PORT}${discovery.demo ? ' (demo mode)' : ''}`));
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { saveHistory(); telegramChat.stop(); liveHub.close(); server.close(); process.exit(0); });
