import { test, expect } from '@playwright/test';
import { collectErrors, signIn, tile, trapOutsideNavigation } from './helpers.js';

test.describe('edit mode', () => {
  test('is only offered to the admin', async ({ page }) => {
    await page.goto('/');
    await expect(tile(page, 'Plex')).toBeVisible();
    await expect(page.locator('#edit')).toBeHidden();
  });

  test('opens and closes, and never opens an app', async ({ page }) => {
    const errors = collectErrors(page);
    await signIn(page);
    const opened = await trapOutsideNavigation(page);
    await page.goto('/');
    await page.locator('#edit').click();
    await expect(page.locator('#editbar')).toBeVisible();
    await expect(page.locator('html')).toHaveClass(/is-editing/);
    await expect(page.locator('#edit')).toHaveAttribute('aria-pressed', 'true');

    await tile(page, 'Plex').click();
    await page.waitForTimeout(300);
    expect(opened).toEqual([]);

    await page.locator('#edit-cancel').click();
    await expect(page.locator('#editbar')).toBeHidden();
    await expect(page.locator('html')).not.toHaveClass(/is-editing/);
    expect(errors).toEqual([]);
  });

  test('Done saves the layout', async ({ page }) => {
    await signIn(page);
    await page.goto('/');
    await page.locator('#edit').click();
    const saved = page.waitForResponse((r) => r.url().endsWith('/api/admin/layout') && r.request().method() === 'POST');
    await page.locator('#edit-done').click();
    expect((await saved).ok()).toBe(true);
    await expect(page.locator('.toast, [role=status]').filter({ hasText: 'Layout saved' }).first()).toBeVisible();
  });

  test('Hide removes a tile until it is shown again', async ({ page }) => {
    await signIn(page);
    await page.goto('/');
    await page.locator('#edit').click();
    await tile(page, 'Syncthing').getByRole('button', { name: 'Hide Syncthing' }).click();
    await expect(tile(page, 'Syncthing')).toHaveCount(0);
    await page.locator('#edit-cancel').click();
    await page.reload();
    await expect(tile(page, 'Plex')).toBeVisible();
    await expect(tile(page, 'Syncthing')).toHaveCount(0);

    const r = await page.request.put(`/api/admin/apps/${encodeURIComponent('docker:syncthing')}`, { data: { hidden: false } });
    expect(r.ok()).toBe(true);
    await page.reload();
    await expect(tile(page, 'Syncthing')).toBeVisible();
  });
});
