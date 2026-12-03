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

  test('the greeting says how the apps are doing', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('.hello-status')).toHaveAttribute('data-state', 'error');
    await expect(page.locator('.hello-status')).toContainText('down');
  });
});

test.describe('wall display', () => {
  test('shows the clock, what is down and the widgets; links stay put', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/wall');
    await expect(page.locator('#clock')).not.toHaveText(/^\s*$/);
    await expect(page.locator('#attention')).toBeVisible();
    await expect(page.locator('#attention')).toContainText('qBittorrent');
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
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('#dots button').nth(1)).toHaveAttribute('aria-current', 'true');
    await page.goto(`/wall?page=${ids[1]}`);
    await expect(page.locator('#dots button')).toHaveCount(0);
    await expect(page.locator('#page-name')).toHaveText('Media');
    await saveSettings(page, { pages: [], wall: { pages: [], every: 60 } });
  });
});
