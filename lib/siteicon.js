// Icons taken from an app's own website, for links the icon library doesn't know (e.g. https://www.miruro.to/).
// The server reads the page's <link rel="icon">/<link rel="apple-touch-icon"> tags, falls back to /favicon.ico,
// checks that what it got really is an image, and keeps it in DATA_DIR/icons/site.
// Only addresses of apps on the dashboard are ever fetched (see server.js), never one a visitor picks.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { DATA_DIR } from './store.js';
import { createHttp } from './widgets/http.js';

let DIR = path.join(DATA_DIR, 'icons', 'site');
const MAX_AGE = 7 * 24 * 3600 * 1000;
const RETRY_AFTER_FAIL = 60 * 60 * 1000;
const MAX_PAGE = 512 * 1024;
const MAX_ICON = 1024 * 1024;

/** The image type of `buf` from its first bytes, or null. */
export function sniffImage(buf) {
  if (!buf || buf.length < 4) return null;
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.subarray(0, 4).toString('latin1') === 'GIF8') return 'image/gif';
  if (buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  if (buf[0] === 0 && buf[1] === 0 && buf[2] === 1 && buf[3] === 0) return 'image/x-icon';
  if (/^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE svg[^>]*>\s*)?<svg[\s>]/i.test(buf.subarray(0, 4096).toString('utf8'))) return 'image/svg+xml';
  return null;
}

const attr = (tag, name) => {
  const m = tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i'));
  return m ? (m[1] ?? m[2] ?? m[3]).trim() : '';
};

/** Icon addresses a page declares, best first (largest, then SVG), plus /favicon.ico. */
export function iconLinks(html, pageUrl) {
  const head = String(html).slice(0, MAX_PAGE);
  let base = pageUrl;
  const b = head.match(/<base\s[^>]*>/i);
  if (b) { try { base = new URL(attr(b[0], 'href'), pageUrl).href; } catch { /* keep the page URL */ } }
  const found = [];
  for (const tag of head.match(/<link\s[^>]*>/gi) || []) {
    const rel = attr(tag, 'rel').toLowerCase().split(/\s+/);
    if (!rel.includes('icon') && !rel.includes('apple-touch-icon') && !rel.includes('apple-touch-icon-precomposed')) continue;
    const href = attr(tag, 'href');
    if (!href || href.startsWith('data:')) continue;
    let url;
    try { url = new URL(href, base); } catch { continue; }
    if (!/^https?:$/.test(url.protocol)) continue;
    const sizes = attr(tag, 'sizes').toLowerCase();
    const svg = /\.svg(\?|$)/i.test(url.pathname) || attr(tag, 'type').toLowerCase() === 'image/svg+xml' || sizes === 'any';
    const px = Math.max(0, ...[...sizes.matchAll(/(\d+)x\d+/g)].map((m) => Number(m[1])));
    const score = svg ? 400 : px || (rel.includes('icon') ? 32 : 180);
    found.push({ url: url.href, score });
  }
  found.sort((a, b2) => b2.score - a.score);
  let ico;
  try { ico = new URL('/favicon.ico', pageUrl).href; } catch { ico = null; }
  return [...new Set([...found.map((f) => f.url), ico].filter(Boolean))].slice(0, 6);
}

const keyOf = (pageUrl) => createHash('sha256').update(new URL(pageUrl).origin + new URL(pageUrl).pathname).digest('hex').slice(0, 32);
const missing = new Map(); // key -> time of the last failed attempt
const inflight = new Map();

/** { body, type } for the site icon of `pageUrl`, from the cache or the site. Null when there is none. */
export async function siteIcon(pageUrl, { http = createHttp({ verifyTls: false, timeout: 6000 }), now = Date.now } = {}) {
  let key;
  try { if (!/^https?:$/.test(new URL(pageUrl).protocol)) return null; key = keyOf(pageUrl); } catch { return null; }
  const file = path.join(DIR, key);
  try {
    const st = await fs.promises.stat(file);
    if (now() - st.mtimeMs < MAX_AGE) {
      const body = await fs.promises.readFile(file);
      const type = sniffImage(body);
      if (type) return { body, type };
    }
  } catch { /* not cached */ }
  if (now() - (missing.get(key) || 0) < RETRY_AFTER_FAIL) return null;
  if (!inflight.has(key)) {
    inflight.set(key, (async () => {
      try {
        let links;
        try {
          const page = await http.get(pageUrl, { as: 'text', maxBytes: MAX_PAGE, headers: { accept: 'text/html,*/*' } });
          links = iconLinks(page.data, pageUrl);
        } catch { links = iconLinks('', pageUrl); } // the page failed, /favicon.ico may still work
        for (const link of links) {
          try {
            const r = await http.get(link, { as: 'buffer', maxBytes: MAX_ICON, headers: { accept: 'image/*' } });
            const type = sniffImage(r.data);
            if (!type) continue;
            await fs.promises.mkdir(DIR, { recursive: true, mode: 0o700 });
            await fs.promises.writeFile(file, r.data);
            missing.delete(key);
            return { body: r.data, type };
          } catch { /* next candidate */ }
        }
        missing.set(key, now());
        if (missing.size > 2000) missing.clear();
        return null;
      } finally { inflight.delete(key); }
    })());
  }
  return inflight.get(key);
}

export function _resetSiteIcons(dir) { missing.clear(); inflight.clear(); if (dir) DIR = dir; }
