import { test, expect } from '@playwright/test';
import { ADMIN_PASSWORD } from '../playwright.config.js';
import { collectErrors } from './helpers.js';

test('the admin page signs in with the password and lists the apps', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/admin');
  const pw = page.locator('input[type=password]').first();
  await expect(pw).toBeVisible();
  await pw.fill(ADMIN_PASSWORD);
  await pw.press('Enter');
  await expect(page.getByText('Plex').first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('a wrong password is refused', async ({ page }) => {
  await page.goto('/admin');
  const pw = page.locator('input[type=password]').first();
  await pw.fill('not-the-password');
  await pw.press('Enter');
  await expect(page.getByText('Wrong password')).toBeVisible();
});
