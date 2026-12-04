import { test, expect } from '@playwright/test';
import { collectErrors, saveSettings, signIn, trapOutsideNavigation } from './helpers.js';

test.describe('command palette', () => {
  test('Ctrl+K finds an app and opens it; Escape closes', async ({ page }) => {
    const seen = await trapOutsideNavigation(page);
    const errors = collectErrors(page);
    await page.goto('/');
    await expect(page.locator('.tile').first()).toBeVisible();
    await page.keyboard.press('Control+k');
    const input = page.locator('.pal-input');
    await expect(input).toBeFocused();
    await page.keyboard.type('sonar');
    await expect(page.locator('.pal-item').first().locator('.pal-title')).toHaveText('Sonarr');
    await page.keyboard.press('Escape');
    await expect(page.locator('.palette')).toBeHidden();
    await page.keyboard.press('Control+k');
    await page.keyboard.type('sonar');
    await page.keyboard.press('Enter');
    await expect.poll(() => seen.some((u) => u.includes('8989'))).toBe(true);
    expect(errors).toEqual([]);
  });

  test('searches inside services: library, series and documents, after the apps', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('.tile').first()).toBeVisible();
    await page.keyboard.press('Control+k');
    await expect(page.locator('.pal-input')).toHaveAttribute('placeholder', /search your services/);
    await page.keyboard.type('dune');
    const hit = (kind) => page.locator('.pal-item').filter({ has: page.locator('.pal-kind', { hasText: kind }) });
    await expect(hit('Jellyfin').filter({ hasText: 'Dune: Part Two' })).toBeVisible();
    await expect(hit('Radarr').first()).toContainText('Downloaded');
    await page.keyboard.press('Control+a');
    await page.keyboard.type('energy');
    await expect(hit('Paperless-ngx')).toContainText('Energy bill November');
    await expect(hit('Jellyfin')).toHaveCount(0);
  });

  test('service results show their poster, or the service icon when it does not load', async ({ page }) => {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
    await page.route('**/api/search/services?*', (r) => r.fulfill({ json: { services: [{ widgetId: 'w', type: 'jellyfin', title: 'Jellyfin', icon: 'jellyfin', results: [
      { title: 'Dune', subtitle: 'Movie · 2021', url: '', image: 'poster-good-0001' },
      { title: 'Dune: Part Two', subtitle: 'Movie · 2024', url: '', image: 'poster-gone-0002' },
    ] }] } }));
    await page.route('**/api/widget-image/poster-good-0001', (r) => r.fulfill({ body: png, contentType: 'image/png' }));
    await page.route('**/api/widget-image/poster-gone-0002', (r) => r.fulfill({ status: 404, body: '' }));
    await page.goto('/');
    await expect(page.locator('.tile').first()).toBeVisible();
    await page.keyboard.press('Control+k');
    await page.keyboard.type('dune');
    const row = (title) => page.locator('.pal-item').filter({ has: page.locator('.pal-title', { hasText: new RegExp(`^${title}$`) }) });
    await expect(row('Dune').locator('img.pal-poster')).toHaveJSProperty('naturalWidth', 1);
    await expect(row('Dune: Part Two').locator('.pal-poster')).toHaveCount(0);
    await expect(row('Dune: Part Two').locator('.app-icon')).toBeVisible();
  });

  test('actions: the wall display, and admin actions once signed in', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('.tile').first()).toBeVisible();
    await page.keyboard.press('Control+k');
    await page.keyboard.type('edit layout');
    await expect(page.locator('.pal-title').filter({ hasText: /^Edit layout$/ })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await signIn(page);
    await page.reload();
    await expect(page.locator('.tile').first()).toBeVisible();
    await page.keyboard.press('Control+k');
    await page.keyboard.type('wall');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/wall$/);
  });

  test('the status pill shows how the apps and the server are doing', async ({ page }) => {
    await page.goto('/');
    const pill = page.locator('#sys');
    await expect(pill).toBeVisible();
    // demo mode has apps that are down: each is its own red ring, before the apps and server rings
    const down = pill.locator('.live-item.is-down');
    await expect(down.first()).toBeVisible();
    await expect(down.first()).toHaveAttribute('title', /is down/);
    await expect(pill.locator('.is-apps .live-ring')).toHaveAttribute('data-state', 'error');
    await expect(pill.locator('.live-label', { hasText: 'CPU' })).toBeVisible();
    await expect(pill.locator('.live-label', { hasText: 'Storage' })).toBeVisible();
    // and the greeting is just a greeting
    await expect(page.locator('#hello')).not.toContainText('down');
  });

  test('the top bar shows what is playing, downloading and coming up, with details on hover', async ({ page }) => {
    await page.goto('/');
    const pill = page.locator('#sys');
    for (const cls of ['is-media', 'is-downloads', 'is-weather', 'is-event']) await expect(pill.locator(`.${cls}`)).toBeVisible();
    const pop = page.locator('#live-pop');
    await pill.locator('.is-media').hover();
    await expect(pop).toBeVisible();
    await expect(pop).toContainText('Playing now');
    await pill.locator('.is-downloads').hover();
    await expect(pop).toContainText('downloading');
    await page.keyboard.press('Escape');
    await expect(pop).toBeHidden();
  });
});

test.describe('wall display', () => {
  test('shows the clock, what is down and the widgets; links stay put', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/wall');
    await expect(page.locator('#clock')).not.toHaveText(/^\s*$/);
    await expect(page.locator('#attention')).toHaveCount(0);   // the down apps are in the rings, once
    // the ring gauges from the dashboard, without links away from the wall
    await expect(page.locator('#sys .live-item.is-apps')).toBeVisible();
    await expect(page.locator('#sys .live-item.is-down').first()).toHaveAttribute('aria-label', /qBittorrent is down/);
    await expect(page.locator('#sys a')).toHaveCount(0);
    await expect(page.locator('#widgets .w-card').first()).toBeVisible();
    const link = page.locator('#widgets a[href^="http"]').first();
    if (await link.count()) {
      await link.click({ force: true });
      await expect(page).toHaveURL(/\/wall$/);
    }
    expect(errors).toEqual([]);
  });

  test('takes turns with the chosen pages; ?page= keeps one', async ({ page }) => {
    await signIn(page);
    const s = await saveSettings(page, { pages: [{ name: 'Home', groups: [] }, { name: 'Media', groups: ['Media'] }] });
    const ids = s.settings.pages.map((p) => p.id);
    await saveSettings(page, { wall: { pages: ids, every: 600 } }); // slow enough not to turn by itself mid-test
    await page.goto('/wall');
    await expect(page.locator('#dots button')).toHaveCount(2);
    await expect(page.locator('#page-name')).toHaveText('Home'); // drawn, so the keys are listened to
    // a page with more widgets than fit has extra screens first, so keep pressing until the next page shows
    await expect(async () => {
      await page.keyboard.press('ArrowRight');
      await expect(page.locator('#dots button').nth(1)).toHaveAttribute('aria-current', 'true', { timeout: 1000 });
    }).toPass({ timeout: 15000 });
    await page.goto(`/wall?page=${ids[1]}`);
    await expect(page.locator('#dots button')).toHaveCount(0);
    await expect(page.locator('#page-name')).toHaveText('Media');
    await saveSettings(page, { pages: [], wall: { pages: [], every: 60 } });
  });

  test('controls: a tap asks for how long, on the wall, then says what happened', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/wall');   // demo mode lets anyone try them
    const pause = page.locator('.wd-control', { hasText: 'Pause ad blocking' }).first();
    await expect(pause).toHaveCount(1);
    await pause.dispatchEvent('click');   // it may be on a later screen of the page
    const sheet = page.getByRole('dialog', { name: 'Pause ad blocking' });
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole('button')).toHaveText(['5 minutes', '30 minutes', '1 hour', 'Until resumed', 'Cancel']);
    const sent = page.waitForRequest((r) => r.url().endsWith('/api/wall/action'));
    await sheet.getByRole('button', { name: '30 minutes' }).click();
    expect((await sent).postDataJSON()).toMatchObject({ action: 'pause', minutes: 30 });
    await expect(sheet.getByRole('status')).toHaveText(/Demo mode/);
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
    await expect(page).toHaveURL(/\/wall$/);   // Escape closed the sheet, and stayed on the wall
    expect(errors).toEqual([]);
  });

  test('pages that show only while something holds, and one that jumps in', async ({ page }) => {
    await signIn(page);
    const s = await saveSettings(page, { pages: [{ name: 'Home', groups: [] }, { name: 'Media', groups: ['Media'] }, { name: 'Quiet', groups: [] }] });
    const [home, media, quiet] = s.settings.pages.map((p) => p.id);
    // demo mode has something playing; nothing in it has a badge that high
    await saveSettings(page, { wall: { pages: [home, media, quiet], every: 600, when: {
      [media]: { show: 'playing', jump: true },
      [quiet]: { show: 'widget', widgetId: 'demo-actual', path: 'badge', op: '>', value: 999999 },
    } } });
    await page.goto('/wall');
    await expect(page.locator('#dots button')).toHaveCount(2);           // Quiet doesn't hold, so it isn't shown
    await expect(page.locator('#page-name')).toHaveText('Media');        // it held from the start, and jumps in first

    // the admin form shows the same
    await page.goto('/admin');
    await page.locator('[role=tab][data-tab="dashboard"]').click();
    const row = (name) => page.locator('.wall-page-row', { has: page.locator('.wp-on', { hasText: new RegExp(`^${name}$`) }) });
    await expect(row('Media').locator('.wp-show')).toHaveValue('playing');
    await expect(row('Media').locator('.wp-jump-cb')).toBeChecked();
    await expect(row('Quiet').locator('.wp-path')).toHaveValue('badge');
    await expect(row('Quiet').locator('.wp-value')).toHaveValue('999999');
    await expect(row('Home').locator('.wp-jump')).toBeHidden();
    await saveSettings(page, { pages: [], wall: { pages: [], every: 60, when: {} } });
  });
});
