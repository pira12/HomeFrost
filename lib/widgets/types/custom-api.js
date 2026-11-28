// Custom API: show chosen values from any JSON endpoint. Values come out only through the configured
// paths (getPath: a.b[0].c, no eval, no prototype access). Header values live in secrets.headers[<name>].
// Extra requests: more GET URLs whose responses paths reach with an @name. prefix (@stats.cpu). The
// request headers go only to extra URLs on the same origin as the main URL, so keys never leak elsewhere.
import { WidgetError } from '../http.js';
import { getPath } from '../jsonpath.js';

const FORMATS = ['number', 'percent', 'fraction', 'bytes', 'duration', 'text'];
const HEADER_NAME = /^[A-Za-z0-9-]{1,80}$/;
const FORBIDDEN = new Set(['host', 'content-length', 'connection', 'transfer-encoding', 'upgrade', 'te', 'trailer', 'expect', 'proxy-authorization']);
const MAX_VALUES = 20;
const MAX_ROWS = 50;
const MAX_EXTRA = 5;
const EXTRA_NAME = /^[a-z][a-z0-9_]{0,30}$/i;

// "@name.rest" -> ['name', 'rest']; anything else -> [null, path]
function splitPath(path) {
  const m = /^@([a-z][a-z0-9_]{0,30})(?:\.(.*)|(\[.*))?$/i.exec(String(path || ''));
  return m ? [m[1], m[2] ?? m[3] ?? ''] : [null, String(path || '')];
}

function toNumber(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && v.trim() !== '') { const n = Number(v); return Number.isFinite(n) ? n : null; }
  return null;
}

function formatValue(v, format) {
  if (v === undefined || v === null) return null;
  if (format === 'text') return typeof v === 'object' ? null : String(v).slice(0, 300);
  const n = toNumber(v);
  if (n === null) return null;
  // percent: the API value is 0-100. fraction: the API value is 0-1. Both are sent as a 0-1 fraction with format 'percent'.
  if (format === 'percent') return Math.max(0, Math.min(1, n / 100));
  if (format === 'fraction') return Math.max(0, Math.min(1, n));
  return n;
}

const headerNameError = (name) => (!HEADER_NAME.test(name) || FORBIDDEN.has(name.toLowerCase())
  ? 'Header name must be letters, digits and dashes (not Host, Content-Length, Connection and similar)' : null);

export default {
  id: 'custom-api',
  name: 'Custom API',
  category: 'Built-in',
  icon: 'swagger',
  description: 'Show chosen values or a list from any JSON API.',
  builtin: true,
  fields: [
    { key: 'url', label: 'URL', type: 'url', required: true, placeholder: 'http://service:8080/api/status' },
    { key: 'method', label: 'Method', type: 'select', options: ['GET', 'POST'], default: 'GET' },
    { key: 'body', label: 'POST body (JSON)', type: 'textarea', placeholder: '{"query": "status"}', help: 'Only used with POST.' },
    { key: 'headers', label: 'Request headers', type: 'list', addLabel: 'Add header', help: 'For API keys or tokens, e.g. X-Api-Key. Values are write-only: they are never shown again. Renaming a header means entering its value again.', itemFields: [
      { key: 'name', label: 'Header name', type: 'text', required: true, placeholder: 'X-Api-Key' },
      { key: 'value', label: 'Value', type: 'secret', required: true },
    ] },
    { key: 'values', label: 'Values (for the Values view)', type: 'list', addLabel: 'Add value', itemFields: [
      { key: 'label', label: 'Label', type: 'text', required: true },
      { key: 'path', label: 'JSON path', type: 'text', required: true, placeholder: 'stats.cpu' },
      { key: 'format', label: 'Format', type: 'select', options: [{ value: 'number', label: 'Number' }, { value: 'percent', label: 'Percent (value is 0-100)' }, { value: 'fraction', label: 'Percent (value is 0-1)' }, { value: 'bytes', label: 'Bytes' }, { value: 'duration', label: 'Duration (seconds)' }, { value: 'text', label: 'Text' }], default: 'number' },
    ] },
    { key: 'extra', label: 'Extra requests', type: 'list', addLabel: 'Add request', help: 'More GET URLs to combine in one widget. Reach their values with @name. in front of a path, e.g. @uptime.data.ratio. Request headers are only sent to URLs on the same address as the main URL.', itemFields: [
      { key: 'name', label: 'Name', type: 'text', required: true, placeholder: 'uptime' },
      { key: 'url', label: 'URL', type: 'url', required: true, placeholder: 'http://service:8080/api/uptime' },
    ] },
    { key: 'listPath', label: 'List path (for the List view)', type: 'text', placeholder: 'items', help: 'Path to an array. Leave empty if the response itself is the array.' },
    { key: 'rowTitle', label: 'Row title path', type: 'text', placeholder: 'name' },
    { key: 'rowSubtitle', label: 'Row subtitle path', type: 'text', placeholder: 'status' },
  ],
  // Save-time check (called by validateWidget): bad header names are rejected here, not at runtime.
  validate(config) {
    const errors = (Array.isArray(config.headers) ? config.headers : []).map((h) => headerNameError(String(h?.name ?? ''))).filter(Boolean).slice(0, 1);
    const extra = Array.isArray(config.extra) ? config.extra : [];
    if (extra.length > MAX_EXTRA) errors.push(`You can add at most ${MAX_EXTRA} extra requests`);
    const names = new Set();
    for (const x of extra) {
      const n = String(x?.name ?? '');
      if (!EXTRA_NAME.test(n)) { errors.push('Extra request names must start with a letter and use only letters, digits and _'); break; }
      if (names.has(n.toLowerCase())) { errors.push('Extra request names must be unique'); break; }
      names.add(n.toLowerCase());
    }
    return errors;
  },
  views: { values: 'Values', list: 'List' },
  sizes: ['small', 'medium', 'large'],
  interval: 60,
  async fetch({ view, config, secrets, http }) {
    const headers = {};
    const secretValues = [];
    const saved = secrets?.headers && typeof secrets.headers === 'object' ? secrets.headers : {};
    for (const h of Array.isArray(config.headers) ? config.headers : []) {
      const name = String(h?.name ?? '');
      if (headerNameError(name)) throw new WidgetError('Invalid header name in the widget settings');
      if (!Object.hasOwn(saved, name) || typeof saved[name] !== 'string' || !saved[name]) continue;
      headers[name] = saved[name];
      secretValues.push(saved[name]);
    }
    const post = config.method === 'POST';
    let body;
    if (post && typeof config.body === 'string' && config.body.trim()) {
      try { body = JSON.parse(config.body); } catch { throw new WidgetError('The POST body is not valid JSON'); }
    }
    const raw = (await http.request(config.url, { method: post ? 'POST' : 'GET', headers, body, sameOriginRedirects: true })).data;
    if (raw === null || typeof raw !== 'object') throw new WidgetError('The API returned unexpected data (expected JSON)');

    const origin = new URL(config.url).origin;
    const extra = {};
    await Promise.all((Array.isArray(config.extra) ? config.extra : []).slice(0, MAX_EXTRA).map(async (x) => {
      const name = String(x?.name ?? '');
      if (!EXTRA_NAME.test(name)) return;
      let sameOrigin = false;
      try { sameOrigin = new URL(x.url).origin === origin; } catch { throw new WidgetError(`Extra request ${name}: invalid URL`); }
      try {
        extra[name.toLowerCase()] = (await http.request(x.url, { headers: sameOrigin ? headers : {}, sameOriginRedirects: true })).data;
      } catch (e) {
        throw new WidgetError(`Extra request ${name}: ${e instanceof WidgetError ? e.message : 'failed'}`);
      }
    }));
    // A path picks its response: "@name.a.b" reads extra request `name`, anything else the main one.
    const read = (path, base = raw) => {
      const [name, rest] = splitPath(path);
      if (name === null) return getPath(base, rest);
      if (!Object.hasOwn(extra, name.toLowerCase())) return undefined;
      return rest ? getPath(extra[name.toLowerCase()], rest) : extra[name.toLowerCase()];
    };

    // Safety net: never echo a header value back, even if the API reflects it.
    const clean = (s) => { let t = String(s); for (const v of secretValues) if (v.length >= 3) t = t.replaceAll(v, '•••'); return t; };

    if (view === 'list') {
      const list = read(String(config.listPath || ''));
      if (!Array.isArray(list)) throw new WidgetError('The list path does not point to an array');
      const text = (item, path) => {
        if (!path) return '';
        const v = getPath(item, path);
        return v === undefined || v === null || typeof v === 'object' ? '' : clean(String(v).slice(0, 300));
      };
      return { data: { rows: list.slice(0, MAX_ROWS).map((item) => {
        const primitive = item === null || typeof item !== 'object';
        return {
          title: primitive ? clean(String(item ?? '').slice(0, 300)) : text(item, config.rowTitle),
          subtitle: primitive ? '' : text(item, config.rowSubtitle),
        };
      }) } };
    }
    const values = (Array.isArray(config.values) ? config.values : []).slice(0, MAX_VALUES).map((x) => {
      const format = FORMATS.includes(x?.format) ? x.format : 'number';
      const v = formatValue(read(String(x?.path || '')), format);
      return { label: clean(String(x?.label ?? '').slice(0, 100)), value: typeof v === 'string' ? clean(v) : v, format: format === 'fraction' ? 'percent' : format };
    });
    return { data: { values } };
  },
  demo(view) {
    if (view === 'list') {
      return { rows: [
        { title: 'Backup nightly', subtitle: 'Finished 3 h ago' }, { title: 'Photo sync', subtitle: 'Running' },
        { title: 'Cert renewal', subtitle: 'In 12 days' }, { title: 'Mirror update', subtitle: 'Finished yesterday' },
      ] };
    }
    return { values: [
      { label: 'Requests', value: 12840, format: 'number' }, { label: 'Cache hits', value: 0.94, format: 'percent' },
      { label: 'Stored', value: 2.4 * 2 ** 40, format: 'bytes' }, { label: 'Uptime', value: 1036800, format: 'duration' },
      { label: 'Status', value: 'Healthy', format: 'text' }, { label: 'Queue', value: 3, format: 'number' },
    ] };
  },
};
