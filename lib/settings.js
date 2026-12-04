// Checks a settings update from the admin page and applies it to a copy of the current settings.
// Secrets (API keys, passwords, client secrets) are write-only: an empty value keeps the saved one,
// and `clear<Name>: true` removes it.
import { cleanAddress } from '../public/js/address.js';
import { randomUUID } from 'node:crypto';
import { str, validUrl, validHost } from './validate.js';
import { WALLPAPERS, themeOf } from '../public/js/theme.js';
import { ALERT_KINDS } from './alerts.js';
import { CHAT_ID, DEFAULT_API as TELEGRAM_API } from './telegram.js';
import { OPS } from '../public/js/conditions.js';
import { SHOW } from '../public/js/wall-logic.js';
import { PROVIDERS } from './assistant.js';
import { LANGUAGES } from '../public/js/languages.js';

export { WALLPAPERS };
export const SEARCH_ENGINES = {
  duckduckgo: { name: 'DuckDuckGo', url: 'https://duckduckgo.com/?q=%s' },
  google: { name: 'Google', url: 'https://www.google.com/search?q=%s' },
  bing: { name: 'Bing', url: 'https://www.bing.com/search?q=%s' },
  brave: { name: 'Brave Search', url: 'https://search.brave.com/search?q=%s' },
  startpage: { name: 'Startpage', url: 'https://www.startpage.com/do/search?q=%s' },
  kagi: { name: 'Kagi', url: 'https://kagi.com/search?q=%s' },
  custom: { name: 'Custom', url: '' },
  off: { name: 'Off', url: '' },
};
export const MAX_CSS = 20000;
export const NAV_POSITIONS = ['bottom', 'side', 'top'];
// Icons a page can have in the navbar (drawn by public/js/page-icons.js).
export const PAGE_ICONS = ['home', 'film', 'music', 'download', 'wifi', 'shield', 'activity', 'server', 'cpu', 'image', 'folder',
  'house', 'bulb', 'camera', 'wrench', 'code', 'book', 'chart', 'cloud', 'gamepad', 'star', 'heart', 'globe', 'grid'];

// A sensible icon for a page name, so new pages look right before anyone picks one.
export function guessPageIcon(name) {
  const n = String(name || '').toLowerCase();
  const rules = [
    [/smart|iot|automation|assistant|hass/, 'house'], [/home|start|overview|main|dash/, 'home'], [/media|movie|film|tv|video|stream|plex|jelly/, 'film'], [/music|audio|podcast|book/, n.includes('book') ? 'book' : 'music'],
    [/download|torrent|usenet|arr/, 'download'], [/network|net|dns|vpn|wifi|proxy/, 'wifi'], [/secur|auth|vault|password/, 'shield'],
    [/monitor|status|uptime|health|log/, 'activity'], [/server|infra|lab|proxmox|nas|docker|system/, 'server'], [/photo|image|picture|gallery/, 'image'],
    [/file|doc|paper|storage|backup/, 'folder'], [/camera|cctv|nvr|frigate/, 'camera'],
    [/tool|util|admin/, 'wrench'], [/dev|code|git/, 'code'], [/finance|budget|money|stat/, 'chart'], [/cloud/, 'cloud'], [/game/, 'gamepad'],
    [/ai|llm|chat/, 'cpu'], [/fav|star/, 'star'], [/web|link|bookmark/, 'globe'],
  ];
  return (rules.find(([re]) => re.test(n)) || [null, 'grid'])[1];
}
const MAX_PAGES = 12;

export const PAGE_WIDTHS = ['narrow', 'standard', 'wide', 'full'];
export const WIDGET_POSITIONS = ['top', 'left', 'right'];
export const GROUP_SPANS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]; // columns (one app tile wide) set by hand
export function cleanGroupSizes(v) {
  const o = v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  return Object.fromEntries(Object.entries(o).slice(0, 200)
    .map(([k, n]) => [String(k).trim().toLowerCase().slice(0, 40), Number(n)])
    .filter(([k, n]) => k && GROUP_SPANS.includes(n)));
}
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const bool = (v) => v === true;
const list = (v, max, len) => (Array.isArray(v) ? v : typeof v === 'string' ? v.split(/[\n,]/) : [])
  .map((x) => str(x, len)).filter(Boolean).slice(0, max);

// URL of a service Butler calls itself: http(s), no {host}, no credentials inside.
function serviceUrl(v, label, errors) {
  const u = validUrl(v);
  if (u === null || (u && u.includes('{host}'))) { errors.push(`${label} must be an http:// or https:// URL`); return null; }
  if (u) {
    const p = new URL(u);
    if (p.username || p.password) { errors.push(`${label}: put the username and password in their own fields`); return null; }
  }
  return u.replace(/\/+$/, '');
}

function secret(target, key, b, clearKey) {
  if (typeof b[key] === 'string' && b[key].trim()) target[key] = b[key].trim().slice(0, 1024);
  if (b[clearKey] === true) target[key] = '';
}

export const slugId = (name) => String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30);

export function cleanPages(raw, errors = []) {
  if (!Array.isArray(raw)) { errors.push('Pages must be a list'); return []; }
  const out = [];
  const ids = new Set();
  for (const p of raw.slice(0, MAX_PAGES)) {
    const o = obj(p);
    const name = str(o.name, 40);
    if (!name) { errors.push('Every page needs a name'); continue; }
    let id = typeof o.id === 'string' && /^[a-z0-9-]{1,30}$/.test(o.id) ? o.id : slugId(name) || randomUUID().slice(0, 8);
    while (ids.has(id)) id = `${id}-2`.slice(-30);
    ids.add(id);
    const icon = PAGE_ICONS.includes(o.icon) ? o.icon : guessPageIcon(name);
    out.push({ id, name, icon, groups: list(o.groups, 100, 40) });
  }
  return out;
}

export function applySettings(current, body) {
  const b = obj(body);
  const s = structuredClone(current);
  const errors = [];

  if ('title' in b) s.title = str(b.title, 60) || 'Home';
  if ('address' in b) s.address = cleanAddress(b.address);
  if ('publicHost' in b) { const h = validHost(b.publicHost); if (h === null) errors.push('Public host should be a hostname or IP'); else s.publicHost = h; }
  for (const k of ['openInNewTab', 'requireLogin', 'showSystem', 'showWidgets', 'statusChecks', 'groupsSideBySide']) if (k in b) s[k] = bool(b[k]);
  if ('units' in b && ['metric', 'imperial'].includes(b.units)) s.units = b.units;
  if ('language' in b && (b.language === 'auto' || Object.hasOwn(LANGUAGES, b.language))) s.language = b.language;
  if ('wallpaper' in b && WALLPAPERS.includes(b.wallpaper)) s.wallpaper = b.wallpaper;
  if ('wallpaperUrl' in b) { const u = validUrl(b.wallpaperUrl); if (u === null) errors.push('Wallpaper must be an http(s) URL'); else s.wallpaperUrl = u; }
  if ('groupOrder' in b && Array.isArray(b.groupOrder)) s.groupOrder = list(b.groupOrder, 100, 40);
  if ('groupFolders' in b) s.groupFolders = list(b.groupFolders, 100, 40);
  if ('customGroups' in b) s.customGroups = list(b.customGroups, 100, 40);
  if ('groupSizes' in b) s.groupSizes = cleanGroupSizes(b.groupSizes);
  if ('pageWidth' in b && PAGE_WIDTHS.includes(b.pageWidth)) s.pageWidth = b.pageWidth;
  if ('widgetsPosition' in b && WIDGET_POSITIONS.includes(b.widgetsPosition)) s.widgetsPosition = b.widgetsPosition;
  if ('groupNames' in b) {
    s.groupNames = Object.fromEntries(Object.entries(obj(b.groupNames)).slice(0, 200)
      .map(([k, v]) => [str(k, 40).toLowerCase(), str(v, 40)]).filter(([k, v]) => k && v));
  }

  if ('navPosition' in b && NAV_POSITIONS.includes(b.navPosition)) s.navPosition = b.navPosition;
  // theme: out-of-range numbers are clamped, anything unreadable keeps the current value
  if ('themeMode' in b && ['auto', 'light', 'dark'].includes(b.themeMode)) s.themeMode = b.themeMode;
  if ('wallColors' in b) {
    if (Array.isArray(b.wallColors) && b.wallColors.length === 5 && b.wallColors.every((c) => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c))) s.wallColors = b.wallColors.map((c) => c.toLowerCase());
    else errors.push('Wallpaper colours must be five colours like #1a1446');
  }
  for (const k of ['textFont', 'clockFont', 'clockFormat', 'glassTone']) if (k in b) s[k] = themeOf({ [k]: b[k] })[k];
  if ('wallEffect' in b) s.wallEffect = themeOf({ wallEffect: b.wallEffect, wallMotion: s.wallMotion }).wallEffect;
  if ('clockSeconds' in b) s.clockSeconds = bool(b.clockSeconds);
  for (const k of ['wallBlur', 'wallBrightness', 'glassOpacity', 'glassBlur', 'cornerRadius', 'clockWeight']) {
    if (k in b && Number.isFinite(Number(b[k]))) s[k] = themeOf({ [k]: b[k] })[k];
  }
  if ('wallMotion' in b) s.wallMotion = bool(b.wallMotion);
  if ('accent' in b) {
    const a = str(b.accent, 7).toLowerCase();
    if (a && !/^#[0-9a-f]{6}$/.test(a)) errors.push('Accent colour must look like #0a84ff'); else s.accent = a;
  }
  if ('customCss' in b) {
    const css = typeof b.customCss === 'string' ? b.customCss : '';
    if (css.length > MAX_CSS) errors.push(`Custom CSS can be at most ${MAX_CSS} characters`);
    else if (/<\/?\s*style|@import/i.test(css)) errors.push('Custom CSS cannot contain <style> tags or @import');
    else s.customCss = css;
  }

  if ('pages' in b) s.pages = cleanPages(b.pages, errors);
  if ('startPage' in b) s.startPage = typeof b.startPage === 'string' && s.pages.some((p) => p.id === b.startPage) ? b.startPage : '';
  if (!s.pages.some((p) => p.id === s.startPage)) s.startPage = '';

  if (b.search && typeof b.search === 'object') {
    const q = obj(b.search);
    if ('engine' in q && Object.hasOwn(SEARCH_ENGINES, q.engine)) s.search.engine = q.engine;
    if ('suggestions' in q) s.search.suggestions = bool(q.suggestions);
    if ('customUrl' in q) {
      const u = validUrl(q.customUrl);
      if (u === null || (u && !u.includes('%s'))) errors.push('Custom search URL must be http(s) and contain %s where the search terms go');
      else s.search.customUrl = u;
    }
    if (s.search.engine === 'custom' && !s.search.customUrl) errors.push('Enter a custom search URL');
  }

  if (b.docker && typeof b.docker === 'object') {
    if ('enabled' in b.docker) s.docker.enabled = bool(b.docker.enabled);
    if ('endpoint' in b.docker) {
      const e = str(b.docker.endpoint, 255);
      if (e && !/^(\/[\w./-]+|unix:\/\/\/[\w./-]+|tcp:\/\/[\w.-]+(:\d+)?|https?:\/\/[\w.-]+(:\d+)?)$/.test(e)) errors.push('Docker endpoint must be a socket path or tcp://host:port');
      else s.docker.endpoint = e.replace(/^unix:\/\//, '');
    }
  }

  if (b.truenas && typeof b.truenas === 'object') {
    const t = b.truenas;
    if ('enabled' in t) s.truenas.enabled = bool(t.enabled);
    if ('verifyTls' in t) s.truenas.verifyTls = bool(t.verifyTls);
    if ('host' in t) {
      const h = validHost(str(t.host, 255).replace(/^(wss?|https?):\/\//, '').replace(/\/.*$/, ''));
      if (h === null) errors.push('TrueNAS host should be a hostname or IP'); else s.truenas.host = h;
    }
    secret(s.truenas, 'apiKey', t, 'clearApiKey');
  }

  if (b.traefik && typeof b.traefik === 'object') {
    const t = b.traefik;
    if ('enabled' in t) s.traefik.enabled = bool(t.enabled);
    if ('verifyTls' in t) s.traefik.verifyTls = bool(t.verifyTls);
    if ('url' in t) { const u = serviceUrl(t.url, 'Traefik API URL', errors); if (u !== null) s.traefik.url = u; }
    if ('username' in t) s.traefik.username = str(t.username, 200);
    if ('entrypoints' in t) s.traefik.entrypoints = list(t.entrypoints, 20, 60).join(', ');
    secret(s.traefik, 'password', t, 'clearPassword');
  }

  if (b.npm && typeof b.npm === 'object') {
    const t = b.npm;
    if ('enabled' in t) s.npm.enabled = bool(t.enabled);
    if ('verifyTls' in t) s.npm.verifyTls = bool(t.verifyTls);
    if ('url' in t) { const u = serviceUrl(t.url, 'Nginx Proxy Manager URL', errors); if (u !== null) s.npm.url = u; }
    if ('email' in t) s.npm.email = str(t.email, 200);
    secret(s.npm, 'password', t, 'clearPassword');
  }

  if (b.kubernetes && typeof b.kubernetes === 'object') {
    const t = b.kubernetes;
    if ('enabled' in t) s.kubernetes.enabled = bool(t.enabled);
    if ('verifyTls' in t) s.kubernetes.verifyTls = bool(t.verifyTls);
    if ('apiUrl' in t) { const u = serviceUrl(t.apiUrl, 'Kubernetes API URL', errors); if (u !== null) s.kubernetes.apiUrl = u; }
    secret(s.kubernetes, 'token', t, 'clearToken');
  }

  if (b.oidc && typeof b.oidc === 'object') {
    const o = b.oidc;
    if ('enabled' in o) s.oidc.enabled = bool(o.enabled);
    if ('issuer' in o) { const u = serviceUrl(o.issuer, 'OIDC issuer URL', errors); if (u !== null) s.oidc.issuer = u; }
    if ('clientId' in o) s.oidc.clientId = str(o.clientId, 300);
    if ('label' in o) s.oidc.label = str(o.label, 40);
    if ('allowedUsers' in o) s.oidc.allowedUsers = list(o.allowedUsers, 100, 200);
    if ('allowedGroups' in o) s.oidc.allowedGroups = list(o.allowedGroups, 100, 200);
    secret(s.oidc, 'clientSecret', o, 'clearClientSecret');
    if (s.oidc.enabled && (!s.oidc.issuer || !s.oidc.clientId)) errors.push('Single sign-on needs an issuer URL and a client ID');
  }

  if (b.assistant && typeof b.assistant === 'object') {
    const a = b.assistant;
    const before = { provider: s.assistant.provider, baseUrl: s.assistant.baseUrl };
    if ('enabled' in a) s.assistant.enabled = bool(a.enabled);
    if ('provider' in a && Object.hasOwn(PROVIDERS, a.provider)) s.assistant.provider = a.provider;
    if ('baseUrl' in a) { const u = serviceUrl(a.baseUrl, 'Model server address', errors); if (u !== null) s.assistant.baseUrl = u; }
    if ('model' in a) s.assistant.model = str(a.model, 200);
    // other models on the same server, to switch to in the chat
    if ('models' in a) s.assistant.models = [...new Set(list(a.models, 8, 200))];
    s.assistant.models = (s.assistant.models || []).filter((m) => m !== s.assistant.model);
    if ('access' in a && ['admin', 'everyone'].includes(a.access)) s.assistant.access = a.access;
    if ('notes' in a) s.assistant.notes = str(a.notes, 2000);
    // a key only ever goes to the server it was given for: another provider or address needs it again
    if (s.assistant.provider !== before.provider || s.assistant.baseUrl !== before.baseUrl) s.assistant.apiKey = '';
    secret(s.assistant, 'apiKey', a, 'clearApiKey');
    if (s.assistant.enabled && s.assistant.provider === 'openai' && !s.assistant.model) errors.push('The assistant needs a model name (for Ollama, for example qwen3:8b)');
    if (s.assistant.enabled && s.assistant.provider === 'anthropic' && !s.assistant.apiKey) errors.push('The assistant needs an Anthropic API key');
  }

  if (b.alerts && typeof b.alerts === 'object') {
    const a = b.alerts;
    if ('enabled' in a) s.alerts.enabled = bool(a.enabled);
    if ('kind' in a && Object.hasOwn(ALERT_KINDS, a.kind)) s.alerts.kind = a.kind;
    if ('url' in a) { const u = serviceUrl(a.url, 'Alert URL', errors); if (u !== null) s.alerts.url = u; }
    if ('graceMinutes' in a) { const n = Number(a.graceMinutes); s.alerts.graceMinutes = Number.isFinite(n) ? Math.min(60, Math.max(0, Math.round(n))) : 3; }
    if ('recovery' in a) s.alerts.recovery = bool(a.recovery);
    secret(s.alerts, 'token', a, 'clearToken');
    if ('chatId' in a) {
      const id = str(a.chatId, 40);
      if (id && !CHAT_ID.test(id)) errors.push('The Telegram chat id is a number (like 123456789, or -100… for a group) or a @channelname');
      else s.alerts.chatId = id;
    }
    if ('chat' in a) s.alerts.chat = bool(a.chat);
    if (s.alerts.kind === 'telegram') {
      if (!s.alerts.url) s.alerts.url = TELEGRAM_API;
      if (s.alerts.enabled && !s.alerts.token) errors.push('Telegram needs the bot token from @BotFather');
      if (s.alerts.enabled && !s.alerts.chatId) errors.push('Telegram needs the chat id to send to');
    }
    if (s.alerts.enabled && !s.alerts.url) errors.push('Alerts need a URL to send to');
    if (s.alerts.kind === 'ntfy' && s.alerts.url && new URL(s.alerts.url).pathname.split('/').filter(Boolean).length === 0) errors.push('The ntfy URL needs a topic, like https://ntfy.sh/my-homelab');
  }

  if (b.headerAuth && typeof b.headerAuth === 'object') {
    const h = b.headerAuth;
    if ('enabled' in h) s.headerAuth.enabled = bool(h.enabled);
    if ('header' in h) {
      const name = str(h.header, 60);
      if (name && !/^[A-Za-z0-9-]+$/.test(name)) errors.push('Header name must be letters, digits and dashes');
      else s.headerAuth.header = name || 'Remote-User';
    }
    if ('allowedUsers' in h) s.headerAuth.allowedUsers = list(h.allowedUsers, 100, 200);
    if (s.headerAuth.enabled && !s.headerAuth.allowedUsers.length) errors.push('List at least one user who may sign in through the proxy header');
  }

  if (b.wall && typeof b.wall === 'object') {
    const w = obj(b.wall);
    s.wall = wallView(s);
    if ('pages' in w) s.wall.pages = list(w.pages, MAX_PAGES, 30).filter((id) => /^[a-z0-9-]{1,30}$/.test(id));
    if ('every' in w) { const n = Number(w.every); s.wall.every = Number.isFinite(n) ? Math.min(3600, Math.max(10, Math.round(n))) : 60; }
    if ('status' in w) s.wall.status = bool(w.status);
    for (const k of ['nightFrom', 'nightTo']) {
      if (!(k in w)) continue;
      const v = str(w[k], 5);
      if (/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) s.wall[k] = v; else errors.push('Night times must look like 22:00');
    }
    if ('dim' in w) { const n = Number(w.dim); s.wall.dim = Number.isFinite(n) ? Math.min(95, Math.max(0, Math.round(n))) : 80; }
    if ('when' in w) s.wall.when = cleanWhen(w.when, errors);
    if ('controls' in w && WALL_CONTROLS.includes(w.controls)) s.wall.controls = w.controls;
  }

  return { settings: s, errors };
}

// Who may use the buttons on wall cards (pause ad blocking, pause downloads): nobody, the signed-in admin, or anyone
// who can see the wall (a tablet in the hall).
export const WALL_CONTROLS = ['off', 'signed-in', 'everyone'];

// When each wall page shows: { <page id>: { show, from?, to?, widgetId?, path?, op?, value?, jump } }. Pages that
// always show (and don't jump) aren't stored.
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
export function cleanWhen(raw, errors = []) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [id, c] of Object.entries(raw).slice(0, MAX_PAGES)) {
    if (!/^[a-z0-9-]{1,30}$/.test(id) || !c || typeof c !== 'object') continue;
    const show = SHOW.includes(c.show) ? c.show : 'always';
    const one = { show, jump: show !== 'always' && c.jump === true };
    if (show === 'hours') {
      if (!HHMM.test(c.from) || !HHMM.test(c.to)) { errors.push('Wall page hours must look like 18:00'); continue; }
      Object.assign(one, { from: c.from, to: c.to });
    }
    if (show === 'widget') {
      const path = str(c.path, 120);
      const value = typeof c.value === 'number' && Number.isFinite(c.value) ? c.value : str(c.value, 80);
      if (!str(c.widgetId, 80) || !path || !OPS[c.op] || value === '') { errors.push('A wall page shown by a widget value needs the widget, the value to look at, a comparison and what to compare with'); continue; }
      Object.assign(one, { widgetId: str(c.widgetId, 80), path, op: c.op, value });
    }
    if (show !== 'always') out[id] = one;
  }
  return out;
}

// The wall display's settings, as both views give them out.
export function wallView(s) {
  const w = obj(s.wall);
  const time = (v, d) => (typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : d);
  return {
    pages: Array.isArray(w.pages) ? w.pages.filter((id) => typeof id === 'string') : [],
    every: Number.isFinite(w.every) ? Math.min(3600, Math.max(10, w.every)) : 60,
    status: w.status !== false,
    nightFrom: time(w.nightFrom, '22:00'), nightTo: time(w.nightTo, '07:00'),
    dim: Number.isFinite(w.dim) ? Math.min(95, Math.max(0, w.dim)) : 80,
    when: cleanWhen(w.when),
    controls: WALL_CONTROLS.includes(w.controls) ? w.controls : 'off',
  };
}

const languageOf = (s) => (s.language === 'auto' || Object.hasOwn(LANGUAGES, s.language) ? s.language : 'auto');

// What the admin page may see: everything except secret values.
export function adminView(s) {
  return {
    title: s.title, address: cleanAddress(s.address), publicHost: s.publicHost, openInNewTab: s.openInNewTab, showSystem: s.showSystem,
    wallpaper: s.wallpaper, wallpaperUrl: s.wallpaperUrl, groupOrder: s.groupOrder, groupFolders: s.groupFolders || [], customGroups: s.customGroups || [], groupSizes: s.groupSizes || {}, groupsSideBySide: s.groupsSideBySide !== false, pageWidth: PAGE_WIDTHS.includes(s.pageWidth) ? s.pageWidth : 'standard', widgetsPosition: WIDGET_POSITIONS.includes(s.widgetsPosition) ? s.widgetsPosition : 'top', showWidgets: s.showWidgets,
    units: s.units, language: languageOf(s), statusChecks: s.statusChecks, search: { ...s.search }, accent: s.accent, customCss: s.customCss,
    pages: s.pages, startPage: s.startPage, navPosition: s.navPosition, requireLogin: s.requireLogin,
    ...themeFields(s),
    docker: { ...s.docker },
    truenas: { enabled: s.truenas.enabled, host: s.truenas.host, verifyTls: s.truenas.verifyTls, apiKeySet: !!s.truenas.apiKey },
    traefik: { enabled: s.traefik.enabled, url: s.traefik.url, username: s.traefik.username, entrypoints: s.traefik.entrypoints, verifyTls: s.traefik.verifyTls, passwordSet: !!s.traefik.password },
    npm: { enabled: s.npm.enabled, url: s.npm.url, email: s.npm.email, verifyTls: s.npm.verifyTls, passwordSet: !!s.npm.password },
    kubernetes: { enabled: s.kubernetes.enabled, apiUrl: s.kubernetes.apiUrl, verifyTls: s.kubernetes.verifyTls, tokenSet: !!s.kubernetes.token },
    oidc: { enabled: s.oidc.enabled, issuer: s.oidc.issuer, clientId: s.oidc.clientId, label: s.oidc.label, allowedUsers: s.oidc.allowedUsers, allowedGroups: s.oidc.allowedGroups, clientSecretSet: !!s.oidc.clientSecret },
    headerAuth: { ...s.headerAuth },
    alerts: { enabled: s.alerts.enabled, kind: s.alerts.kind, url: s.alerts.url, graceMinutes: s.alerts.graceMinutes, recovery: s.alerts.recovery !== false, tokenSet: !!s.alerts.token, chatId: s.alerts.chatId || '', chat: !!s.alerts.chat },
    wall: wallView(s),
    assistant: assistantAdminView(s),
  };
}

export function assistantAdminView(s) {
  const a = s.assistant;
  return { enabled: a.enabled, provider: a.provider, baseUrl: a.baseUrl, model: a.model, models: a.models || [], access: a.access, notes: a.notes, apiKeySet: !!a.apiKey,
    defaults: Object.fromEntries(Object.entries(PROVIDERS).map(([k, v]) => [k, { label: v.label, baseUrl: v.baseUrl, model: v.model }])) };
}

function themeFields(s) {
  const t = themeOf(s);
  return { themeMode: t.themeMode, wallColors: t.wallColors, wallBlur: t.wallBlur, wallBrightness: t.wallBrightness, wallMotion: t.wallMotion, wallEffect: t.wallEffect,
    glassTone: t.glassTone, glassOpacity: t.glassOpacity, glassBlur: t.glassBlur, cornerRadius: t.cornerRadius, wallImage: t.wallImage,
    textFont: t.textFont, clockFont: t.clockFont, clockWeight: t.clockWeight, clockFormat: t.clockFormat, clockSeconds: t.clockSeconds };
}

// What every dashboard viewer may see.
export function publicView(s) {
  const engine = SEARCH_ENGINES[s.search.engine] ? s.search.engine : 'duckduckgo';
  return {
    title: s.title, address: cleanAddress(s.address), publicHost: s.publicHost, openInNewTab: s.openInNewTab, showSystem: s.showSystem,
    wallpaper: s.wallpaper, wallpaperUrl: s.wallpaperUrl, groupOrder: s.groupOrder, groupFolders: s.groupFolders || [], customGroups: s.customGroups || [], groupSizes: s.groupSizes || {}, groupsSideBySide: s.groupsSideBySide !== false, pageWidth: PAGE_WIDTHS.includes(s.pageWidth) ? s.pageWidth : 'standard', widgetsPosition: WIDGET_POSITIONS.includes(s.widgetsPosition) ? s.widgetsPosition : 'top', showWidgets: s.showWidgets,
    units: s.units, language: languageOf(s), ...themeFields(s), navPosition: NAV_POSITIONS.includes(s.navPosition) ? s.navPosition : 'bottom',
    pages: s.pages.map((p) => ({ id: p.id, name: p.name, icon: PAGE_ICONS.includes(p.icon) ? p.icon : guessPageIcon(p.name), groups: p.groups })),
    wall: wallView(s),
    search: {
      engine, name: SEARCH_ENGINES[engine].name,
      url: engine === 'custom' ? s.search.customUrl : SEARCH_ENGINES[engine].url,
      suggestions: s.search.suggestions && engine !== 'custom' && engine !== 'off' && engine !== 'kagi' && engine !== 'startpage',
    },
  };
}
