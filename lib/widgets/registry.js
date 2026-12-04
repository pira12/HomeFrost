// Loads widget types from lib/widgets/types/*.js and checks their metadata.
// Files starting with "_" are shared helpers, not types. A broken type is skipped
// with a warning so it can never stop Butler from starting.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { checkActions } from './actions.js';
import { checkSearch } from './search.js';

const DEFAULT_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'types');
const CATALOG_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'catalog');
export const CATEGORIES = ['Built-in', 'Media', 'Downloads', 'Network', 'Home & Monitoring', 'Files & Photos', 'Other'];
export const SIZES = ['small', 'medium', 'large'];
export const FIELD_TYPES = ['url', 'text', 'secret', 'number', 'boolean', 'select', 'textarea', 'list'];
const FIELD_KEYS = ['key', 'label', 'type', 'required', 'placeholder', 'help', 'default', 'options', 'min', 'max', 'itemFields'];

let types = new Map();

const isStr = (v) => typeof v === 'string' && v.length > 0;

function checkFields(fields, where, { allowSecret = true, allowList = true } = {}) {
  if (!Array.isArray(fields)) throw new Error(`${where} must be an array`);
  const seen = new Set();
  for (const f of fields) {
    if (!f || typeof f !== 'object') throw new Error(`${where} has a non-object entry`);
    if (typeof f.key !== 'string' || !/^[A-Za-z][A-Za-z0-9_]{0,40}$/.test(f.key)) throw new Error(`${where}: bad key "${f.key}"`);
    if (seen.has(f.key)) throw new Error(`${where}: duplicate key "${f.key}"`);
    seen.add(f.key);
    if (!isStr(f.label)) throw new Error(`${where}.${f.key}: label is required`);
    if (!FIELD_TYPES.includes(f.type)) throw new Error(`${where}.${f.key}: unknown type "${f.type}"`);
    if (f.type === 'secret' && !allowSecret) throw new Error(`${where}.${f.key}: secret not allowed here`);
    if (f.type === 'list' && !allowList) throw new Error(`${where}.${f.key}: list not allowed here`);
    if (f.type === 'select' && (!Array.isArray(f.options) || !f.options.length)) throw new Error(`${where}.${f.key}: select needs options`);
    if (f.type === 'list') {
      // A list may hold one secret item field (e.g. header values), keyed by the leading required text field.
      checkFields(f.itemFields, `${where}.${f.key}.itemFields`, { allowSecret, allowList: false });
      const secrets = f.itemFields.filter((i) => i.type === 'secret');
      const lead = f.itemFields[0];
      if (secrets.length > 1 || (secrets.length && !(lead.type === 'text' && lead.required === true))) {
        throw new Error(`${where}.${f.key}: a secret item field needs exactly one secret and a required text field first`);
      }
    }
  }
}

export function checkType(t, fileId) {
  if (!t || typeof t !== 'object') throw new Error('no default export');
  if (typeof t.id !== 'string' || !/^[a-z0-9-]+$/.test(t.id)) throw new Error('id must match /^[a-z0-9-]+$/');
  if (t.id !== fileId) throw new Error(`id "${t.id}" does not match the file name`);
  for (const k of ['name', 'icon']) if (!isStr(t[k])) throw new Error(`${k} is required`);
  if (typeof t.description !== 'string') throw new Error('description must be a string');
  if (!CATEGORIES.includes(t.category)) throw new Error(`unknown category "${t.category}"`);
  checkFields(t.fields, 'fields');
  if (t.options !== undefined) checkFields(t.options, 'options', { allowSecret: false, allowList: false });
  if (!t.views || typeof t.views !== 'object' || !Object.keys(t.views).length) throw new Error('views must have at least one entry');
  for (const [k, v] of Object.entries(t.views)) if (!/^[a-z0-9-]+$/.test(k) || !isStr(v)) throw new Error(`bad view "${k}"`);
  if (!Array.isArray(t.sizes) || !t.sizes.length || t.sizes.some((s) => !SIZES.includes(s)) || new Set(t.sizes).size !== t.sizes.length) {
    throw new Error('sizes must be a non-empty subset of small, medium, large');
  }
  if (t.badge !== undefined && !isStr(t.badge)) throw new Error('badge must be a string');
  if (t.interval !== undefined && !(Number.isFinite(t.interval) && t.interval >= 10 && t.interval <= 3600)) throw new Error('interval must be 10-3600 seconds');
  if (t.minInterval !== undefined && !(Number.isFinite(t.minInterval) && t.minInterval >= 10 && t.minInterval <= 3600)) throw new Error('minInterval must be 10-3600 seconds');
  if (t.minInterval !== undefined && (t.interval ?? 30) < t.minInterval) throw new Error('interval must not be below minInterval');
  if (typeof t.fetch !== 'function' && typeof t.local !== 'function') throw new Error('fetch (or local) must be a function');
  if (t.local !== undefined && typeof t.local !== 'function') throw new Error('local must be a function');
  if (t.validate !== undefined && typeof t.validate !== 'function') throw new Error('validate must be a function');
  if (t.demo !== undefined && typeof t.demo !== 'function') throw new Error('demo must be a function');
  checkActions(t.actions);
  checkSearch(t.search);
  if (t.renderer !== undefined && !(typeof t.renderer === 'string' && /^[a-z0-9-]+$/.test(t.renderer))) throw new Error('renderer must match /^[a-z0-9-]+$/');
}

/** The service catalog (lib/widgets/catalog, adapted from Valet): many declarative types per file.
 *  A hand-made type of the same id wins, since it knows more about its service. */
export async function loadCatalog(into, dir = CATALOG_DIR) {
  let files = [];
  try { files = fs.readdirSync(dir).filter((f) => f.endsWith('.js') && !f.startsWith('_')).sort(); }
  catch { return into; }
  let adapter;
  try { adapter = await import(pathToFileURL(path.join(dir, '_service.js')).href); }
  catch (e) { console.warn(`[widgets] skipped the service catalog: ${e.message}`); return into; }
  for (const file of files) {
    let mod;
    try { mod = await import(pathToFileURL(path.join(dir, file)).href); }
    catch (e) { console.warn(`[widgets] skipped catalog ${file}: ${e.message}`); continue; }
    for (const entry of Array.isArray(mod.default) ? mod.default : []) {
      if (!adapter.isService(entry)) continue;
      const def = adapter.defOf(entry);
      if (into.has(def.type)) continue;
      try {
        const t = adapter.toType(def, mod.category);
        // two entries for one product (Portainer and Portainer on Kubernetes) need names that tell them apart
        const twin = [...into.values()].find((o) => o.name === t.name);
        if (twin) {
          const rest = t.id.startsWith(`${twin.id}-`) ? t.id.slice(twin.id.length + 1) : t.id;
          t.name = `${t.name} (${rest.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase())})`;
        }
        checkType(t, t.id);
        into.set(t.id, t);
      } catch (e) {
        console.warn(`[widgets] skipped catalog type ${def.type} (${file}): ${e.message}`);
      }
    }
  }
  return into;
}

export async function loadTypes(dir = process.env.BUTLER_WIDGET_TYPES_DIR || process.env.HOMEFROST_WIDGET_TYPES_DIR || DEFAULT_DIR) {
  const next = new Map();
  let files = [];
  try { files = fs.readdirSync(dir).filter((f) => f.endsWith('.js') && !f.startsWith('_')).sort(); }
  catch (e) { console.warn(`[widgets] could not read widget types (${e.code || e.message})`); }
  for (const file of files) {
    const fileId = file.slice(0, -3);
    try {
      const mod = await import(pathToFileURL(path.join(dir, file)).href);
      checkType(mod.default, fileId);
      next.set(fileId, mod.default);
    } catch (e) {
      console.warn(`[widgets] skipped widget type ${file}: ${e.message}`);
    }
  }
  if (dir === DEFAULT_DIR) await loadCatalog(next); // a custom types folder (tests) gets only its own types
  types = next;
  return types;
}

export const getType = (id) => types.get(id);

const cleanField = (f) => {
  const out = {};
  for (const k of FIELD_KEYS) if (f[k] !== undefined) out[k] = k === 'itemFields' ? f[k].map(cleanField) : structuredClone(f[k]);
  return out;
};

// Metadata for the admin UI: plain data only.
export function catalog() {
  return [...types.values()].map((t) => ({
    id: t.id, name: t.name, category: t.category, icon: t.icon, description: t.description,
    builtin: t.builtin === true,
    fields: t.fields.map(cleanField),
    views: { ...t.views },
    sizes: [...t.sizes],
    options: (t.options || []).map(cleanField),
    badge: t.badge || null,
    interval: t.interval || 30,
    minInterval: t.minInterval || 10,
    hasDemo: typeof t.demo === 'function',
    local: typeof t.local === 'function',
    renderer: t.renderer || null,
    source: t.source || null,
  }));
}
