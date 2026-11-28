// Uploaded wallpaper images, kept in DATA_DIR/wallpapers and served by HomeFrost at /wallpaper/<file>.
// Only real JPEG, PNG, WebP, GIF or AVIF files are accepted (checked by their first bytes, not their name).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA_DIR } from './store.js';

export const MAX_WALLPAPER = 10 * 1024 * 1024;
// The folder can be overridden for tests.
let dirOverride = '';
export function _setWallpaperDir(d) { dirOverride = d; }
const DIR = () => dirOverride || path.join(DATA_DIR, 'wallpapers');
const NAME = /^[a-f0-9]{32}\.(jpg|png|webp|gif|avif)$/;
const MIME = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif' };

export function sniff(buf) {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return 'webp';
  if (/^GIF8[79]a/.test(buf.subarray(0, 6).toString('latin1'))) return 'gif';
  if (buf.subarray(4, 8).toString('latin1') === 'ftyp' && /^avi[fs]/.test(buf.subarray(8, 12).toString('latin1'))) return 'avif';
  return null;
}

/** Saves a `data:image/...;base64,...` upload. Returns the file name, or throws with a user-facing message. */
export function saveWallpaper(dataUrl) {
  const m = /^data:image\/[a-z0-9.+-]+;base64,([A-Za-z0-9+/=\s]+)$/.exec(String(dataUrl || ''));
  if (!m) throw Object.assign(new Error('Choose a JPEG, PNG, WebP, GIF or AVIF image'), { status: 400 });
  const buf = Buffer.from(m[1], 'base64');
  if (buf.length > MAX_WALLPAPER) throw Object.assign(new Error('The image is too large (10 MB at most)'), { status: 413 });
  const ext = sniff(buf);
  if (!ext) throw Object.assign(new Error('That file is not a JPEG, PNG, WebP, GIF or AVIF image'), { status: 400 });
  const name = `${crypto.createHash('sha256').update(buf).digest('hex').slice(0, 32)}.${ext}`;
  fs.mkdirSync(DIR(), { recursive: true, mode: 0o700 });
  const file = path.join(DIR(), name);
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, buf, { mode: 0o600 });
  fs.renameSync(tmp, file);
  return name;
}

/** Deletes every stored wallpaper except `keep`. */
export function pruneWallpapers(keep = '') {
  let files = [];
  try { files = fs.readdirSync(DIR()); } catch { return; }
  for (const f of files) if (f !== keep && (NAME.test(f) || f.endsWith('.tmp'))) fs.rmSync(path.join(DIR(), f), { force: true });
}

/** { type, body } for a stored wallpaper, or null. */
export function readWallpaper(name) {
  if (!NAME.test(name)) return null;
  try { return { type: MIME[name.split('.').pop()], body: fs.readFileSync(path.join(DIR(), name)) }; } catch { return null; }
}
