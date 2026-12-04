// The look of Butler from its settings: CSS variables and <html> attributes.
// Shared by the server (it writes /custom.css and pre-renders the attributes, so pages never flash
// the default theme) and the browser (live preview while you change Appearance settings).
// No DOM access at the top level: server.js imports this file.

export const THEME_DEFAULTS = {
  themeMode: 'auto',          // auto | light | dark
  wallpaper: 'aurora',
  wallColors: ['#1a1446', '#6a3cff', '#00c2ff', '#ff4fa0', '#19e6b0'], // background + four glows, for "colors"
  wallBlur: 0,                // px, 0-30, for image wallpapers mostly
  wallBrightness: 100,        // %, 40-130
  wallMotion: true,           // the glows drift slowly (older setting: wallEffect 'glow' or 'none')
  wallEffect: '',             // animation over the wallpaper, see WALL_EFFECTS; '' = from wallMotion
  glassTone: 'frosted',       // frosted (light tint) | smoked (dark tint, used while the page is dark)
  glassOpacity: 100,          // %, 30-200 of the default glass tint
  glassBlur: 28,              // px, 0-60
  cornerRadius: 100,          // %, 25-150 of the default roundness
  accent: '',
  textFont: 'system',         // font for everything
  clockFont: 'system',        // font for the big clock
  clockWeight: 200,           // 100-900
  clockFormat: 'auto',        // auto (your language's habit) | 12h (AM/PM) | 24h
  clockSeconds: false,
};

const SYSTEM = '-apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", "Segoe UI Variable", "Segoe UI", system-ui, sans-serif';
// Fonts you can pick, like the clock styles on a phone's lock screen. All but "system" are bundled with
// Butler (public/fonts, SIL Open Font License), so they look the same on every device.
export const FONTS = {
  system: { name: 'System', stack: SYSTEM },
  rounded: { name: 'Rounded', stack: `"HF Nunito", ui-rounded, "SF Pro Rounded", ${SYSTEM}` },
  inter: { name: 'Neutral', stack: `"HF Inter", ${SYSTEM}` },
  geometric: { name: 'Geometric', stack: `"HF Outfit", ${SYSTEM}` },
  grotesk: { name: 'Grotesk', stack: `"HF Space Grotesk", ${SYSTEM}` },
  condensed: { name: 'Condensed', stack: `"HF Oswald", "Arial Narrow", ${SYSTEM}` },
  serif: { name: 'Serif', stack: '"HF Fraunces", ui-serif, "New York", Georgia, serif' },
  elegant: { name: 'Elegant', stack: '"HF Playfair Display", ui-serif, Georgia, serif' },
  mono: { name: 'Mono', stack: '"HF JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace' },
};

// Animations over the wallpaper. 'glow' is CSS (the glows drift); the others are drawn by public/js/wall-effects.js.
export const WALL_EFFECTS = {
  none: 'Still',
  glow: 'Drifting glow',
  aurora: 'Aurora',
  stars: 'Starfield',
  waves: 'Waves',
  bokeh: 'Floating lights',
};

export const WALLPAPERS = ['aurora', 'ocean', 'sunset', 'graphite', 'forest', 'rose', 'midnight', 'dawn', 'colors', 'custom'];

// One-click themes in the admin page. Only fields listed here change; everything else stays.
export const PRESETS = [
  { id: 'aurora', name: 'Aurora', wallpaper: 'aurora', accent: '#0a84ff', themeMode: 'auto' },
  { id: 'ocean', name: 'Ocean', wallpaper: 'ocean', accent: '#00b4d8', themeMode: 'auto' },
  { id: 'sunset', name: 'Sunset', wallpaper: 'sunset', accent: '#ff7a45', themeMode: 'auto' },
  { id: 'forest', name: 'Forest', wallpaper: 'forest', accent: '#30d158', themeMode: 'auto' },
  { id: 'rose', name: 'Rose', wallpaper: 'rose', accent: '#ff4f8b', themeMode: 'auto' },
  { id: 'midnight', name: 'Midnight', wallpaper: 'midnight', accent: '#7d7aff', themeMode: 'dark', glassTone: 'smoked' },
  { id: 'dawn', name: 'Dawn', wallpaper: 'dawn', accent: '#ff9f6b', themeMode: 'light' },
  { id: 'graphite', name: 'Graphite', wallpaper: 'graphite', accent: '#8e8e93', themeMode: 'auto', glassOpacity: 80 },
  { id: 'frost', name: 'Frost', wallpaper: 'colors', wallColors: ['#0e1a2b', '#5ac8fa', '#a0e7ff', '#ffffff', '#3a6df0'], accent: '#5ac8fa', themeMode: 'auto', glassOpacity: 140 },
  { id: 'neon', name: 'Neon', wallpaper: 'colors', wallColors: ['#08020f', '#ff00c8', '#00f0ff', '#7b2bff', '#00ff95'], accent: '#ff00c8', themeMode: 'dark', glassOpacity: 70, glassTone: 'smoked' },
  { id: 'paper', name: 'Paper', wallpaper: 'colors', wallColors: ['#efe7dc', '#e8c9a0', '#cfe0d4', '#f3d3c8', '#d7d0ea'], accent: '#c2703d', themeMode: 'light', glassOpacity: 120, wallMotion: false },
  { id: 'night', name: 'Night sky', wallpaper: 'midnight', wallEffect: 'stars', accent: '#7d7aff', themeMode: 'dark', glassTone: 'smoked' },
  { id: 'northern', name: 'Northern lights', wallpaper: 'forest', wallEffect: 'aurora', accent: '#30d158', themeMode: 'dark', glassTone: 'smoked' },
  { id: 'lagoon', name: 'Lagoon', wallpaper: 'ocean', wallEffect: 'waves', accent: '#00b4d8', themeMode: 'auto' },
  { id: 'lanterns', name: 'Lanterns', wallpaper: 'sunset', wallEffect: 'bokeh', accent: '#ff9f0a', themeMode: 'dark' },
  { id: 'mono', name: 'Mono', wallpaper: 'graphite', accent: '#ffffff', themeMode: 'dark', glassOpacity: 60, cornerRadius: 60, glassTone: 'smoked' },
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
    wallImage: typeof s.wallImage === 'string' && /^[a-f0-9]{16,64}\.(jpg|png|webp|gif|avif|mp4|webm)$/.test(s.wallImage) ? s.wallImage : '',
    wallColors: colors,
    wallBlur: clamp(s.wallBlur, 0, 30, d.wallBlur),
    wallBrightness: clamp(s.wallBrightness, 40, 130, d.wallBrightness),
    wallMotion: s.wallMotion !== false,
    wallEffect: Object.hasOwn(WALL_EFFECTS, s.wallEffect) ? s.wallEffect : s.wallMotion !== false ? 'glow' : 'none',
    glassTone: s.glassTone === 'smoked' ? 'smoked' : 'frosted',
    glassOpacity: clamp(s.glassOpacity, 30, 200, d.glassOpacity),
    glassBlur: clamp(s.glassBlur, 0, 60, d.glassBlur),
    cornerRadius: clamp(s.cornerRadius, 25, 150, d.cornerRadius),
    accent: typeof s.accent === 'string' && HEX.test(s.accent) ? s.accent.toLowerCase() : '',
    textFont: Object.hasOwn(FONTS, s.textFont) ? s.textFont : d.textFont,
    clockFont: Object.hasOwn(FONTS, s.clockFont) ? s.clockFont : d.clockFont,
    clockWeight: Math.round(clamp(s.clockWeight, 100, 900, d.clockWeight) / 100) * 100,
    clockFormat: ['auto', '12h', '24h'].includes(s.clockFormat) ? s.clockFormat : d.clockFormat,
    clockSeconds: s.clockSeconds === true,
  };
}

/** The wallpaper image address, or '' for the built-in gradients (and for a video, see wallpaperVideo). */
export function wallpaperImage(t) {
  if (t.wallpaper !== 'custom' || isVideoFile(t.wallImage)) return '';
  return t.wallImage ? `/wallpaper/${t.wallImage}` : t.wallpaperUrl;
}
export const isVideoFile = (name) => /\.(mp4|webm)$/.test(name || '');
/** The address of an uploaded video wallpaper, or ''. */
export function wallpaperVideo(t) {
  return t.wallpaper === 'custom' && isVideoFile(t.wallImage) ? `/wallpaper/${t.wallImage}` : '';
}

/** { attrs, vars } for <html>: attributes (data-theme, data-wall, data-motion) and CSS variables. */
export function themeParts(settings) {
  const t = themeOf(settings);
  // The glows drift only with the 'glow' animation; the drawn ones bring their own movement over still glows.
  const attrs = { 'data-wall': t.wallpaper, 'data-motion': t.wallEffect === 'glow' ? 'on' : 'off', 'data-effect': t.wallEffect, 'data-glass': t.glassTone };
  if (t.themeMode !== 'auto') attrs['data-theme'] = t.themeMode;
  const vars = {
    '--glass-k': String(t.glassOpacity / 100),
    '--blur': `${t.glassBlur}px`,
    '--radius-k': String(t.cornerRadius / 100),
    '--wall-blur': `${t.wallBlur}px`,
    '--wall-bright': String(t.wallBrightness / 100),
  };
  if (t.accent) vars['--accent'] = t.accent;
  if (t.textFont !== 'system') vars['--font'] = FONTS[t.textFont].stack;
  vars['--clock-font'] = FONTS[t.clockFont].stack;
  vars['--clock-weight'] = String(t.clockWeight);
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

/** Intl options for times of day: hour12 true/false, or undefined to follow the language. */
export function hourOptions(settings) {
  const f = themeOf(settings).clockFormat;
  return f === '12h' ? { hour12: true } : f === '24h' ? { hourCycle: 'h23' } : {};
}

/** Browser only: apply a theme to the page right now (live preview, and after settings load). */
export function applyTheme(settings, root = document.documentElement) {
  const { attrs, vars, image } = themeParts(settings);
  root.removeAttribute('data-theme');
  for (const [k, v] of Object.entries(attrs)) root.setAttribute(k, v);
  for (const k of ['--accent', '--font', '--c0', '--c1', '--c2', '--c3', '--c4']) root.style.removeProperty(k);
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
  const wall = document.querySelector('.wall');
  // var(--w-base) rather than '': a /custom.css loaded earlier can still name the old picture
  if (wall) wall.style.backgroundImage = image ? `url(${JSON.stringify(image)})` : 'var(--w-base)';
  if (wall) setWallVideo(wall, wallpaperVideo(themeOf(settings)));
  // Imported only when a page applies a theme: the server imports this file too.
  import('./wall-effects.js').then((m) => m.setEffect(themeOf(settings).wallEffect)).catch(() => {});
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = attrs['data-theme'] === 'light' ? '#eef0ff' : '#0b0d1a';
}

/**
 * Browser only: a video wallpaper plays muted and looping behind everything. It pauses while the page is hidden,
 * and shows its first frame without playing when the device asks for reduced motion.
 */
let videoCleanup = null;
function setWallVideo(wall, src) {
  const old = wall.querySelector('video.wall-video');
  if (old && old.getAttribute('src') === src) return;
  videoCleanup?.();
  videoCleanup = null;
  old?.remove();
  if (!src) return;
  const v = document.createElement('video');
  v.className = 'wall-video';
  v.muted = true; v.loop = true; v.playsInline = true; v.preload = 'auto';
  v.setAttribute('muted', ''); v.setAttribute('playsinline', ''); v.setAttribute('aria-hidden', 'true');
  v.disablePictureInPicture = true;
  v.src = src;
  wall.prepend(v);
  const still = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const sync = () => { if (document.hidden || still()) v.pause(); else v.play().catch(() => {}); };
  document.addEventListener('visibilitychange', sync);
  sync();
  videoCleanup = () => document.removeEventListener('visibilitychange', sync);
}
