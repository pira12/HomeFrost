// Checks a widget instance from the admin form against its type and fills defaults.
// Secrets are write-only: a non-empty string replaces, an absent one keeps the saved
// value, and `clearSecrets: [key]` removes it.
import { randomUUID } from 'node:crypto';
import { str, validUrl } from '../validate.js';

const MAX_LIST = 20;
const MAX_SECRET = 1024;
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const has = (o, k) => Object.hasOwn(o, k);
const selectValues = (f) => f.options.map((o) => (o && typeof o === 'object' ? o.value : o));

function emptyValue(f) {
  if (f.default !== undefined) return structuredClone(f.default);
  if (f.type === 'boolean') return false;
  if (f.type === 'number') return null;
  if (f.type === 'list') return [];
  if (f.type === 'select') return selectValues(f)[0];
  return '';
}

// Returns [value, error]. `raw` is undefined when the form did not send the field.
function fieldValue(f, raw, label = f.label) {
  if (raw === undefined || raw === null || raw === '') {
    const v = emptyValue(f);
    const missing = v === '' || v === null || (Array.isArray(v) && !v.length);
    return [v, f.required && missing ? `${label} is required` : null];
  }
  switch (f.type) {
    case 'url': {
      const u = validUrl(raw);
      // No {host} placeholder: unlike app links, the server itself makes this call.
      if (!u || u.includes('{host}')) return [emptyValue(f), `${label} must be an http:// or https:// URL`];
      const parsed = new URL(u);
      if (parsed.username || parsed.password) return [emptyValue(f), 'Put the username and password in their own fields, not in the URL'];
      return [u, null];
    }
    case 'text': return [str(raw, 500), null];
    case 'textarea': return [str(raw, 8000), null];
    case 'boolean': return [raw === true, null];
    case 'number': {
      let n = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : NaN;
      if (!Number.isFinite(n)) return fieldValue(f, undefined, label);
      if (Number.isFinite(f.min)) n = Math.max(f.min, n);
      if (Number.isFinite(f.max)) n = Math.min(f.max, n);
      return [n, null];
    }
    case 'select': {
      const values = selectValues(f);
      return values.includes(raw) ? [raw, null] : [emptyValue(f), `${label} must be one of: ${values.join(', ')}`];
    }
    case 'list': {
      if (!Array.isArray(raw)) return [[], `${label} must be a list`];
      if (raw.length > MAX_LIST) return [[], `${label} can have at most ${MAX_LIST} entries`];
      const errors = [];
      const items = raw.map((item, i) => {
        const r = checkFields(f.itemFields, obj(item), {}, `${label} ${i + 1}: `);
        errors.push(...r.errors);
        return r.values;
      });
      return [items, errors.length ? errors.join('. ') : null];
    }
    default: return [emptyValue(f), null];
  }
}

const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

// List rows that carry a secret item field: the secret is split off into secrets[listKey][rowKey], where rowKey is
// the value of the row's first field. An empty secret keeps the saved one for that key; rows that are gone lose theirs.
function listSecrets(f, rawRows, savedMap, label) {
  const sf = f.itemFields.find((i) => i.type === 'secret');
  const keyField = f.itemFields[0].key;
  const out = Object.create(null);
  const errors = [];
  const seen = new Set();
  (Array.isArray(rawRows) ? rawRows.slice(0, MAX_LIST) : []).forEach((r, i) => {
    const row = obj(r);
    const key = typeof row[keyField] === 'string' ? str(row[keyField], 500).trim() : '';
    const where = `${label} ${i + 1}: `;
    if (!key || BAD_KEYS.has(key)) { errors.push(`${where}${f.itemFields[0].label} is required`); return; }
    if (seen.has(key.toLowerCase())) { errors.push(`${where}${f.itemFields[0].label} must be unique`); return; }
    seen.add(key.toLowerCase());
    const next = typeof row[sf.key] === 'string' ? row[sf.key].trim().slice(0, MAX_SECRET) : '';
    if (next) out[key] = next;
    else if (typeof savedMap[key] === 'string' && savedMap[key] && Object.hasOwn(savedMap, key)) out[key] = savedMap[key];
    else if (sf.required) errors.push(`${where}${sf.label} is required`);
  });
  return { out, errors };
}

function checkFields(fields, input, saved, prefix = '') {
  const values = {};
  const errors = [];
  for (const f of fields) {
    if (f.type === 'secret') continue;
    const raw = has(input, f.key) ? input[f.key] : has(saved, f.key) ? saved[f.key] : undefined;
    const [v, err] = fieldValue(f, raw, prefix + f.label);
    values[f.key] = v;
    if (err) errors.push(err);
  }
  return { values, errors };
}

export function validateWidget(body, type, existing) {
  const b = obj(body);
  const ex = obj(existing);
  const pick = (k) => (has(b, k) ? b[k] : ex[k]);
  const errors = [];
  const viewIds = Object.keys(type.views);

  const view = pick('view') ?? viewIds[0];
  if (!viewIds.includes(view)) errors.push(`View must be one of: ${viewIds.join(', ')}`);
  const size = pick('size') ?? type.sizes[0];
  if (!type.sizes.includes(size)) errors.push(`Size must be one of: ${type.sizes.join(', ')}`);

  let interval = Number(pick('interval'));
  if (!Number.isFinite(interval)) interval = type.interval || 30;
  interval = Math.max(type.minInterval || 10, Math.min(3600, Math.round(interval)));

  let order = Number(pick('order'));
  order = Number.isFinite(order) ? Math.max(0, Math.min(9999, Math.round(order))) : 0;

  const verifyTls = typeof pick('verifyTls') === 'boolean' ? pick('verifyTls') : true;

  let badgeApp = pick('badgeApp');
  badgeApp = typeof badgeApp === 'string' ? badgeApp.trim() : '';
  if (badgeApp.length > 200) { errors.push('Badge app id is too long'); badgeApp = ''; }

  let page = pick('page');
  page = typeof page === 'string' && /^[a-z0-9-]{0,30}$/.test(page) ? page : '';

  const config = checkFields(type.fields, obj(b.config), obj(ex.config));
  const options = checkFields(type.options || [], obj(b.options), obj(ex.options));
  errors.push(...config.errors, ...options.errors);
  if (typeof type.validate === 'function' && !config.errors.length) errors.push(...type.validate(config.values));

  const secrets = {};
  const clear = new Set(Array.isArray(b.clearSecrets) ? b.clearSecrets : []);
  const given = obj(b.secrets);
  const saved = obj(ex.secrets);
  for (const f of type.fields) {
    if (f.type === 'list' && f.itemFields.some((i) => i.type === 'secret')) {
      const r = listSecrets(f, has(obj(b.config), f.key) ? obj(b.config)[f.key] : obj(ex.config)[f.key], obj(saved[f.key]), f.label);
      secrets[f.key] = r.out;
      errors.push(...r.errors);
      continue;
    }
    if (f.type !== 'secret') continue;
    const next = typeof given[f.key] === 'string' ? given[f.key].trim().slice(0, MAX_SECRET) : '';
    if (next) secrets[f.key] = next;
    else if (!clear.has(f.key) && typeof saved[f.key] === 'string' && saved[f.key]) secrets[f.key] = saved[f.key];
    if (f.required && !secrets[f.key]) errors.push(`${f.label} is required`);
  }

  const widget = {
    id: typeof ex.id === 'string' ? ex.id : randomUUID(),
    type: type.id,
    view: viewIds.includes(view) ? view : viewIds[0],
    title: str(pick('title'), 60) || type.name,
    size: type.sizes.includes(size) ? size : type.sizes[0],
    order,
    interval,
    verifyTls,
    config: config.values,
    options: options.values,
    secrets,
    badgeApp,
    page,
  };
  return { widget, errors };
}

// What the admin UI may see: everything except secret values.
export function publicWidget(w) {
  const secretsSet = {};
  for (const [k, v] of Object.entries(obj(w.secrets))) {
    if (v && typeof v === 'object') {
      const m = {};
      for (const [rk, rv] of Object.entries(v)) if (rv) m[rk] = true;
      secretsSet[k] = m;
    } else if (v) secretsSet[k] = true;
  }
  return {
    id: w.id, type: w.type, view: w.view, title: w.title, size: w.size, order: w.order,
    interval: w.interval, verifyTls: w.verifyTls !== false, config: obj(w.config), options: obj(w.options),
    secretsSet, badgeApp: w.badgeApp || '', page: w.page || '',
  };
}
