import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { themeOf, themeCss, themeParts, PRESETS, WALLPAPERS } from '../../public/js/theme.js';
import { applySettings } from '../../lib/settings.js';
import { defaults } from '../../lib/store.js';

test('themeOf: defaults, clamping, and junk rejected', () => {
  const t = themeOf({ wallBlur: 99, wallBrightness: 5, glassOpacity: '150', cornerRadius: 'x', themeMode: 'sepia', wallpaper: 'nope', wallColors: ['#000000'], accent: 'red' });
  assert.deepEqual([t.wallBlur, t.wallBrightness, t.glassOpacity, t.cornerRadius, t.themeMode, t.wallpaper, t.accent], [30, 40, 150, 100, 'auto', 'aurora', '']);
  assert.equal(t.wallColors.length, 5);
  assert.equal(themeOf({ wallImage: '../../etc/passwd' }).wallImage, '');
});

test('themeParts and themeCss: attributes, variables, wallpaper image', () => {
  const p = themeParts({ themeMode: 'light', wallpaper: 'colors', wallColors: ['#111111', '#222222', '#333333', '#444444', '#555555'], wallMotion: false, accent: '#FF00AA', glassOpacity: 150 });
  assert.deepEqual(p.attrs, { 'data-wall': 'colors', 'data-motion': 'off', 'data-effect': 'none', 'data-glass': 'frosted', 'data-theme': 'light' });
  assert.equal(p.vars['--c4'], '#555555');
  assert.equal(p.vars['--accent'], '#ff00aa');
  assert.equal(p.vars['--glass-k'], '1.5');
  const css = themeCss({ wallpaper: 'custom', wallImage: '0123456789abcdef0123456789abcdef.png' });
  assert.match(css, /\.wall \{ background-image: url\("\/wallpaper\/0123456789abcdef0123456789abcdef\.png"\); \}/);
  // an address that could break out of the CSS string is never written
  assert.doesNotMatch(themeCss({ wallpaper: 'custom', wallpaperUrl: 'https://x.test/a");}body{x:url("' }), /background-image/);
  assert.equal(themeParts({ wallpaper: 'aurora', wallImage: '0123456789abcdef0123456789abcdef.png' }).image, '');
});

test('presets only use known wallpapers and valid colours', () => {
  for (const p of PRESETS) {
    assert.ok(WALLPAPERS.includes(p.wallpaper), p.id);
    const t = themeOf({ ...p });
    assert.equal(t.accent, p.accent, p.id);
    if (p.wallColors) assert.deepEqual(t.wallColors, p.wallColors, p.id);
  }
});

test('settings: theme fields validated and clamped', () => {
  const { settings, errors } = applySettings(defaults().settings, { themeMode: 'dark', wallBlur: 12, glassOpacity: 999, wallMotion: false, wallpaper: 'forest', wallColors: ['#000000', '#111111', '#222222', '#333333', '#444444'] });
  assert.deepEqual(errors, []);
  assert.deepEqual([settings.themeMode, settings.wallBlur, settings.glassOpacity, settings.wallMotion, settings.wallpaper], ['dark', 12, 200, false, 'forest']);
  assert.match(applySettings(defaults().settings, { wallColors: ['red'] }).errors[0], /five colours/);
  assert.equal(applySettings(defaults().settings, { themeMode: 'neon' }).settings.themeMode, 'auto');
});

test('wallpaper uploads: images and videos by their first bytes, size caps, stored by hash, old ones pruned', async () => {
  const { Readable } = await import('node:stream');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-wall-'));
  const { saveWallpaperStream, serveWallpaper, pruneWallpapers, sniff, isVideo, MAX_IMAGE, _setWallpaperDir } = await import('../../lib/wallpaper.js');
  _setWallpaperDir(dir);
  const body = (buf, headers = {}) => Object.assign(Readable.from([buf]), { headers });
  const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4d40000000049454e44ae426082', 'hex');
  const mp4 = Buffer.concat([Buffer.from('00000018ftypisom', 'latin1').subarray(0, 4), Buffer.from('ftypisom'), Buffer.alloc(64)]);
  const webm = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(64)]);
  const mov = Buffer.concat([Buffer.alloc(4), Buffer.from('ftypqt  '), Buffer.alloc(64)]);
  const gif = Buffer.concat([Buffer.from('GIF89a'), Buffer.alloc(64)]);
  assert.deepEqual([sniff(png), sniff(mp4), sniff(webm), sniff(gif), sniff(mov)], ['png', 'mp4', 'webm', 'gif', null]);
  assert.ok(isVideo('abc.mp4') && !isVideo('abc.gif'));

  const name = await saveWallpaperStream(body(png));
  assert.match(name, /^[a-f0-9]{32}\.png$/);
  assert.match(await saveWallpaperStream(body(webm)), /\.webm$/);
  await assert.rejects(saveWallpaperStream(body(Buffer.from('<svg onload=alert(1)></svg>'))), /not a JPEG/);
  await assert.rejects(saveWallpaperStream(body(mov)), /not a JPEG/);
  // an image over 25 MB is refused while it streams; a declared size over 100 MB before reading anything
  const bigImage = Readable.from((function* () { yield gif; for (let i = 0; i < 27; i++) yield Buffer.alloc(1024 * 1024); })());
  await assert.rejects(saveWallpaperStream(Object.assign(bigImage, { headers: {} })), (e) => e.status === 413 && /image is too large \(25 MB/.test(e.message));
  await assert.rejects(saveWallpaperStream(body(png, { 'content-length': String(200 * 1024 * 1024) })), (e) => e.status === 413);
  assert.ok(MAX_IMAGE === 25 * 1024 * 1024);
  // nothing half-written stays behind
  assert.deepEqual(fs.readdirSync(dir).filter((f) => f.endsWith('.tmp')), []);

  // serving: whole file, or the range a video player asks for
  const { Writable } = await import('node:stream');
  const serve = (n, headers = {}) => new Promise((resolve) => {
    const out = { status: 0, headers: {}, body: [] };
    const w = new Writable({ write(c, _e, cb) { out.body.push(c); cb(); }, final(cb) { resolve({ ...out, body: Buffer.concat(out.body) }); cb(); } });
    w.writeHead = (status, h) => { out.status = status; out.headers = h; };
    const ok = serveWallpaper({ headers, method: 'GET' }, w, n, { 'X-Test': '1' });
    if (!ok) resolve(null);
    else if (out.status === 416) resolve({ ...out, body: Buffer.alloc(0) });
  });
  const whole = await serve(name);
  assert.equal(whole.status, 200);
  assert.equal(whole.headers['Content-Type'], 'image/png');
  assert.equal(whole.headers['Accept-Ranges'], 'bytes');
  assert.equal(whole.headers['X-Test'], '1');
  assert.ok(whole.body.equals(png));
  const part = await serve(name, { range: 'bytes=0-7' });
  assert.equal(part.status, 206);
  assert.equal(part.headers['Content-Range'], `bytes 0-7/${png.length}`);
  assert.ok(part.body.equals(png.subarray(0, 8)));
  const tail = await serve(name, { range: 'bytes=-4' });
  assert.ok(tail.body.equals(png.subarray(-4)));
  assert.equal((await serve(name, { range: `bytes=${png.length + 5}-` })).status, 416);
  assert.equal(await serve('../homefrost.json'), null);

  pruneWallpapers('');
  assert.equal(await serve(name), null);
  _setWallpaperDir('');
});

test('fonts and clock: choices validated, variables written, time format options', async () => {
  const { FONTS, hourOptions } = await import('../../public/js/theme.js');
  const t = themeOf({ textFont: 'rounded', clockFont: 'nope', clockWeight: 351, clockFormat: '13h', clockSeconds: 'yes' });
  assert.deepEqual([t.textFont, t.clockFont, t.clockWeight, t.clockFormat, t.clockSeconds], ['rounded', 'system', 400, 'auto', false]);
  const p = themeParts({ textFont: 'mono', clockFont: 'condensed', clockWeight: 700 });
  assert.equal(p.vars['--font'], FONTS.mono.stack);
  assert.equal(p.vars['--clock-font'], FONTS.condensed.stack);
  assert.equal(p.vars['--clock-weight'], '700');
  assert.equal(themeParts({}).vars['--font'], undefined); // system: keep the stylesheet's default
  assert.deepEqual(hourOptions({ clockFormat: '12h' }), { hour12: true });
  assert.deepEqual(hourOptions({ clockFormat: '24h' }), { hourCycle: 'h23' });
  assert.deepEqual(hourOptions({}), {});
  // every bundled font is declared in fonts.css and its files exist
  const css = fs.readFileSync(new URL('../../public/css/fonts.css', import.meta.url), 'utf8');
  for (const [id, f] of Object.entries(FONTS)) {
    const fam = /"(HF [^"]+)"/.exec(f.stack)?.[1];
    if (id === 'system') { assert.equal(fam, undefined); continue; }
    assert.ok(css.includes(`'${fam}'`), id);
  }
  for (const m of css.matchAll(/url\(\/fonts\/([^)]+\.woff2)\)/g)) assert.ok(fs.existsSync(new URL(`../../public/fonts/${m[1]}`, import.meta.url)), m[1]);
});

test('settings: font and clock choices', () => {
  const { settings } = applySettings(defaults().settings, { textFont: 'serif', clockFont: 'mono', clockWeight: 650, clockFormat: '24h', clockSeconds: true });
  assert.deepEqual([settings.textFont, settings.clockFont, settings.clockWeight, settings.clockFormat, settings.clockSeconds], ['serif', 'mono', 700, '24h', true]);
  assert.equal(applySettings(defaults().settings, { clockFont: '../x' }).settings.clockFont, 'system');
});

test('glass style: frosted by default, smoked on request, anything else frosted', () => {
  assert.equal(themeOf({}).glassTone, 'frosted');
  assert.equal(themeParts({ glassTone: 'smoked' }).attrs['data-glass'], 'smoked');
  assert.equal(themeOf({ glassTone: 'tinted' }).glassTone, 'frosted');
  assert.equal(applySettings(defaults().settings, { glassTone: 'smoked' }).settings.glassTone, 'smoked');
  // smoked glass only applies while the page is dark: forced dark, or automatic on a dark device
  const css = fs.readFileSync(new URL('../../public/css/glass.css', import.meta.url), 'utf8');
  assert.match(css, /@media \(prefers-color-scheme: dark\) \{\s*:root\[data-glass="smoked"\]:not\(\[data-theme="light"\]\)/);
  assert.match(css, /:root\[data-glass="smoked"\]\[data-theme="dark"\] \{/);
});

test('animated wallpapers: the effect setting, and the older moving-glow switch', async () => {
  const { themeOf, themeParts, WALL_EFFECTS } = await import('../../public/js/theme.js');
  const { applySettings } = await import('../../lib/settings.js');
  const { defaults } = await import('../../lib/store.js');
  assert.deepEqual(Object.keys(WALL_EFFECTS), ['none', 'glow', 'aurora', 'stars', 'waves', 'bokeh']);
  // before there was a choice: the switch decides
  assert.equal(themeOf({}).wallEffect, 'glow');
  assert.equal(themeOf({ wallMotion: false }).wallEffect, 'none');
  // a chosen effect wins; unknown ones fall back
  assert.equal(themeOf({ wallMotion: false, wallEffect: 'stars' }).wallEffect, 'stars');
  assert.equal(themeOf({ wallEffect: 'fireworks' }).wallEffect, 'glow');
  // the CSS glows only drift with "glow"
  assert.equal(themeParts({ wallEffect: 'glow' }).attrs['data-motion'], 'on');
  assert.deepEqual([themeParts({ wallEffect: 'aurora' }).attrs['data-motion'], themeParts({ wallEffect: 'aurora' }).attrs['data-effect']], ['off', 'aurora']);
  const s = defaults().settings;
  assert.equal(applySettings(s, { wallEffect: 'waves' }).settings.wallEffect, 'waves');
  assert.equal(applySettings(s, { wallEffect: '<script>' }).settings.wallEffect, 'glow');
});
