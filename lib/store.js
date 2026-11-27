// Persistent state: one JSON file, written atomically with owner-only permissions.
import fs from 'node:fs';
import path from 'node:path';

export const DATA_DIR = path.resolve(process.env.DATA_DIR || './data');
const FILE = path.join(DATA_DIR, 'homefrost.json');
const LEGACY_FILE = path.join(DATA_DIR, 'glassboard.json'); // name before the rename to HomeFrost

export function defaults() {
  return {
    version: 1,
    settings: {
      title: 'Home',
      publicHost: '',          // host used in discovered links; empty = whatever host you browse from
      openInNewTab: true,
      requireLogin: false,     // require sign-in to view the dashboard itself
      showSystem: true,
      wallpaper: 'aurora',     // aurora | ocean | sunset | graphite | custom
      wallpaperUrl: '',
      groupOrder: [],
      docker: { enabled: true, endpoint: '' },             // '' = /var/run/docker.sock
      truenas: { enabled: false, host: '', apiKey: '', verifyTls: true },
      showWidgets: true,
      units: 'metric',         // metric | imperial
    },
    admin: null,     // { salt, hash, N, r, p }
    apps: [],        // manually added apps
    overrides: {},   // edits to discovered apps, keyed by discovered id
    widgets: [],     // widget instances: { id, type, view, title, size, order, interval, verifyTls, config, options, secrets, badgeApp }
  };
}

export function load() {
  // Installs from before the rename keep their settings: move the old file into place once.
  if (!fs.existsSync(FILE) && fs.existsSync(LEGACY_FILE)) fs.renameSync(LEGACY_FILE, FILE);
  const d = defaults();
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT') return d;
    throw new Error(`Could not read ${FILE}: ${e.message}`);
  }
  const s = raw.settings || {};
  return {
    ...d,
    ...raw,
    settings: {
      ...d.settings,
      ...s,
      docker: { ...d.settings.docker, ...(s.docker || {}) },
      truenas: { ...d.settings.truenas, ...(s.truenas || {}) },
    },
    apps: Array.isArray(raw.apps) ? raw.apps : [],
    overrides: raw.overrides && typeof raw.overrides === 'object' ? raw.overrides : {},
    widgets: Array.isArray(raw.widgets)
      ? raw.widgets.filter((w) => w && typeof w === 'object' && typeof w.id === 'string' && typeof w.type === 'string')
      : [],
  };
}

export function save(state) {
  fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  const tmp = `${FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, FILE);
}
