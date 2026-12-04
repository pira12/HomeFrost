// Persistent state: one JSON file, written atomically with owner-only permissions.
import fs from 'node:fs';
import path from 'node:path';

export const DATA_DIR = path.resolve(process.env.DATA_DIR || './data');
const FILE = path.join(DATA_DIR, 'butler.json');
// earlier names of this file (HomeFrost, and Glassboard before that): an older install's settings move into place once
const LEGACY_FILES = ['homefrost.json', 'glassboard.json'].map((f) => path.join(DATA_DIR, f));

export function defaults() {
  return {
    version: 1,
    settings: {
      title: 'Home',
      address: '',             // how Butler addresses you: 'sir', 'madam', 'my lord', 'my lady', 'master', your own words, or ''
      publicHost: '',          // host used in discovered links; empty = whatever host you browse from
      openInNewTab: true,
      requireLogin: false,     // require sign-in to view the dashboard itself
      showSystem: true,
      wallpaper: 'aurora',     // aurora | ocean | sunset | graphite | forest | rose | midnight | dawn | colors | custom (image)
      wallpaperUrl: '',
      groupOrder: [],
      groupNames: {},          // names given to automatic groups: { media: 'Movies & TV' }
      groupFolders: [],        // groups shown as a folder
      customGroups: [],        // groups you added, kept even while empty
      groupSizes: {},          // width set by hand, in columns one app tile wide: { media: 3 }
      groupsSideBySide: true,  // small groups take only the width they need and share a row
      pageWidth: 'standard',   // narrow | standard | wide | full
      widgetsPosition: 'top',  // top | left | right of the apps (on wide screens)
      docker: { enabled: true, endpoint: '' },             // '' = /var/run/docker.sock
      truenas: { enabled: false, host: '', apiKey: '', verifyTls: true },
      traefik: { enabled: false, url: '', username: '', password: '', verifyTls: true, entrypoints: '' },
      npm: { enabled: false, url: '', email: '', password: '', verifyTls: true },
      kubernetes: { enabled: false, apiUrl: '', token: '', verifyTls: true },
      showWidgets: true,
      units: 'metric',         // metric | imperial
      language: 'auto',        // dashboard language: auto (the browser's) or a code from public/js/languages.js
      statusChecks: false,     // check whether apps answer over HTTP (opt-in)
      alerts: { enabled: false, kind: 'ntfy', url: '', token: '', chatId: '', chat: false, graceMinutes: 3, recovery: true }, // messages when apps go down
      search: { engine: 'duckduckgo', customUrl: '', suggestions: false },
      accent: '',              // '' = default blue, else #rrggbb
      themeMode: 'auto',       // auto | light | dark
      wallColors: ['#1a1446', '#6a3cff', '#00c2ff', '#ff4fa0', '#19e6b0'], // the "colors" wallpaper: background + 4 glows
      wallImage: '',           // uploaded wallpaper in DATA_DIR/wallpapers
      wallBlur: 0, wallBrightness: 100, wallMotion: true,
      glassTone: 'frosted',    // frosted | smoked (dark glass while the page is dark)
      glassOpacity: 100, glassBlur: 28, cornerRadius: 100,
      textFont: 'system', clockFont: 'system', clockWeight: 200, // fonts: see FONTS in public/js/theme.js
      clockFormat: 'auto', clockSeconds: false,                 // auto | 12h | 24h
      customCss: '',
      pages: [],               // [{ id, name, icon, groups: [group names] }]; empty = one page
      startPage: '',           // page id an installed app (PWA) opens on
      navPosition: 'bottom',   // where the page navbar sits: bottom | side | top
      oidc: { enabled: false, issuer: '', clientId: '', clientSecret: '', label: '', allowedUsers: [], allowedGroups: [] },
      headerAuth: { enabled: false, header: 'Remote-User', allowedUsers: [] },
      // the wall display at /wall: which dashboard pages' widgets it takes turns with, how long each stays,
      // whether it shows which apps are down, and when it dims for the night (dim 0 = never)
      wall: { pages: [], every: 60, status: true, nightFrom: '22:00', nightTo: '07:00', dim: 80 },
      // the assistant: a chat on the dashboard that reads apps, widgets and the server, through a model server you pick.
      // access: who may use it (admin = signed in; everyone = anyone who can see the dashboard)
      assistant: { enabled: false, provider: 'openai', baseUrl: '', model: '', models: [], apiKey: '', access: 'admin', notes: '' },
    },
    admin: null,     // { salt, hash, N, r, p }
    apps: [],        // manually added apps
    overrides: {},   // edits to discovered apps, keyed by discovered id
    widgets: [],     // widget instances: { id, type, view, title, size, order, interval, verifyTls, config, options, secrets, badgeApp, page }
    bookmarks: [],   // bookmark groups: { id, name, page, order, links: [{ title, url, icon }] }
    notes: {},       // notes widget content, keyed by widget id: { text, items: [{ id, text, done }] }
    rules: [],       // "tell me when" rules on widget values (lib/rules.js)
  };
}

const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});

// Fills in defaults for anything missing, so older files and backups load cleanly.
export function normalize(raw) {
  const d = defaults();
  const r = obj(raw);
  const s = obj(r.settings);
  const nested = {};
  for (const k of ['docker', 'truenas', 'traefik', 'npm', 'kubernetes', 'search', 'oidc', 'headerAuth', 'alerts', 'wall', 'assistant']) {
    nested[k] = { ...d.settings[k], ...obj(s[k]) };
  }
  return {
    ...d,
    ...r,
    settings: { ...d.settings, ...s, ...nested, pages: Array.isArray(s.pages) ? s.pages : [] },
    apps: Array.isArray(r.apps) ? r.apps : [],
    overrides: obj(r.overrides),
    widgets: Array.isArray(r.widgets)
      ? r.widgets.filter((w) => w && typeof w === 'object' && typeof w.id === 'string' && typeof w.type === 'string')
      : [],
    bookmarks: Array.isArray(r.bookmarks) ? r.bookmarks.filter((b) => b && typeof b === 'object' && typeof b.id === 'string') : [],
    notes: obj(r.notes),
    rules: Array.isArray(r.rules) ? r.rules.filter((x) => x && typeof x === 'object' && typeof x.id === 'string') : [],
  };
}

export function load() {
  // Installs from before the rename keep their settings: move the old file into place once.
  if (!fs.existsSync(FILE)) { const old = LEGACY_FILES.find((f) => fs.existsSync(f)); if (old) fs.renameSync(old, FILE); }
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT') return defaults();
    throw new Error(`Could not read ${FILE}: ${e.message}`);
  }
  return normalize(raw);
}

export function save(state) {
  fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  const tmp = `${FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, FILE);
}
