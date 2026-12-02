// Uploaded wallpapers, kept in DATA_DIR/wallpapers and served by HomeFrost at /wallpaper/<file>.
// Photos, animated GIF/WebP and short MP4/WebM video loops. What a file is gets decided by its first bytes,
// never by its name or the type the browser claims. Uploads are streamed to disk (videos can be large) and
// served with range requests, which browsers use to play video.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';
import { DATA_DIR } from './store.js';

export const MAX_IMAGE = 25 * 1024 * 1024;
export const MAX_VIDEO = 100 * 1024 * 1024;
export const VIDEO_EXTS = ['mp4', 'webm'];
// The folder can be overridden for tests.
let dirOverride = '';
export function _setWallpaperDir(d) { dirOverride = d; }
const DIR = () => dirOverride || path.join(DATA_DIR, 'wallpapers');
const NAME = /^[a-f0-9]{32}\.(jpg|png|webp|gif|avif|mp4|webm)$/;
const MIME = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif', mp4: 'video/mp4', webm: 'video/webm' };
const KINDS = 'a JPEG, PNG, WebP, GIF or AVIF image, or an MP4 or WebM video';
const mb = (n) => `${Math.round(n / 1024 / 1024)} MB`;
const userError = (message, status = 400) => Object.assign(new Error(message), { status });

export function sniff(buf) {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return 'webp';
  if (/^GIF8[79]a/.test(buf.subarray(0, 6).toString('latin1'))) return 'gif';
  if (buf.subarray(4, 8).toString('latin1') === 'ftyp') {
    const brand = buf.subarray(8, 12).toString('latin1');
    if (/^avi[fs]/.test(brand)) return 'avif';
    // MP4 family that browsers play; QuickTime (.mov, "qt  ") and HEIF stills are left out
    if (/^(isom|iso[2-9]|mp4[12v]|avc1|M4V |M4VH|M4VP|dash|mmp4|MSNV|NDAS|f4v )$/.test(brand)) return 'mp4';
    return null;
  }
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) return 'webm';
  return null;
}

export const isVideo = (name) => VIDEO_EXTS.includes(String(name).split('.').pop());

/**
 * Streams an upload (the raw file as the request body) into the wallpaper folder. Checks the first bytes,
 * caps the size (25 MB for images, 100 MB for video) while it arrives, and stores it under its hash.
 * Returns the file name, or throws with a message for the person uploading.
 */
export async function saveWallpaperStream(req) {
  const declared = Number(req.headers['content-length']);
  if (Number.isFinite(declared) && declared > MAX_VIDEO) throw userError(`That file is too large (${mb(MAX_VIDEO)} at most)`, 413);
  fs.mkdirSync(DIR(), { recursive: true, mode: 0o700 });
  const tmp = path.join(DIR(), `upload-${process.pid}-${crypto.randomUUID()}.tmp`);
  const hash = crypto.createHash('sha256');
  let size = 0;
  let head = Buffer.alloc(0);
  let ext = null;
  const check = new Transform({
    transform(chunk, _enc, done) {
      size += chunk.length;
      if (!ext) {
        head = Buffer.concat([head, chunk]).subarray(0, 64);
        if (head.length >= 12) {
          ext = sniff(head);
          if (!ext) return done(userError(`That file is not ${KINDS}`));
        }
      }
      const max = ext && !VIDEO_EXTS.includes(ext) ? MAX_IMAGE : MAX_VIDEO;
      if (size > max) return done(userError(`That ${VIDEO_EXTS.includes(ext) ? 'video' : 'image'} is too large (${mb(max)} at most)`, 413));
      hash.update(chunk);
      done(null, chunk);
    },
  });
  try {
    await pipeline(req, check, fs.createWriteStream(tmp, { mode: 0o600 }));
    if (!ext) throw userError(`That file is not ${KINDS}`);
    const name = `${hash.digest('hex').slice(0, 32)}.${ext}`;
    fs.renameSync(tmp, path.join(DIR(), name));
    return name;
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    if (e.status) throw e;
    throw userError('The upload was interrupted. Try again.', 400);
  }
}

/** Deletes every stored wallpaper except `keep`, and any upload left half-way. */
export function pruneWallpapers(keep = '') {
  let files = [];
  try { files = fs.readdirSync(DIR()); } catch { return; }
  for (const f of files) if (f !== keep && (NAME.test(f) || f.endsWith('.tmp'))) fs.rmSync(path.join(DIR(), f), { force: true });
}

/**
 * Serves a stored wallpaper. Answers range requests (206) so videos can play and seek; `headers` are added
 * to every answer. Returns false when there is no such file.
 */
export function serveWallpaper(req, res, name, headers = {}) {
  if (!NAME.test(name)) return false;
  const file = path.join(DIR(), name);
  let stat;
  try { stat = fs.statSync(file); } catch { return false; }
  const base = { ...headers, 'Content-Type': MIME[name.split('.').pop()], 'Accept-Ranges': 'bytes' };
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (range && (range[1] || range[2])) {
    let start = range[1] ? Number(range[1]) : stat.size - Number(range[2]);
    let end = range[1] && range[2] ? Number(range[2]) : stat.size - 1;
    start = Math.max(0, start);
    end = Math.min(end, stat.size - 1);
    if (start > end || start >= stat.size) {
      res.writeHead(416, { ...base, 'Content-Range': `bytes */${stat.size}` });
      res.end();
      return true;
    }
    res.writeHead(206, { ...base, 'Content-Range': `bytes ${start}-${end}/${stat.size}`, 'Content-Length': end - start + 1 });
    if (req.method === 'HEAD') { res.end(); return true; }
    fs.createReadStream(file, { start, end }).pipe(res);
    return true;
  }
  res.writeHead(200, { ...base, 'Content-Length': stat.size });
  if (req.method === 'HEAD') { res.end(); return true; }
  fs.createReadStream(file).pipe(res);
  return true;
}
