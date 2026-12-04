import { test, expect } from '@playwright/test';
import { collectErrors, signIn } from './helpers.js';

test.describe('a new widget for an app Butler found', () => {
  test('gets that app\'s address and badge filled in', async ({ page }) => {
    const errors = collectErrors(page);
    await signIn(page);
    await page.goto('/admin#widgets');
    await page.locator('#add-widget').click();
    await page.locator('#catalog-search').fill('qbittorrent');
    await page.locator('#catalog-grid').getByText('qBittorrent', { exact: true }).first().click();
    const fields = page.locator('#wedit-fields');
    const host = new URL(page.url()).hostname;
    await expect(fields.getByRole('textbox', { name: /^URL/ })).toHaveValue(`http://${host}:8080`);
    await expect(fields.getByText('Filled in from qBittorrent')).toBeVisible();
    await expect(fields.getByRole('combobox', { name: /as badge on/ })).toHaveValue('docker:qbittorrent');
    expect(errors).toEqual([]);
  });

  test('a service Butler did not find starts empty', async ({ page }) => {
    await signIn(page);
    await page.goto('/admin#widgets');
    await page.locator('#add-widget').click();
    await page.locator('#catalog-search').fill('nzbget');
    await page.locator('#catalog-grid').getByText('NZBGet', { exact: true }).first().click();
    await expect(page.locator('#wedit-fields').getByRole('textbox', { name: /^URL/ })).toHaveValue('');
  });
});
