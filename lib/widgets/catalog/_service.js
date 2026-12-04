// Runs the service catalog adapted from Valet (https://github.com/askvalet/valet, MIT): a small declarative
// description per service (which endpoints to call, how to sign in, which numbers to show) becomes a HomeFrost
// widget type. The entries live in the other files of this folder; scripts/import-valet-catalog.js regenerates them.
//
// An entry is `service({ type, name, auth, get, stats | list | status, sample, expect, ... })`:
//   auth      'none' | 'bearer' | 'token' | 'basic' | { header, prefix? } | { query } | { login, ... } | { handshake }
//   get       { name: '/path' | { path, method, body, headers, as: 'text' | 'headers', optional } }, or a function of the config
//   then      a second round of calls that needs the first one's answers
//   stats     (answers, config) => [{ label, value, tone?, sub?, pct? }]
//   list      (answers, config) => [{ title, subtitle?, meta?, pct?, tone?, dot? }]
//   status    (answers, config) => [{ name, ok, detail? }]
//   sample    an answer per `get`, as the real service sends it; it is also the widget's demo data
//   expect    label -> what the sample must show (checked by the test suite)
//   backups   (answers) => [{ name, lastSuccess?, lastRun?, result?: 'ok'|'failed'|'warning'|'running', error?, size?, next?, every? }]
//             (with backupGet for calls that need the first answers): adds a Backups view
// The widget's data is { kind: 'stats' | 'list' | 'status', items, headline? }, or { kind: 'backups', items } for the
// Backups view, drawn by public/js/widgets/catalog.js. Stats that are numbers carry their recent `trend`.
import { WidgetError } from '../http.js';
import { Trends, demoTrend } from '../trends.js';

const trends = new Trends();   // shared by every catalog widget, keyed by widget id

// ---------------------------------------------------------------------------------------------------------------
// A tiny stand-in for the parts of zod the catalog uses to declare options. It only describes fields.

class Schema {
  constructor(kind, extra = {}) { Object.assign(this, { kind, isOptional: false, def: undefined, ...extra }); }
  with(extra) { return Object.assign(new Schema(this.kind), this, extra); }
  optional() { return this.with({ isOptional: true }); }
  default(v) { return this.with({ isOptional: true, def: v }); }
  url() { return this.with({ isUrl: true }); }
  min() { return this; }
  max() { return this; }
  describe(text) { return this.with({ help: String(text) }); }
}

export const z = {
  string: () => new Schema('string'),
  number: () => new Schema('number'),
  boolean: () => new Schema('boolean'),
  literal: (value) => new Schema('literal', { value }),
  enum: (values) => new Schema('enum', { values: [...values] }),
  union: (parts) => new Schema('union', { parts }),
  array: (of) => new Schema('array', { of }),
  object: (shape) => new Schema('object', { shape }),
};

// ---------------------------------------------------------------------------------------------------------------
// Formatting helpers the catalog uses, written the way Valet writes them (English, "1,204", "3h 12m").

const DAY = 864e5;
const span = (ms) => {
  if (!Number.isFinite(ms)) return '–';
  const s = Math.max(0, Math.round(ms / 1000));
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  if (d) return h ? `${d}d ${h}h` : `${d}d`;
  if (h) return m ? `${h}h ${m}m` : `${h}h`;
  if (m) return `${m}m`;
  return `${s}s`;
};
const asDate = (d) => (d instanceof Date ? d : new Date(d));
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const pad = (n) => String(n).padStart(2, '0');

export const fmt = {
  bytes(n, d = 1) {
    if (!Number.isFinite(n)) return '–';
    const u = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
    let i = 0;
    while (Math.abs(n) >= 1024 && i < u.length - 1) { n /= 1024; i++; }
    return `${n.toFixed(i ? d : 0)} ${u[i]}`;
  },
  rate: (bps) => `${fmt.bytes(bps)}/s`,
  speed: (bps) => (bps < 1024 ** 2 ? `${Math.round(bps / 1024)} KB/s` : `${fmt.bytes(bps, 1)}/s`),
  duration: (s) => (!Number.isFinite(s) || s < 0 || s > 8640000 ? '∞' : span(s * 1000)),
  pct: (x) => `${Math.round(x * 100)}%`,
  span: (ms) => span(ms),
  day(d) {
    if (d == null || d === '' || Number.isNaN(+asDate(d))) return undefined;
    const t = asDate(d);
    return `${t.getDate()} ${MONTHS[t.getMonth()]}${t.getFullYear() === new Date().getFullYear() ? '' : ` ${t.getFullYear()}`}`;
  },
  time: (d) => { const t = asDate(d); return `${pad(t.getHours())}:${pad(t.getMinutes())}`; },
  hour: (d) => pad(asDate(d).getHours()),
  weekday: (d) => WEEKDAYS[asDate(d).getDay()],
  month: (d) => MONTHS[asDate(d).getMonth()],
  range: (a, b) => `${fmt.time(a)}–${fmt.time(b)}`,
  relativeDay(d) {
    const t = asDate(d), now = new Date();
    const start = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const days = Math.round((start(t) - start(now)) / DAY);
    if (days === 0) return t.getHours() >= 18 ? 'Tonight' : 'Today';
    if (days === 1) return 'Tomorrow';
    if (days === -1) return 'Yesterday';
    if (days > 1 && days < 7) return WEEKDAYS[t.getDay()];
    return fmt.day(t);
  },
  stamp: (t) => `${fmt.day(t)} ${fmt.time(t)}`,
  ago(t, now = Date.now()) {
    const ms = now - +asDate(t);
    if (ms >= 100 * DAY) return fmt.day(t);
    if (ms < 60_000) return 'just now';
    return `${span(ms).split(' ')[0]} ago`;
  },
};

// Valet's year-in-review slides; HomeFrost has no such thing.
export const tally = () => [];

// Valet's Frigate entry decorates the catalog one; HomeFrost has its own Frigate widget, so these only keep the file loading.
export const frigateOptions = {};
export const frigateCameras = (s) => s;

// ---------------------------------------------------------------------------------------------------------------
// The adapter.

const SERVICE = Symbol('valet-service');
const toneState = { good: 'ok', bad: 'error', warn: 'warn', neutral: undefined, accent: undefined };
const number = (v) => (typeof v === 'number' && Number.isFinite(v) ? v.toLocaleString('en', { maximumFractionDigits: 2 }) : v);
/** A stat as a card shows it: numbers written out, nothing as a dash. */
export const shown = (s) => ({ ...s, value: number(s.value) ?? '–' });

/** Seconds from Valet's `every`: 30, "30s", "5m", "1h". */
function seconds(v) {
  if (typeof v === 'number' && v > 0) return v;
  const m = /^(\d+(?:\.\d+)?)\s*([smhd]?)$/.exec(String(v ?? '').trim());
  return m ? Number(m[1]) * ({ s: 1, m: 60, h: 3600, d: 86400 }[m[2]] ?? 1) : undefined;
}

export function service(def) { return { [SERVICE]: def }; }
export const isService = (v) => !!v && typeof v === 'object' && !!v[SERVICE];
export const defOf = (v) => v[SERVICE];

function authOf(def) {
  const auth = def.auth ?? 'none';
  const obj = typeof auth === 'object' ? auth : null;
  const keyed = auth === 'bearer' || auth === 'token' || !!(obj && ('header' in obj || 'query' in obj));
  const login = obj && 'login' in obj ? obj : undefined;
  const handshake = obj && 'handshake' in obj ? obj.handshake : undefined;
  const asks = auth === 'basic' ? ['username', 'password'] : login ? login.needs ?? ['username', 'password'] : keyed ? ['key'] : [];
  return { auth, obj, login, handshake, asks };
}

const LABELS = { url: 'URL', key: 'API key', username: 'Username', password: 'Password', secret: 'Secret', token: 'Token' };
const SECRET = /^(key|password|secret|token|apiKey|api_key)$/i;
const human = (k) => LABELS[k] || k.replace(/[_-]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase()).replace(/\bid\b/gi, 'ID').replace(/\burl\b/gi, 'URL');
const scalar = (s) => (s.kind === 'union' && s.parts.every((p) => p.kind === 'literal') ? 'literals' : s.kind);

/** A HomeFrost field for one option. */
function fieldOf(key, s, required) {
  const f = { key, label: human(key) };
  const kind = scalar(s);
  if (kind === 'literals' || kind === 'enum') {
    const values = kind === 'enum' ? s.values : s.parts.map((p) => p.value);
    f.type = 'select';
    f.options = values.map((v) => ({ value: String(v), label: String(v) }));
    if (!required && s.def === undefined) f.options.unshift({ value: '', label: '—' });
  } else if (kind === 'number') f.type = 'number';
  else if (kind === 'boolean') f.type = 'boolean';
  else if (kind === 'array' && s.of.kind === 'object') {
    f.type = 'list';
    f.itemFields = Object.entries(s.of.shape).map(([k, v]) => fieldOf(k, v, !v.isOptional));
  } else if (kind === 'array') { f.type = 'textarea'; f.help = 'One per line.'; }
  else if (key === 'url' || s.isUrl) f.type = 'url';
  else f.type = SECRET.test(key) ? 'secret' : 'text';
  if (required && s.def === undefined) f.required = true;
  if (s.def !== undefined) f.default = Array.isArray(s.def) ? s.def.join('\n') : s.def;
  if (s.help) f.help = s.help;
  return f;
}

/** The config the catalog functions read: defaults, then what the user filled in, as the types they expect. */
function configOf(def, config, secrets) {
  const shape = def.options || {};
  const cfg = {};
  for (const [k, s] of Object.entries(shape)) if (s.def !== undefined) cfg[k] = structuredClone(s.def);
  for (const [k, v] of Object.entries({ ...config, ...secrets })) {
    if (v === '' || v === undefined || v === null) continue;
    const s = shape[k];
    const kind = s && scalar(s);
    if (kind === 'array' && s.of.kind !== 'object') cfg[k] = Array.isArray(v) ? v : String(v).split(/[\n,]/).map((x) => x.trim()).filter(Boolean);
    else if (kind === 'literals') { const hit = s.parts.find((p) => String(p.value) === String(v)); if (hit) cfg[k] = hit.value; }
    else if (kind === 'number' && typeof v === 'string') cfg[k] = Number(v);
    else cfg[k] = v;
  }
  return cfg;
}

const basic = (u, p) => `Basic ${Buffer.from(`${u ?? ''}:${p ?? ''}`).toString('base64')}`;
const sessions = new WeakMap(); // http client -> sign-in state, so a session lasts as long as the widget's client

const ms = (v) => (Number.isFinite(v) && v > 0 ? v : undefined);
const DAY_MS = 864e5;

/** The Backups view: each job, failed first, then the ones that are overdue, then the rest by when they last
 *  worked. Overdue: no success for twice the schedule (or a day and a half without one), so a missed night shows. */
export function backupData(list, { demo = false, now = Date.now() } = {}) {
  let items = (Array.isArray(list) ? list : []).filter(Boolean).slice(0, 50).map((b) => ({
    name: String(b.name ?? 'Backup').slice(0, 160),
    lastSuccess: ms(b.lastSuccess), lastRun: ms(b.lastRun), next: ms(b.next), size: ms(b.size),
    result: ['ok', 'failed', 'warning', 'running'].includes(b.result) ? b.result : undefined,
    error: typeof b.error === 'string' && b.error ? b.error.slice(0, 200) : undefined,
    every: ms(b.every),
  }));
  if (demo) {
    // the sample's dates are fixed; move them so the newest success was a few hours ago
    const newest = Math.max(0, ...items.map((b) => b.lastSuccess || 0));
    const shift = newest ? now - 3 * 3600e3 - newest : 0;
    const move = (v) => (v ? v + shift : v);
    items = items.map((b) => ({ ...b, lastSuccess: move(b.lastSuccess), lastRun: move(b.lastRun), next: move(b.next) && Math.max(move(b.next), now + 3600e3) }));
  }
  for (const b of items) {
    const allowed = b.every ? Math.max(2 * b.every, DAY_MS) : 1.5 * DAY_MS;
    b.overdue = b.result !== 'running' && (!b.lastSuccess || now - b.lastSuccess > allowed);
  }
  const rank = (b) => (b.result === 'failed' ? 0 : b.overdue ? 1 : b.result === 'warning' ? 2 : 3);
  items.sort((a, b) => rank(a) - rank(b) || (b.lastSuccess || 0) - (a.lastSuccess || 0));
  const failed = items.filter((b) => b.result === 'failed' || b.overdue).length;
  return { data: { kind: 'backups', items }, badge: failed || null };
}

/** Turn a catalog entry into a HomeFrost widget type. */
export function toType(def, category) {
  const { auth, obj, login, handshake, asks } = authOf(def);
  const optionShape = { ...(def.options || {}) };
  const urlOpt = optionShape.url;
  const everyOpt = optionShape.every;
  delete optionShape.url;
  delete optionShape.every;
  delete optionShape.href;

  const fields = [{ key: 'url', label: 'URL', type: 'url', required: true, placeholder: urlOpt?.def || 'http://192.168.1.10:8080', ...(urlOpt?.def ? { default: urlOpt.def } : {}) }];
  for (const k of asks) if (!optionShape[k]) fields.push(fieldOf(k, z.string(), !def.authOptional));
  for (const [k, s] of Object.entries(optionShape)) fields.push(fieldOf(k, s, !s.isOptional));
  if (def.authOptional && asks.length) {
    for (const f of fields) if (asks.includes(f.key)) f.help = 'Only if sign-in is turned on.';
  }

  const interval = Math.min(3600, Math.max(10, Math.round(seconds(def.every) ?? everyOpt?.def ?? 60)));
  const icon = def.logo ?? def.type;
  const kind = def.status ? 'status' : def.list && !def.stats ? 'list' : 'stats';
  const labels = (() => { try { return (def.stats?.(def.sample, def.sampleOptions || {}) || []).map((s) => s.label).join(', '); } catch { return ''; } })();

  function toData(d, cfg) {
    if (def.status) {
      const items = (def.status(d, cfg) || []).map((i) => ({ name: String(i.name ?? ''), ok: !!i.ok, detail: i.detail, state: i.state || (i.ok ? 'ok' : i.quiet ? 'idle' : 'error') }));
      const down = items.filter((i) => i.state === 'error').length;
      return { data: { kind: 'status', items, headline: { label: def.name, value: down ? `${down} down` : `${items.length} up`, state: down ? 'error' : 'ok' } }, badge: down || null };
    }
    const stats = def.stats?.(d, cfg)?.map(shown).map((s) => ({ label: String(s.label), value: s.value, unit: s.unit, sub: s.sub, pct: s.pct, state: toneState[s.tone] }));
    if (kind === 'list') {
      const items = (def.list(d, cfg) || []).map((i) => ({ title: String(i.title ?? ''), subtitle: i.subtitle ?? i.detail, meta: i.meta, pct: i.pct, state: toneState[i.dot ?? i.tone], href: i.href }));
      return { data: { kind: 'list', items } };
    }
    const head = def.headline?.(d, cfg);
    const headline = head ? { label: head.sub ?? head.label, value: number(head.value) ?? '–', state: toneState[head.tone] } : undefined;
    return { data: { kind: 'stats', items: stats || [], ...(headline ? { headline } : {}) } };
  }

  async function load({ config, secrets, http }, { withBackups = false } = {}) {
    const cfg = configOf(def, config, secrets);
    const base = String(cfg.url || '').replace(/\/+$/, '');
    if (!/^https?:\/\//i.test(base)) throw new WidgetError('Add the address of the service');
    const have = !def.authOptional || asks.some((k) => cfg[k]);
    let state = sessions.get(http);
    if (!state || state.base !== base) { state = { base, signed: null, handed: '' }; sessions.set(http, state); }

    async function signIn() {
      const body = login.body?.(cfg) ?? { username: cfg.username, password: cfg.password };
      let res;
      try {
        res = await http.request(`${base}${login.login}`, { method: 'POST', body, as: 'text', sameOriginRedirects: true, headers: { accept: 'application/json' } });
      } catch (e) {
        if (e.status) throw new WidgetError(`${def.name} refused the sign-in (HTTP ${e.status})`, { status: e.status });
        throw e;
      }
      const set = [].concat(res.headers?.['set-cookie'] || []).map((c) => String(c).split(';')[0].trim()).join('; ');
      if (login.token) {
        let answer = res.data;
        if (!login.text) { try { answer = JSON.parse(res.data); } catch { throw new WidgetError(`${def.name} did not send JSON: is the URL right?`); } }
        const token = login.token(answer);
        if (!token) throw new WidgetError(`${def.name} refused the sign-in`);
        state.signed = { token, headers: login.use?.(token) ?? { Authorization: `Bearer ${token}` }, at: Date.now() };
      } else {
        // the client keeps the session cookie; the token some services want in the URL or body is that cookie
        state.signed = { token: set, headers: {}, at: Date.now() };
      }
      return state.signed;
    }

    async function headers() {
      if (login && have) {
        if (state.signed && login.ttl && Date.now() - state.signed.at > login.ttl * 1000) state.signed = null;
        return (state.signed || await signIn()).headers;
      }
      if (handshake) return { ...(cfg.username ? { Authorization: basic(cfg.username, cfg.password) } : {}), ...(state.handed ? { [handshake.header]: state.handed } : {}) };
      if (!have) return {};
      if (auth === 'bearer') return { Authorization: `Bearer ${cfg.key}` };
      if (auth === 'token') return { Authorization: `Token ${cfg.key}` };
      if (auth === 'basic') return { Authorization: basic(cfg.username, cfg.password) };
      if (obj && 'header' in obj) return { [obj.header]: `${obj.prefix ?? ''}${cfg.key}` };
      return {};
    }

    async function one(g, retry = true) {
      const o = typeof g === 'string' ? { path: g } : g;
      let url;
      try { url = new URL(`${base}${o.path}`); } catch { throw new WidgetError('Invalid URL: check the address'); }
      if (obj && 'query' in obj && have) url.searchParams.set(obj.query, cfg.key);
      const raw = typeof o.body === 'string' || o.body instanceof URLSearchParams;
      const hdrs = { Accept: 'application/json', ...(o.body && raw && typeof o.body === 'string' ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}), ...await headers(), ...(o.headers || {}) };
      for (const k of Object.keys(hdrs)) if (hdrs[k] === undefined) delete hdrs[k];
      let res;
      try {
        res = await http.request(url.toString(), {
          method: o.method ?? 'GET', headers: hdrs, body: o.body ?? undefined, as: 'text', sameOriginRedirects: true,
          ...(handshake && retry ? { okStatus: [handshake.status] } : {}),
        });
      } catch (e) {
        if ((e.status === 401 || e.status === 403) && login && have && retry) { state.signed = null; return one(g, false); }
        throw e;
      }
      if (handshake && res.status === handshake.status && retry) {
        const h = res.headers?.[handshake.header.toLowerCase()] ?? res.headers?.[handshake.header];
        state.handed = String(h ?? '');
        return one(g, false);
      }
      if (o.as === 'headers') return Object.fromEntries(Object.entries(res.headers || {}).map(([k, v]) => [k.toLowerCase(), Array.isArray(v) ? v.join(', ') : v]));
      const text = typeof res.data === 'string' ? res.data : res.data == null ? '' : JSON.stringify(res.data);
      if (o.as === 'text') return text;
      let json;
      try { json = JSON.parse(text); } catch { throw new WidgetError(`${def.name} did not send JSON: is the URL right?`); }
      if (login?.expired?.(json) && have) {
        state.signed = null;
        if (retry) return one(g, false);
        throw new WidgetError(`${def.name} refused the sign-in`);
      }
      return json;
    }

    async function fetchAll(gets) {
      const wanted = Object.entries(gets || {});
      const got = await Promise.allSettled(wanted.map(([, g]) => one(g)));
      const failed = got.find((r, i) => r.status === 'rejected' && !(typeof wanted[i][1] === 'object' && wanted[i][1].optional));
      if (failed) throw failed.reason;
      return Object.fromEntries(wanted.map(([k], i) => [k, got[i].status === 'fulfilled' ? got[i].value : undefined]));
    }

    const o = { ...cfg, url: base, session: login && have ? (state.signed || await signIn()).token : undefined };
    const d = await fetchAll(typeof def.get === 'function' ? def.get(o) : def.get);
    const all = def.then ? { ...d, ...await fetchAll(def.then(d, o)) } : d;
    if (withBackups && def.backupGet) Object.assign(all, await fetchAll(def.backupGet(all, o)));
    return { d: all, cfg };
  }

  return {
    id: def.type,
    name: def.name,
    category,
    icon,
    description: def.about ?? (labels ? `${def.name}: ${labels}.` : `What ${def.name} reports right now.`),
    fields,
    views: def.backups ? { overview: 'Overview', backups: 'Backups' } : { overview: 'Overview' },
    sizes: ['small', 'medium', 'large'],
    ...(kind === 'status' ? { badge: 'Things that are down' } : {}),
    interval,
    renderer: 'catalog',
    source: 'valet',
    async fetch(ctx) {
      const backups = ctx.view === 'backups' && !!def.backups;
      const { d, cfg } = await load(ctx, { withBackups: backups });
      let out;
      try { out = backups ? backupData(def.backups(d)) : toData(d, cfg); } catch (e) {
        if (e instanceof WidgetError) throw e;
        throw new WidgetError(`${def.name} sent something unexpected: is the URL right?`);
      }
      if (out.data.kind === 'stats') out.data.items = trends.add(ctx.widgetId, out.data.items);
      return out;
    },
    demo(view) {
      if (view === 'backups' && def.backups) return backupData(def.backups(def.sample), { demo: true }).data;
      const data = toData(def.sample, { url: 'http://demo', ...configOf(def, def.sampleOptions || {}, {}) }).data;
      if (data.kind === 'stats') data.items = data.items.map((i) => { const trend = demoTrend(i); return trend ? { ...i, trend } : i; });
      return data;
    },
    def,
  };
}
