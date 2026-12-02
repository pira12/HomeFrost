import { test, expect } from '@playwright/test';
import { collectErrors, saveSettings, signIn, tile, trapOutsideNavigation } from './helpers.js';

test.describe('dashboard', () => {
  test('loads the demo apps, groups, bookmarks and widgets without errors', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/');
    await expect(tile(page, 'Plex')).toBeVisible();
    await expect(page.locator('#groups .group h2 .group-title', { hasText: 'Media' })).toBeVisible();
    await expect(page.locator('.bm-group .bm-title', { hasText: 'Daily' })).toBeVisible();
    await expect(page.locator('#clock')).not.toHaveText(/^\s*$/);
    await expect(page.locator('#notice')).toBeHidden();
    // A stopped container is marked as such.
    await expect(tile(page, 'qBittorrent').locator('.sub')).toHaveText('Stopped');
    await page.waitForTimeout(500);
    expect(errors).toEqual([]);
  });

  test('typing filters apps and bookmarks; Escape clears', async ({ page }) => {
    await page.goto('/');
    await expect(tile(page, 'Plex')).toBeVisible();
    await page.keyboard.press('/');
    await expect(page.locator('#q')).toBeFocused();
    await page.keyboard.type('sonarr');
    await expect(tile(page, 'Sonarr')).toBeVisible();
    await expect(tile(page, 'Plex')).toBeHidden();
    await expect(page.locator('.bm-group')).toHaveCount(2);
    await expect(page.locator('#bookmarks')).toBeHidden();
    await page.keyboard.press('Escape');
    await expect(page.locator('#q')).toHaveValue('');
    await expect(tile(page, 'Plex')).toBeVisible();
  });

  test('any letter starts a search', async ({ page }) => {
    await page.goto('/');
    await expect(tile(page, 'Plex')).toBeVisible();
    await page.keyboard.type('graf');
    await expect(page.locator('#q')).toHaveValue('graf');
    await expect(tile(page, 'Grafana')).toBeVisible();
  });

  test('Enter opens the first match, an address, or a web search', async ({ page }) => {
    const opened = await trapOutsideNavigation(page);
    await page.goto('/');
    await expect(tile(page, 'Plex')).toBeVisible();

    await page.locator('#q').fill('grafana');
    await page.locator('#q').press('Enter');
    await expect.poll(() => opened.at(-1)).toMatch(/:3000\/?$/);

    await page.goto('/');
    await page.locator('#q').fill('example.org/path');
    await page.locator('#q').press('Enter');
    await expect.poll(() => opened.at(-1)).toBe('https://example.org/path');

    await page.goto('/');
    await page.locator('#q').fill('zzqq nothing like this');
    await expect(page.locator('#no-results')).toContainText('Press Enter to search');
    await page.locator('#q').press('Enter');
    await expect.poll(() => opened.at(-1)).toContain('q=zzqq%20nothing%20like%20this');
  });

  test.describe('with folders and pages', () => {
    test.beforeEach(async ({ page }) => { await signIn(page); });
    test.afterEach(async ({ page }) => { await saveSettings(page, { groupFolders: [], pages: [] }); });

    test('a folder opens and closes, and Enter still searches the web afterwards', async ({ page }) => {
      await saveSettings(page, { groupFolders: ['Monitoring'] });
      const opened = await trapOutsideNavigation(page);
      await page.goto('/');
      const folder = page.locator('.folder-tile', { hasText: 'Monitoring' });
      await expect(folder).toBeVisible();
      await expect(folder.locator('.sub')).toHaveText('2 apps');
      await expect(tile(page, 'Grafana')).toBeHidden();

      await folder.click();
      const sheet = page.locator('dialog#folder');
      await expect(sheet).toBeVisible();
      await expect(sheet.locator('.tile')).toHaveCount(2);
      await sheet.getByRole('button', { name: 'Close' }).click();
      await expect(sheet).toBeHidden();

      // Regression: this used to open Grafana from the closed folder.
      await page.locator('#q').fill('zzqq');
      await page.locator('#q').press('Enter');
      await expect.poll(() => opened.at(-1)).toContain('q=zzqq');
      expect(opened.some((u) => u.includes(':3000'))).toBe(false);
    });

    test('pages split the dashboard; Alt+number and the navbar switch them', async ({ page }) => {
      await saveSettings(page, { pages: [{ name: 'Home', groups: ['Tools'] }, { name: 'Media', groups: ['Media'] }] });
      await page.goto('/');
      const nav = page.locator('#pages');
      await expect(nav).toBeVisible();
      await expect(nav.locator('.page-tab')).toHaveCount(2);
      await expect(tile(page, 'Vaultwarden')).toBeVisible();
      await expect(tile(page, 'Plex')).toBeHidden();

      await page.keyboard.press('Alt+2');
      await expect(page).toHaveURL(/#media$/);
      await expect(tile(page, 'Plex')).toBeVisible();
      await expect(tile(page, 'Vaultwarden')).toBeHidden();

      await nav.locator('.page-tab', { hasText: 'Home' }).click();
      await expect(tile(page, 'Vaultwarden')).toBeVisible();

      // Search looks across all pages.
      await page.locator('#q').fill('plex');
      await expect(tile(page, 'Plex')).toBeVisible();
    });
  });
});
