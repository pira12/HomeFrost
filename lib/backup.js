// Settings backup and restore. A backup holds everything except the admin password. Secrets
// (API keys, passwords, tokens) are left out unless asked for; when a backup without them is
// restored, the secrets already saved on this server are kept where they still apply.
import { defaults, normalize } from './store.js';
import { applySettings } from './settings.js';
import { appFields, cleanBookmarkGroup } from './apps.js';
import { validateWidget } from './widgets/validate.js';
import { randomUUID } from 'node:crypto';
import { storedRule, MAX_RULES } from './rules.js';

// ids are used in URLs: anything unusual in a hand-edited backup gets a fresh one
const safeId = (id) => (typeof id === 'string' && /^[\w-]{1,80}$/.test(id) ? id : randomUUID());

export const BACKUP_KIND = 'butler-backup';
const OLD_KINDS = ['homefrost-backup'];   // backups made before the rename restore too
const SETTING_SECRETS = [['truenas', 'apiKey'], ['traefik', 'password'], ['npm', 'password'], ['kubernetes', 'token'], ['oidc', 'clientSecret'], ['alerts', 'token']];
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});

export function createBackup(state, { includeSecrets = false, now = new Date() } = {}) {
  const data = structuredClone({
    settings: state.settings, apps: state.apps, overrides: state.overrides,
    widgets: state.widgets, bookmarks: state.bookmarks, notes: state.notes, rules: state.rules || [],
  });
  if (!includeSecrets) {
    for (const [k, f] of SETTING_SECRETS) if (data.settings[k]) data.settings[k][f] = '';
    for (const w of data.widgets) w.secrets = {};
  }
  return { kind: BACKUP_KIND, version: 1, exportedAt: now.toISOString(), includesSecrets: includeSecrets, data };
}

/** Returns { state, errors, warnings }. `state` is the restored state (admin password kept from `current`). */
export function restoreBackup(current, backup, { getType }) {
  const b = obj(backup);
  if ((b.kind !== BACKUP_KIND && !OLD_KINDS.includes(b.kind)) || !b.data || typeof b.data !== 'object') {
    return { state: null, errors: ['This is not a Butler backup file'], warnings: [] };
  }
  if (Number(b.version) > 1) return { state: null, errors: ['This backup is from a newer version of Butler'], warnings: [] };
  const raw = normalize(b.data);
  const errors = [];
  const warnings = [];

  // settings: re-validated like an admin-page save; secrets missing from the backup keep this server's values
  const incoming = structuredClone(raw.settings);
  for (const [k, f] of SETTING_SECRETS) if (!incoming[k]?.[f]) incoming[k][f] = current.settings[k]?.[f] || '';
  const { settings, errors: sErr } = applySettings(defaults().settings, incoming);
  for (const [k, f] of SETTING_SECRETS) settings[k][f] = incoming[k][f] || '';
  // an uploaded wallpaper is a file on this server, not part of the backup: keep the current one
  settings.wallImage = current.settings.wallImage || '';
  if (settings.wallpaper === 'custom' && !settings.wallImage && !settings.wallpaperUrl) settings.wallpaper = 'aurora';
  errors.push(...sErr);

  const apps = [];
  for (const a of raw.apps.slice(0, 500)) {
    const o = obj(a);
    const { fields, errors: e } = appFields(o, { requireCore: true });
    if (e.length || typeof o.id !== 'string' || !o.id.startsWith('manual:')) { warnings.push(`Skipped app "${String(o.title || o.id || '?').slice(0, 40)}"`); continue; }
    apps.push({ id: o.id.slice(0, 100), group: '', icon: '', description: '', order: 100, hidden: false, ...fields });
  }

  const overrides = {};
  for (const [id, o] of Object.entries(raw.overrides).slice(0, 2000)) {
    const { fields, errors: e } = appFields(obj(o), { requireCore: false });
    if (!e.length && Object.keys(fields).length && id.length <= 200) overrides[id] = fields;
  }

  const widgets = [];
  const currentById = new Map(current.widgets.map((w) => [w.id, w]));
  for (const w of raw.widgets.slice(0, 100)) {
    const type = getType(w.type);
    if (!type) { warnings.push(`Skipped widget "${String(w.title || w.type).slice(0, 40)}": the ${String(w.type).slice(0, 40)} widget is not available`); continue; }
    const id = safeId(w.id);
    if (widgets.some((x) => x.id === id)) continue; // duplicate
    const saved = currentById.get(id);
    const secrets = { ...(saved?.type === w.type ? obj(saved.secrets) : {}), ...obj(w.secrets) };
    const { widget, errors: e } = validateWidget({ ...w, secrets: {} }, type, { id, secrets });
    widget.page = typeof w.page === 'string' && /^[a-z0-9-]{0,30}$/.test(w.page) ? w.page : '';
    if (e.length) warnings.push(`Widget "${widget.title}" needs attention: ${e.join('. ')}`);
    widgets.push(widget);
  }

  const bookmarks = [];
  for (const g of raw.bookmarks.slice(0, 50)) {
    const { group, errors: e } = cleanBookmarkGroup(g, { id: safeId(g.id) });
    if (e.length) { warnings.push(`Skipped bookmark group "${String(g.name || '?').slice(0, 40)}"`); continue; }
    bookmarks.push(group);
  }

  const notes = {};
  for (const w of widgets) if (Object.hasOwn(raw.notes, w.id) && raw.notes[w.id]) notes[w.id] = cleanNotes(raw.notes[w.id]);

  const widgetIds = new Set(widgets.map((w) => w.id));
  const rules = raw.rules.slice(0, MAX_RULES).map((r) => storedRule(r, widgetIds)).filter(Boolean);
  if (rules.length < Math.min(raw.rules.length, MAX_RULES)) warnings.push('Skipped rules for widgets that are not in the backup');

  if (errors.length) return { state: null, errors, warnings };
  return { state: { ...current, settings, apps, overrides, widgets, bookmarks, notes, rules }, errors, warnings };
}

export const MAX_NOTE = 20000;
export const MAX_TODOS = 100;

export function cleanNotes(n) {
  const o = obj(n);
  const text = typeof o.text === 'string' ? o.text.slice(0, MAX_NOTE) : '';
  const items = (Array.isArray(o.items) ? o.items : []).slice(0, MAX_TODOS).map((it, i) => {
    const x = obj(it);
    return {
      id: typeof x.id === 'string' && /^[\w-]{1,40}$/.test(x.id) ? x.id : `t${Date.now().toString(36)}${i}`,
      text: typeof x.text === 'string' ? x.text.trim().slice(0, 300) : '',
      done: x.done === true,
    };
  }).filter((x) => x.text);
  return { text, items };
}
