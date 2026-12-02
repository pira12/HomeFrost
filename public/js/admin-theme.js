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
  const video = isVideoName(img);
  if (!upload) previewBox(video ? { video: src } : { image: src });
  $('sw-image').style.backgroundImage = src && !video ? `url(${JSON.stringify(src)})` : '';
  $('sw-image').classList.toggle('is-video', video);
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
// Photos, animated GIF/WebP and MP4/WebM videos. The file is checked here first (type, size) so you hear about a
// problem at once, then sent as it is with a progress bar you can cancel. Only big still photos (JPEG, PNG,
// AVIF) are made smaller first: GIF and WebP may be animated, and re-encoding would freeze them.
const MB = 1024 * 1024;
const LIMITS = { image: 25 * MB, video: 100 * MB };
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'];
const VIDEO_TYPES = ['video/mp4', 'video/webm'];
const RESIZABLE = ['image/jpeg', 'image/png', 'image/avif'];
const sizeText = (n) => (n >= MB ? `${(n / MB).toFixed(n >= 10 * MB ? 0 : 1)} MB` : `${Math.max(1, Math.round(n / 1024))} kB`);
const isVideoName = (name) => /\.(mp4|webm)$/i.test(name || '');

function kindOf(file) {
  const type = file.type || (/\.mp4$/i.test(file.name) ? 'video/mp4' : /\.webm$/i.test(file.name) ? 'video/webm' : /\.gif$/i.test(file.name) ? 'image/gif' : '');
  if (VIDEO_TYPES.includes(type)) return { kind: 'video', type };
  if (IMAGE_TYPES.includes(type)) return { kind: 'image', type };
  return { kind: null, type };
}

let upload = null;   // { xhr, file, objectUrl } while one runs
let lastFile = null; // for Try again
let doneTimer = 0;

// `retry`: offer Try again (a lost connection, a server problem), not for a file that can never work.
function status(state, { file, pct = 0, text = '', retry = true } = {}) {
  const box = $('upload-status');
  clearTimeout(doneTimer);
  box.classList.remove('hidden');
  box.dataset.state = state; // preparing | uploading | checking | done | error | cancelled
  if (file) $('up-name').textContent = `${file.name} · ${sizeText(file.size)}`;
  $('up-state').textContent = text;
  const bar = $('up-bar');
  bar.style.setProperty('--pct', `${state === 'done' || state === 'checking' ? 100 : pct}%`);
  bar.setAttribute('aria-valuenow', String(Math.round(state === 'done' ? 100 : pct)));
  $('up-cancel').classList.toggle('hidden', !['preparing', 'uploading'].includes(state));
  $('up-retry').classList.toggle('hidden', !['error', 'cancelled'].includes(state) || !lastFile || !retry);
  $('wall-drop').classList.toggle('busy', ['preparing', 'uploading', 'checking'].includes(state));
  if (state === 'done') doneTimer = setTimeout(() => box.classList.add('hidden'), 6000);
}

// What you picked, right away in the preview box, while it uploads.
function showLocalPreview(file, kind) {
  upload.objectUrl = URL.createObjectURL(file);
  previewBox(kind === 'video' ? { video: upload.objectUrl } : { image: upload.objectUrl });
}

function previewBox({ image = '', video = '' } = {}) {
  const box = $('image-preview');
  box.replaceChildren();
  box.style.backgroundImage = image ? `url(${JSON.stringify(image)})` : '';
  if (video) {
    const v = document.createElement('video');
    v.muted = true; v.loop = true; v.autoplay = true; v.playsInline = true; v.src = video;
    v.setAttribute('aria-hidden', 'true');
    box.append(v);
  }
  box.classList.toggle('empty', !image && !video);
}

async function shrink(file) {
  let bitmap;
  try { bitmap = await createImageBitmap(file); } catch { return file; }
  if (file.size <= LIMITS.image && bitmap.width <= 5000) return file;
  const scale = Math.min(1, 3840 / bitmap.width);
  const c = document.createElement('canvas');
  c.width = Math.round(bitmap.width * scale); c.height = Math.round(bitmap.height * scale);
  c.getContext('2d').drawImage(bitmap, 0, 0, c.width, c.height);
  return new Promise((resolve) => c.toBlob((b) => resolve(b || file), 'image/jpeg', 0.88));
}

async function startUpload(file) {
  if (upload) return; // one at a time
  lastFile = file;
  const { kind, type } = kindOf(file);
  if (!kind) {
    const mov = type === 'video/quicktime' || /\.mov$/i.test(file.name);
    status('error', { file, retry: false, text: mov
      ? 'QuickTime (.mov) videos, like the ones an iPhone makes, don\'t play in every browser. Save or export it as MP4 first.'
      : 'HomeFrost can use JPEG, PNG, WebP, AVIF and GIF images, and MP4 or WebM videos.' });
    return;
  }
  const resizable = RESIZABLE.includes(type);
  if (file.size > LIMITS[kind] && !resizable) {
    status('error', { file, retry: false, text: `${kind === 'video' ? 'Videos' : 'GIF and WebP images'} can be ${sizeText(LIMITS[kind])} at most. ${kind === 'video' ? 'A shorter clip, or a lower resolution, will fit.' : ''}`.trim() });
    return;
  }
  upload = { xhr: null, file, objectUrl: '' };
  showLocalPreview(file, kind);
  let body = file;
  if (resizable && (file.size > LIMITS.image || file.size > 4 * MB)) {
    status('preparing', { file, text: 'Preparing… making a big photo smaller' });
    body = await shrink(file);
    if (!upload) return; // cancelled meanwhile
    if (body.size > LIMITS.image) { finish(); status('error', { file, retry: false, text: `This photo is still over ${sizeText(LIMITS.image)} after making it smaller.` }); return; }
  }
  status('uploading', { file, pct: 0, text: 'Uploading… 0%' });
  const xhr = new XMLHttpRequest();
  upload.xhr = xhr;
  xhr.open('POST', '/api/admin/wallpaper');
  xhr.setRequestHeader('Content-Type', 'application/octet-stream');
  xhr.setRequestHeader('X-HomeFrost-Upload', '1');
  xhr.upload.onprogress = (e) => {
    if (!e.lengthComputable) return;
    const pct = (e.loaded / e.total) * 100;
    status('uploading', { pct, text: `Uploading… ${Math.floor(pct)}% · ${sizeText(e.loaded)} of ${sizeText(e.total)}` });
  };
  xhr.upload.onload = () => status('checking', { text: 'Checking the file…' });
  xhr.onload = () => {
    let r = {};
    try { r = JSON.parse(xhr.responseText); } catch { /* not JSON */ }
    if (xhr.status >= 200 && xhr.status < 300 && r.settings) {
      ctx.setState(r.settings);
      draft.wallpaper = 'custom';
      // the server has already switched the dashboard to it: that part is saved, other edits may not be
      saved = JSON.stringify({ ...JSON.parse(saved || '{}'), wallpaper: 'custom' });
      finish();
      fill(); preview();
      status('done', { text: `Done. Your ${kind === 'video' ? 'video' : 'wallpaper'} is on the dashboard now.` });
      lastFile = null;
    } else {
      finish();
      status('error', { text: r.error || `The upload didn't work (HTTP ${xhr.status}).`, retry: xhr.status >= 500 || xhr.status === 0 });
      fill();
    }
  };
  xhr.onerror = () => { finish(); status('error', { text: 'The connection to HomeFrost was lost during the upload.' }); fill(); };
  xhr.onabort = () => { finish(); status('cancelled', { text: 'Cancelled. Nothing was changed.' }); fill(); };
  xhr.send(body);
}

function finish() {
  if (upload?.objectUrl) URL.revokeObjectURL(upload.objectUrl);
  upload = null;
}

function cancelUpload() {
  if (!upload) return;
  if (upload.xhr) upload.xhr.abort();
  else { finish(); status('cancelled', { text: 'Cancelled. Nothing was changed.' }); fill(); }
}

function dropZone() {
  const zone = $('wall-drop');
  const has = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
  zone.addEventListener('dragenter', (e) => { if (has(e)) { e.preventDefault(); zone.classList.add('drag-over'); } });
  zone.addEventListener('dragover', (e) => { if (has(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
  zone.addEventListener('dragleave', (e) => { if (!zone.contains(e.relatedTarget)) zone.classList.remove('drag-over'); });
  zone.addEventListener('drop', (e) => {
    e.preventDefault();
    zone.classList.remove('drag-over');
    const file = e.dataTransfer.files?.[0];
    if (file) startUpload(file);
  });
  $('up-cancel').addEventListener('click', cancelUpload);
  $('up-retry').addEventListener('click', () => { if (lastFile) startUpload(lastFile); });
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
  $('wall-file').addEventListener('change', (e) => { const file = e.target.files[0]; e.target.value = ''; if (file) startUpload(file); });
  dropZone();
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
