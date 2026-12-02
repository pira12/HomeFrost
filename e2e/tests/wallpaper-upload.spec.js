import { test, expect } from '@playwright/test';
import { collectErrors, saveSettings, signIn } from './helpers.js';

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4d40000000049454e44ae426082', 'hex');
const WEBM = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(2048)]);

test.describe('your own wallpaper', () => {
  test.beforeEach(async ({ page }) => {
    await signIn(page);
    await page.goto('/admin#look');
    await page.locator('#theme-form label', { has: page.locator('input[name=wallpaper][value=custom]') }).click();
    await expect(page.locator('#wall-drop')).toBeVisible();
  });
  test.afterEach(async ({ page }) => {
    await page.request.delete('/api/admin/wallpaper');
    await saveSettings(page, { wallpaper: 'aurora', wallpaperUrl: '' });
  });

  test('a photo: progress, then done, a preview, and the dashboard uses it', async ({ page }) => {
    const errors = collectErrors(page);
    await page.locator('#wall-file').setInputFiles({ name: 'beach.png', mimeType: 'image/png', buffer: PNG });
    const st = page.locator('#upload-status');
    await expect(st).toHaveAttribute('data-state', 'done');
    await expect(page.locator('#up-name')).toHaveText(/beach\.png · \d+ kB/);
    await expect(page.locator('#up-state')).toHaveText(/Done\. Your wallpaper is on the dashboard now\./);
    await expect(page.locator('#up-bar')).toHaveAttribute('aria-valuenow', '100');
    await expect(page.locator('#image-preview')).toHaveCSS('background-image', /\/wallpaper\/[a-f0-9]{32}\.png/);
    await expect(page.locator('#wall-file-remove')).toBeVisible();
    await expect(page.locator('#theme-unsaved')).toBeHidden(); // the upload itself is saved

    await page.goto('/');
    await expect(page.locator('.wall')).toHaveCSS('background-image', /\/wallpaper\/[a-f0-9]{32}\.png/);
    expect(errors).toEqual([]);
  });

  test('a video plays on the dashboard, muted and looping', async ({ page }) => {
    await page.locator('#wall-file').setInputFiles({ name: 'rain.webm', mimeType: 'video/webm', buffer: WEBM });
    await expect(page.locator('#upload-status')).toHaveAttribute('data-state', 'done');
    await expect(page.locator('#up-state')).toHaveText(/Your video is on the dashboard now/);
    await expect(page.locator('#sw-image')).toHaveClass(/is-video/);
    await page.goto('/');
    const v = page.locator('.wall video.wall-video');
    await expect(v).toHaveAttribute('src', /\/wallpaper\/[a-f0-9]{32}\.webm$/);
    expect(await v.evaluate((el) => [el.muted, el.loop])).toEqual([true, true]);
    // back to a built-in wallpaper: the video goes
    await saveSettings(page, { wallpaper: 'ocean' });
    await page.reload();
    await expect(page.locator('.wall video')).toHaveCount(0);
  });

  test('wrong files are explained before anything is sent', async ({ page }) => {
    let sent = 0;
    page.on('request', (r) => { if (r.url().endsWith('/api/admin/wallpaper')) sent++; });
    await page.locator('#wall-file').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') });
    await expect(page.locator('#upload-status')).toHaveAttribute('data-state', 'error');
    await expect(page.locator('#up-state')).toHaveText(/JPEG, PNG, WebP, AVIF and GIF images, and MP4 or WebM videos/);
    await page.locator('#wall-file').setInputFiles({ name: 'huge.gif', mimeType: 'image/gif', buffer: Buffer.alloc(26 * 1024 * 1024, 1) });
    await expect(page.locator('#up-state')).toHaveText(/GIF and WebP images can be 25 MB at most/);
    expect(sent).toBe(0);
  });

  test('the server\'s own check is shown too; Try again only where it can help', async ({ page }) => {
    // claims to be a PNG but isn't one: only the server can tell, and retrying won't change that
    await page.locator('#wall-file').setInputFiles({ name: 'fake.png', mimeType: 'image/png', buffer: Buffer.from('<svg onload=alert(1)></svg> padding padding') });
    await expect(page.locator('#upload-status')).toHaveAttribute('data-state', 'error');
    await expect(page.locator('#up-state')).toHaveText(/That file is not a JPEG, PNG, WebP, GIF or AVIF image, or an MP4 or WebM video/);
    await expect(page.locator('#up-retry')).toBeHidden();
    // an iPhone video gets a hint of its own
    await page.locator('#wall-file').setInputFiles({ name: 'IMG_0001.MOV', mimeType: 'video/quicktime', buffer: Buffer.from('x') });
    await expect(page.locator('#up-state')).toHaveText(/Save or export it as MP4 first/);
    // a connection that drops: Try again sends it again
    await page.route('**/api/admin/wallpaper', (route) => route.abort('connectionreset'));
    await page.locator('#wall-file').setInputFiles({ name: 'ok.png', mimeType: 'image/png', buffer: PNG });
    await expect(page.locator('#up-state')).toHaveText(/connection to HomeFrost was lost/);
    await page.unroute('**/api/admin/wallpaper');
    await page.locator('#up-retry').click();
    await expect(page.locator('#upload-status')).toHaveAttribute('data-state', 'done');
  });

  test('an upload can be cancelled', async ({ page }) => {
    await page.route('**/api/admin/wallpaper', () => { /* never answers: the upload hangs */ });
    await page.locator('#wall-file').setInputFiles({ name: 'slow.png', mimeType: 'image/png', buffer: PNG });
    await expect(page.locator('#up-cancel')).toBeVisible();
    await page.locator('#up-cancel').click();
    await expect(page.locator('#upload-status')).toHaveAttribute('data-state', 'cancelled');
    await expect(page.locator('#up-state')).toHaveText('Cancelled. Nothing was changed.');
    await page.unroute('**/api/admin/wallpaper');
  });

  test('a file dropped on the panel uploads', async ({ page }) => {
    const dt = await page.evaluateHandle((bytes) => {
      const d = new DataTransfer();
      d.items.add(new File([new Uint8Array(bytes)], 'dropped.png', { type: 'image/png' }));
      return d;
    }, [...PNG]);
    const zone = page.locator('#wall-drop');
    await zone.dispatchEvent('dragenter', { dataTransfer: dt });
    await expect(zone).toHaveClass(/drag-over/);
    await zone.dispatchEvent('drop', { dataTransfer: dt });
    await expect(page.locator('#upload-status')).toHaveAttribute('data-state', 'done');
    await expect(page.locator('#up-name')).toHaveText(/dropped\.png/);
  });
});
