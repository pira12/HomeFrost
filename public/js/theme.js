// The look of HomeFrost from its settings: CSS variables and <html> attributes.
// Shared by the server (it writes /custom.css and pre-renders the attributes, so pages never flash
// the default theme) and the browser (live preview while you change Appearance settings).
// No DOM access at the top level: server.js imports this file.

export const THEME_DEFAULTS = {
  themeMode: 'auto',          // auto | light | dark
  wallpaper: 'aurora',
  wallColors: ['#1a1446', '#6a3cff', '#00c2ff', '#ff4fa0', '#19e6b0'], // background + four glows, for "colors"
  wallBlur: 0,                // px, 0-30, for image wallpapers mostly
  wallBrightness: 100,        // %, 40-130
  wallMotion: true,           // the glows drift slowly
  glassOpacity: 100,          // %, 30-200 of the default glass tint
  glassBlur: 28,              // px, 0-60
  cornerRadius: 100,          // %, 25-150 of the default roundness
  accent: '',
};

export const WALLPAPERS = ['aurora', 'ocean', 'sunset', 'graphite', 'forest', 'rose', 'midnight', 'dawn', 'colors', 'custom'];

// One-click themes in the admin page. Only fields listed here change; everything else stays.
export const PRESETS = [
  { id: 'aurora', name: 'Aurora', wallpaper: 'aurora', accent: '#0a84ff', themeMode: 'auto' },
  { id: 'ocean', name: 'Ocean', wallpaper: 'ocean', accent: '#00b4d8', themeMode: 'auto' },
  { id: 'sunset', name: 'Sunset', wallpaper: 'sunset', accent: '#ff7a45', themeMode: 'auto' },
  { id: 'forest', name: 'Forest', wallpaper: 'forest', accent: '#30d158', themeMode: 'auto' },
  { id: 'rose', name: 'Rose', wallpaper: 'rose', accent: '#ff4f8b', themeMode: 'auto' },
  { id: 'midnight', name: 'Midnight', wallpaper: 'midnight', accent: '#7d7aff', themeMode: 'dark' },
  { id: 'dawn', name: 'Dawn', wallpaper: 'dawn', accent: '#ff9f6b', themeMode: 'light' },
  { id: 'graphite', name: 'Graphite', wallpaper: 'graphite', accent: '#8e8e93', themeMode: 'auto', glassOpacity: 80 },
  { id: 'frost', name: 'Frost', wallpaper: 'colors', wallColors: ['#0e1a2b', '#5ac8fa', '#a0e7ff', '#ffffff', '#3a6df0'], accent: '#5ac8fa', themeMode: 'auto', glassOpacity: 140 },
  { id: 'neon', name: 'Neon', wallpaper: 'colors', wallColors: ['#08020f', '#ff00c8', '#00f0ff', '#7b2bff', '#00ff95'], accent: '#ff00c8', themeMode: 'dark', glassOpacity: 70 },
  { id: 'paper', name: 'Paper', wallpaper: 'colors', wallColors: ['#efe7dc', '#e8c9a0', '#cfe0d4', '#f3d3c8', '#d7d0ea'], accent: '#c2703d', themeMode: 'light', glassOpacity: 120, wallMotion: false },
  { id: 'mono', name: 'Mono', wallpaper: 'graphite', accent: '#ffffff', themeMode: 'dark', glassOpacity: 60, cornerRadius: 60 },
];

const HEX = /^#[0-9a-f]{6}$/i;
const clamp = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, Math.round(n))) : d; };

/** Settings with every theme field present and in range. */
export function themeOf(s = {}) {
  const d = THEME_DEFAULTS;
  const colors = Array.isArray(s.wallColors) && s.wallColors.length === 5 && s.wallColors.every((c) => HEX.test(c)) ? s.wallColors.map((c) => c.toLowerCase()) : d.wallColors;
  return {
    themeMode: ['auto', 'light', 'dark'].includes(s.themeMode) ? s.themeMode : d.themeMode,
    wallpaper: WALLPAPERS.includes(s.wallpaper) ? s.wallpaper : d.wallpaper,
    wallpaperUrl: typeof s.wallpaperUrl === 'string' ? s.wallpaperUrl : '',
    wallImage: typeof s.wallImage === 'string' && /^[a-f0-9]{16,64}\.(jpg|png|webp|gif|avif)$/.test(s.wallImage) ? s.wallImage : '',
    wallColors: colors,
    wallBlur: clamp(s.wallBlur, 0, 30, d.wallBlur),
    wallBrightness: clamp(s.wallBrightness, 40, 130, d.wallBrightness),
    wallMotion: s.wallMotion !== false,
    glassOpacity: clamp(s.glassOpacity, 30, 200, d.glassOpacity),
    glassBlur: clamp(s.glassBlur, 0, 60, d.glassBlur),
    cornerRadius: clamp(s.cornerRadius, 25, 150, d.cornerRadius),
    accent: typeof s.accent === 'string' && HEX.test(s.accent) ? s.accent.toLowerCase() : '',
  };
}

/** The wallpaper image address, or '' for the built-in gradients. */
export function wallpaperImage(t) {
  if (t.wallpaper !== 'custom') return '';
  return t.wallImage ? `/wallpaper/${t.wallImage}` : t.wallpaperUrl;
}

/** { attrs, vars } for <html>: attributes (data-theme, data-wall, data-motion) and CSS variables. */
export function themeParts(settings) {
  const t = themeOf(settings);
  const attrs = { 'data-wall': t.wallpaper, 'data-motion': t.wallMotion ? 'on' : 'off' };
  if (t.themeMode !== 'auto') attrs['data-theme'] = t.themeMode;
  const vars = {
    '--glass-k': String(t.glassOpacity / 100),
    '--blur': `${t.glassBlur}px`,
    '--radius-k': String(t.cornerRadius / 100),
    '--wall-blur': `${t.wallBlur}px`,
    '--wall-bright': String(t.wallBrightness / 100),
  };
  if (t.accent) vars['--accent'] = t.accent;
  if (t.wallpaper === 'colors') t.wallColors.forEach((c, i) => { vars[`--c${i}`] = c; });
  return { attrs, vars, image: wallpaperImage(t) };
}

/** CSS for /custom.css (before the user's own custom CSS). */
export function themeCss(settings) {
  const { vars, image } = themeParts(settings);
  let css = `:root {\n${Object.entries(vars).map(([k, v]) => `  ${k}: ${v};`).join('\n')}\n}\n`;
  if (image && /^(\/wallpaper\/|https?:\/\/)[^\s"'()\\<>]+$/.test(image)) css += `.wall { background-image: url("${image}"); }\n`;
  return css;
}

/** Browser only: apply a theme to the page right now (live preview, and after settings load). */
export function applyTheme(settings, root = document.documentElement) {
  const { attrs, vars, image } = themeParts(settings);
  root.removeAttribute('data-theme');
  for (const [k, v] of Object.entries(attrs)) root.setAttribute(k, v);
  for (const k of ['--accent', '--c0', '--c1', '--c2', '--c3', '--c4']) root.style.removeProperty(k);
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
  const wall = document.querySelector('.wall');
  if (wall) wall.style.backgroundImage = image ? `url(${JSON.stringify(image)})` : '';
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = attrs['data-theme'] === 'light' ? '#eef0ff' : '#0b0d1a';
}
