import { test, expect } from '@playwright/test';
import { collectErrors, saveSettings, signIn, tile } from './helpers.js';

// The greeting, then how the apps are doing (in demo mode two are down), both in the language.
const GREETINGS = {
  en: /^Good (morning|afternoon|evening|night) · .+ are down$/,
  nl: /^Goede(morgen|middag|navond|nacht) · .+ zijn offline$/,
  de: /^Gut(en Morgen|en Tag|en Abend|e Nacht) · .+ sind offline$/,
};

test.describe('language', () => {
  test.beforeEach(async ({ page }) => { await signIn(page); });
  test.afterEach(async ({ page }) => { await saveSettings(page, { language: 'auto', groupFolders: [] }); });

  test('Dutch: the dashboard, folders and widgets speak Dutch', async ({ page }) => {
    const errors = collectErrors(page);
    await saveSettings(page, { language: 'nl', groupFolders: ['Monitoring'] });
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('lang', 'nl');
    await expect(page.locator('#hello')).toHaveText(GREETINGS.nl);
    await expect(page.locator('#q')).toHaveAttribute('placeholder', 'Apps of DuckDuckGo doorzoeken');
    await expect(page.locator('#edit')).toHaveAttribute('title', 'Indeling bewerken');
    await expect(page.locator('.folder-tile', { hasText: 'Monitoring' }).locator('.sub')).toHaveText('2 apps');
    await expect(tile(page, 'qBittorrent').locator('.sub')).toHaveText('Gestopt');
    await page.locator('#q').fill('zzqq');
    await expect(page.locator('#no-results')).toHaveText('Geen apps gevonden. Druk op Enter om DuckDuckGo te doorzoeken.');
    expect(errors).toEqual([]);
  });

  test('German, and "auto" follows the browser', async ({ page, browser }) => {
    await saveSettings(page, { language: 'de' });
    await page.goto('/');
    await expect(page.locator('#hello')).toHaveText(GREETINGS.de);
    await expect(page.locator('#q')).toHaveAttribute('placeholder', 'Apps oder DuckDuckGo durchsuchen');

    await saveSettings(page, { language: 'auto' });
    const german = await browser.newContext({ locale: 'de-DE' });
    const p2 = await german.newPage();
    await p2.goto('/');
    await expect(p2.locator('html')).toHaveAttribute('lang', 'de');
    await expect(p2.locator('#hello')).toHaveText(GREETINGS.de);
    await german.close();

    const french = await browser.newContext({ locale: 'fr-FR' });
    const p3 = await french.newPage();
    await p3.goto('/');
    await expect(p3.locator('html')).toHaveAttribute('lang', 'en'); // no French yet: English
    await expect(p3.locator('#hello')).toHaveText(GREETINGS.en);
    await french.close();
  });

  test('the admin page sets it', async ({ page }) => {
    await page.goto('/admin');
    await page.locator('[role=tab][data-tab="dashboard"]').click();
    const select = page.locator('select[name=language]');
    await expect(select.locator('option')).toHaveText(['Automatic (browser)', 'English', 'Nederlands', 'Deutsch']);
    await select.selectOption('nl');
    const saved = page.waitForResponse((r) => r.url().endsWith('/api/admin/settings') && r.request().method() === 'PUT');
    await page.locator('#look-form').getByRole('button', { name: 'Save' }).click();
    expect((await saved).ok()).toBe(true);
    await page.goto('/');
    await expect(page.locator('#hello')).toHaveText(GREETINGS.nl);
  });
});
