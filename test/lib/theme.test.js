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
  assert.deepEqual(p.attrs, { 'data-wall': 'colors', 'data-motion': 'off', 'data-theme': 'light' });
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

test('wallpaper uploads: real images only, stored by hash, old ones pruned', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hf-wall-'));
  const { saveWallpaper, readWallpaper, pruneWallpapers, sniff, _setWallpaperDir } = await import('../../lib/wallpaper.js');
  _setWallpaperDir(dir);
  const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4d40000000049454e44ae426082', 'hex');
  assert.equal(sniff(png), 'png');
  const name = saveWallpaper(`data:image/png;base64,${png.toString('base64')}`);
  assert.match(name, /^[a-f0-9]{32}\.png$/);
  assert.equal(readWallpaper(name).type, 'image/png');
  assert.equal(readWallpaper('../homefrost.json'), null);
  assert.throws(() => saveWallpaper(`data:image/png;base64,${Buffer.from('<svg onload=alert(1)>').toString('base64')}`), /not a JPEG/);
  assert.throws(() => saveWallpaper('https://x.test/a.png'), /Choose/);
  assert.ok(fs.existsSync(path.join(dir, name)));
  pruneWallpapers('');
  assert.equal(readWallpaper(name), null);
  _setWallpaperDir('');
});
