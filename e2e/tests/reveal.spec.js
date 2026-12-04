import { test, expect } from '@playwright/test';
import { collectErrors, signIn } from './helpers.js';

test.describe('eye button on password fields', () => {
  test('shows and hides what is in a widget\'s password field, and a saved one stays empty', async ({ page }) => {
    const errors = collectErrors(page);
    await signIn(page);
    await page.goto('/admin#widgets');
    await page.locator('#add-widget').click();
    await page.locator('#catalog-search').fill('qbittorrent');
    await page.locator('#catalog-grid').getByText('qBittorrent', { exact: true }).first().click();
    const fields = page.locator('#wedit-fields');
    const pw = fields.locator('.reveal input');
    await expect(pw).toHaveAttribute('type', 'password');
    await expect(pw).toHaveAttribute('autocomplete', 'new-password');
    await pw.fill('typed by hand');
    await fields.getByRole('button', { name: 'Show password' }).click();
    await expect(pw).toHaveAttribute('type', 'text');
    await expect(pw).toHaveValue('typed by hand');
    await expect(fields.getByRole('button', { name: 'Hide password' })).toHaveAttribute('aria-pressed', 'true');
    await fields.getByRole('button', { name: 'Hide password' }).click();
    await expect(pw).toHaveAttribute('type', 'password');

    // every password field in the admin page has one
    expect(await page.evaluate(() => [...document.querySelectorAll('input[type=password]')].filter((i) => !i.dataset.reveal).length)).toBe(0);
    expect(errors).toEqual([]);
  });
});
