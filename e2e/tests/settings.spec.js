import { test, expect } from '@playwright/test';
import { collectErrors, saveSettings, signIn } from './helpers.js';

const savedResponse = (page) => page.waitForResponse((r) => r.url().endsWith('/api/admin/settings') && r.request().method() === 'PUT');

test.describe('settings pages', () => {
  test.beforeEach(async ({ page }) => { await signIn(page); });
  test.afterEach(async ({ page }) => { await saveSettings(page, { title: 'Home', wallEffect: 'glow', search: { engine: 'duckduckgo', suggestions: false } }); });

  test('every tab says what it is for; old links land on the new tabs', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/admin#discovery');
    await expect(page.locator('section[data-tab="connections"]')).toBeVisible();
    await expect(page).toHaveURL(/#connections$/);
    await page.goto('/admin#appearance');
    await expect(page.locator('section[data-tab="look"]')).toBeVisible();
    for (const tab of ['apps', 'widgets', 'bookmarks', 'look', 'dashboard', 'connections', 'status', 'security']) {
      await page.locator(`[role=tab][data-tab="${tab}"]`).click();
      await expect(page.locator(`section[data-tab="${tab}"] .tab-intro`)).toBeVisible();
    }
    expect(errors).toEqual([]);
  });

  test('a card that is off shows only its heading', async ({ page }) => {
    await page.goto('/admin#connections');
    const traefik = page.locator('#traefik-form');
    await expect(traefik).toHaveClass(/is-off/);
    await expect(traefik.locator('input[name=url]')).toBeHidden();
    await expect(traefik.getByRole('button', { name: 'Save' })).toBeHidden();
    await traefik.locator('input[name=enabled]').check();
    await expect(traefik.locator('input[name=url]')).toBeVisible();
    await expect(traefik.getByRole('button', { name: 'Save' })).toBeVisible();
    await expect(page.locator('#docker-form input[name=endpoint]')).toBeVisible(); // Docker is on in the demo
  });

  test('unsaved changes are marked, and saving another card keeps them', async ({ page }) => {
    await page.goto('/admin#dashboard');
    const look = page.locator('#look-form');
    await look.locator('input[name=title]').fill('My lab');
    await expect(look.locator('.unsaved-note')).toHaveText('Not saved yet');
    await expect(look).toHaveClass(/is-dirty/);

    const search = page.locator('#search-form');
    await search.locator('select[name=engine]').selectOption('brave');
    const saved = savedResponse(page);
    await search.getByRole('button', { name: 'Save' }).click();
    expect((await saved).ok()).toBe(true);
    await expect(search.locator('.unsaved-note')).toHaveCount(0);
    // the title typed in the other card is still there, still marked
    await expect(look.locator('input[name=title]')).toHaveValue('My lab');
    await expect(look.locator('.unsaved-note')).toBeVisible();

    const saved2 = savedResponse(page);
    await look.getByRole('button', { name: 'Save' }).click();
    expect((await saved2).ok()).toBe(true);
    await expect(look.locator('.unsaved-note')).toHaveCount(0);
  });

  test('animated wallpapers: preview on the settings page, then on the dashboard', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/admin#look');
    const effects = page.locator('#wall-effects');
    await expect(effects.locator('label')).toHaveText(['Still', 'Drifting glow', 'Aurora', 'Starfield', 'Waves', 'Floating lights']);
    await effects.locator('input[value=stars]').check();
    await expect(page.locator('.wall canvas.wall-fx')).toHaveCount(1); // previewed here at once
    await effects.locator('input[value=waves]').check();
    await expect(page.locator('.wall canvas.wall-fx')).toHaveCount(1); // replaced, not stacked
    const saved = savedResponse(page);
    await page.locator('#theme-form').getByRole('button', { name: 'Save theme' }).click();
    expect((await saved).ok()).toBe(true);

    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-effect', 'waves');
    await expect(page.locator('.wall canvas.wall-fx')).toHaveCount(1);
    await saveSettings(page, { wallEffect: 'none' });
    await page.reload();
    await expect(page.locator('.wall canvas.wall-fx')).toHaveCount(0);
    await expect(page.locator('html')).toHaveAttribute('data-motion', 'off');
    expect(errors).toEqual([]);
  });

  test('a quick theme can bring its animation', async ({ page }) => {
    await page.goto('/admin#look');
    await page.locator('.preset', { hasText: 'Night sky' }).click();
    await expect(page.locator('#wall-effects input[value="stars"]')).toBeChecked();
    await expect(page.locator('.wall canvas.wall-fx')).toHaveCount(1);
  });
});
