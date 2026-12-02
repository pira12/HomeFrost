// Admin → Appearance → Theme: quick themes, mode, wallpaper, colours, image upload, glass.
// Every change is previewed on this page at once; Save stores it for the dashboard.
import { api, el, toast, renderClock, setTimeFormat } from './common.js';
import { PRESETS, THEME_DEFAULTS, FONTS, WALL_EFFECTS, applyTheme, themeOf, hourOptions } from './theme.js';

const $ = (id) => document.getElementById(id);
const ACCENTS = ['#0a84ff', '#5e5ce6', '#bf5af2', '#ff375f', '#ff9f0a', '#ffd60a', '#30d158', '#64d2ff'];
const KEYS = ['themeMode', 'wallpaper', 'wallpaperUrl', 'wallColors', 'wallBlur', 'wallBrightness', 'wallMotion', 'wallEffect', 'glassTone', 'glassOpacity', 'glassBlur', 'cornerRadius', 'accent',
  'textFont', 'clockFont', 'clockWeight', 'clockFormat', 'clockSeconds'];
const WEIGHTS = { 100: 'Thin', 200: 'Extra light', 300: 'Light', 400: 'Regular', 500: 'Medium', 600: 'Semibold', 700: 'Bold', 800: 'Extra bold', 900: 'Black' };
let ctx = null;   // { getState, setState, saveSettings }
let draft = null; // the theme being edited
let saved = '';   // JSON of the saved theme, to show "not saved yet"

const form = () => $('theme-form');
const pick = (s) => Object.fromEntries(KEYS.map((k) => [k, s[k]]));

const UNITS = { wallBlur: (v) => `${v} px`, wallBrightness: (v) => `${v}%`, glassOpacity: (v) => `${v}%`, glassBlur: (v) => `${v} px`, cornerRadius: (v) => `${v}%`, clockWeight: (v) => WEIGHTS[v] || v };

// ---------- colours ----------
function hslHex(h, s, l) {
  s /= 100; l /= 100;
  const f = (n) => { const k = (n + h / 30) % 12; const c = l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)); return Math.round(c * 255).toString(16).padStart(2, '0'); };
  return `#${f(0)}${f(8)}${f(4)}`;
}
/** A dark background and four glows that go together: neighbouring hues plus one contrast. */
function shufflePalette() {
  const h = Math.floor(Math.random() * 360);
  return [hslHex(h, 45, 9), hslHex(h, 85, 60), hslHex((h + 40) % 360, 85, 58), hslHex((h + 180) % 360, 80, 62), hslHex((h + 320) % 360, 80, 55)];
}

// ---------- form <-> draft ----------
function fill() {
  const f = form().elements;
  const t = draft;
  f.themeMode.value = t.themeMode;
  f.wallpaper.value = t.wallpaper;
  f.wallpaperUrl.value = t.wallpaperUrl || '';
  t.wallColors.forEach((c, i) => { f[`c${i}`].value = c; });
  for (const k of Object.keys(UNITS)) { f[k].value = t[k]; $(`o-${k}`).textContent = UNITS[k](t[k]); }
  f.wallEffect.value = t.wallEffect;
  f.clockFormat.value = t.clockFormat;
  f.glassTone.value = t.glassTone;
  f.clockSeconds.checked = t.clockSeconds;
  for (const b of document.querySelectorAll('#clock-fonts .font-tile')) b.setAttribute('aria-checked', String(b.dataset.font === t.clockFont));
  for (const b of document.querySelectorAll('#text-fonts .font-chip')) b.setAttribute('aria-checked', String(b.dataset.font === t.textFont));
  f.accent.value = t.accent || '#0a84ff';
  for (const b of document.querySelectorAll('.accent-dot')) b.setAttribute('aria-pressed', String(b.dataset.color === (t.accent || '#0a84ff')));
  $('wall-colors').classList.toggle('hidden', t.wallpaper !== 'colors');
  $('wall-image').classList.toggle('hidden', t.wallpaper !== 'custom');
  $('sw-colors').style.background = `radial-gradient(circle at 25% 30%, ${t.wallColors[1]}, transparent 60%), radial-gradient(circle at 75% 70%, ${t.wallColors[2]}, transparent 60%), radial-gradient(circle at 70% 20%, ${t.wallColors[3]}, transparent 55%), ${t.wallColors[0]}`;
  const img = ctx.getState().settings.wallImage;
  const src = img ? `/wallpaper/${img}` : t.wallpaperUrl;
  $('image-preview').style.backgroundImage = src ? `url(${JSON.stringify(src)})` : '';
  $('image-preview').classList.toggle('empty', !src);
  $('sw-image').style.backgroundImage = src ? `url(${JSON.stringify(src)})` : '';
  $('wall-file-remove').classList.toggle('hidden', !img);
  for (const p of document.querySelectorAll('.preset')) p.setAttribute('aria-pressed', String(matches(p.dataset.id)));
}

function matches(id) {
  const p = PRESETS.find((x) => x.id === id);
  const norm = (k, v) => (k === 'accent' ? v || '#0a84ff' : v);
  return !!p && Object.entries(p).every(([k, v]) => k === 'id' || k === 'name' || JSON.stringify(norm(k, draft[k])) === JSON.stringify(norm(k, v)));
}

function tickPreview() {
  setTimeFormat(hourOptions(draft));
  renderClock($('clock-preview'), new Date(), { seconds: draft.clockSeconds });
}

function preview() {
  applyTheme({ ...ctx.getState().settings, ...draft });
  tickPreview();
  $('theme-unsaved').classList.toggle('hidden', JSON.stringify(draft) === saved);
}

function read() {
  const f = form().elements;
  draft.themeMode = f.themeMode.value || 'auto';
  draft.wallpaper = f.wallpaper.value;
  draft.wallpaperUrl = f.wallpaperUrl.value.trim();
  draft.wallColors = [0, 1, 2, 3, 4].map((i) => f[`c${i}`].value);
  for (const k of Object.keys(UNITS)) draft[k] = Number(f[k].value);
  draft.wallEffect = f.wallEffect.value || 'glow';
  draft.wallMotion = draft.wallEffect !== 'none';
  draft.clockFormat = f.clockFormat.value || 'auto';
  draft.glassTone = f.glassTone.value || 'frosted';
  draft.clockSeconds = f.clockSeconds.checked;
}

// ---------- animation ----------
function effectChoices() {
  $('wall-effects').replaceChildren(...Object.entries(WALL_EFFECTS).map(([id, name]) => {
    const label = el('label');
    const input = el('input');
    input.type = 'radio';
    input.name = 'wallEffect';
    input.value = id;
    label.append(input, el('span', null, name));
    return label;
  }));
}

// ---------- presets ----------
function presetSwatch(p) {
  const t = themeOf({ ...THEME_DEFAULTS, ...p });
  const b = el('button', 'preset');
  b.type = 'button';
  b.dataset.id = p.id;
  b.setAttribute('role', 'listitem');
  b.setAttribute('aria-pressed', 'false');
  const sw = el('i', `sw ${t.wallpaper}`);
  if (t.wallpaper === 'colors') sw.style.background = `radial-gradient(circle at 25% 30%, ${t.wallColors[1]}, transparent 60%), radial-gradient(circle at 75% 70%, ${t.wallColors[2]}, transparent 60%), ${t.wallColors[0]}`;
  const dot = el('span', 'preset-accent');
  dot.style.background = t.accent || '#0a84ff';
  sw.append(dot);
  b.append(sw, el('span', null, p.name));
  b.addEventListener('click', () => {
    const { id, name, ...fields } = p;
    // a preset sets its own look and puts the effects back to normal
    draft = { ...draft, wallBlur: 0, wallBrightness: 100, wallMotion: true, wallEffect: 'glow', glassTone: 'frosted', glassOpacity: 100, glassBlur: 28, cornerRadius: 100, ...fields };
    fill(); preview();
  });
  return b;
}

// ---------- wallpaper upload ----------
// Photos over 10 MB, or huge ones, are scaled to at most 3840 px wide and re-encoded as JPEG in the browser.
async function prepare(file) {
  const big = file.size > 9.5 * 1024 * 1024;
  let bitmap = null;
  try { bitmap = await createImageBitmap(file); } catch { /* GIF/AVIF in some browsers: send as is */ }
  if (bitmap && (big || bitmap.width > 5000)) {
    const scale = Math.min(1, 3840 / bitmap.width);
    const c = document.createElement('canvas');
    c.width = Math.round(bitmap.width * scale); c.height = Math.round(bitmap.height * scale);
    c.getContext('2d').drawImage(bitmap, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.88);
  }
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(new Error('Could not read that file'));
    r.readAsDataURL(file);
  });
}

async function upload(file) {
  const label = document.querySelector('#wall-image .file-btn');
  label.classList.add('busy');
  try {
    const dataUrl = await prepare(file);
    const r = await api('/api/admin/wallpaper', { method: 'POST', body: { dataUrl } });
    ctx.setState(r.settings);
    draft.wallpaper = 'custom';
    fill(); preview();
    toast('Wallpaper uploaded');
  } catch (e) { toast(e.message, true); }
  label.classList.remove('busy');
}

// ---------- init ----------
export function fillTheme(st) {
  draft = themeOf(pick(st.settings));
  draft.wallpaperUrl = st.settings.wallpaperUrl || '';
  saved = JSON.stringify(draft);
  fill();
  preview();
}

function fontPickers() {
  const sample = new Intl.DateTimeFormat([], { hour: 'numeric', minute: '2-digit', hourCycle: 'h23' }).format(new Date(2024, 0, 1, 9, 41));
  $('clock-fonts').append(...Object.entries(FONTS).map(([id, f]) => {
    const b = el('button', 'font-tile');
    b.type = 'button';
    b.dataset.font = id;
    b.setAttribute('role', 'radio');
    const digits = el('b', null, sample);
    digits.style.fontFamily = f.stack;
    digits.style.fontWeight = 'var(--clock-weight, 200)';
    b.append(digits, el('small', null, f.name));
    b.addEventListener('click', () => { draft.clockFont = id; fill(); preview(); });
    return b;
  }));
  $('text-fonts').append(...Object.entries(FONTS).map(([id, f]) => {
    const b = el('button', 'font-chip');
    b.type = 'button';
    b.dataset.font = id;
    b.setAttribute('role', 'radio');
    const aa = el('b', null, 'Aa');
    aa.style.fontFamily = f.stack;
    b.append(aa, el('small', null, f.name));
    b.addEventListener('click', () => { draft.textFont = id; fill(); preview(); });
    return b;
  }));
}

export function initTheme(deps) {
  ctx = deps;
  effectChoices();
  fontPickers();
  setInterval(() => { if (draft && !document.hidden) tickPreview(); }, 1000);
  $('presets').append(...PRESETS.map(presetSwatch));
  const dots = ACCENTS.map((c) => {
    const b = el('button', 'accent-dot');
    b.type = 'button';
    b.dataset.color = c;
    b.style.background = c;
    b.setAttribute('aria-label', `Accent ${c}`);
    b.addEventListener('click', () => { draft.accent = c === '#0a84ff' ? '' : c; fill(); preview(); });
    return b;
  });
  $('accent-row').prepend(...dots);

  const f = form();
  f.addEventListener('input', (e) => {
    if (e.target.name === 'accent') { draft.accent = e.target.value; fill(); preview(); return; }
    if (!e.target.name) return;
    read(); fill(); preview();
  });
  f.addEventListener('change', (e) => { if (['wallpaper', 'wallEffect', 'themeMode', 'clockFormat', 'glassTone'].includes(e.target.name)) { read(); fill(); preview(); } });
  $('accent-reset').addEventListener('click', () => { draft.accent = ''; fill(); preview(); });
  $('shuffle-colors').addEventListener('click', () => { draft.wallColors = shufflePalette(); draft.wallpaper = 'colors'; fill(); preview(); });
  $('theme-reset').addEventListener('click', () => {
    draft = { ...themeOf(THEME_DEFAULTS), wallpaperUrl: draft.wallpaperUrl };
    fill(); preview();
    toast('Default theme: Save to keep it');
  });
  $('wall-file').addEventListener('change', (e) => { const file = e.target.files[0]; e.target.value = ''; if (file) upload(file); });
  $('wall-file-remove').addEventListener('click', async () => {
    if (!confirm('Remove the uploaded wallpaper?')) return;
    try { const r = await api('/api/admin/wallpaper', { method: 'DELETE' }); ctx.setState(r.settings); draft.wallpaper = r.settings.wallpaper; fill(); preview(); }
    catch (e) { toast(e.message, true); }
  });
  f.addEventListener('submit', (e) => {
    e.preventDefault();
    if (draft.wallpaper === 'custom' && !ctx.getState().settings.wallImage && !draft.wallpaperUrl) { toast('Upload an image or enter its address first', true); return; }
    ctx.saveSettings({ ...draft }, 'Theme saved').then((ok) => {
      if (!ok) return;
      const link = document.querySelector('link[href^="/custom.css"]');
      if (link) link.href = `/custom.css?v=${Date.now()}`;
    });
  });
}
