import { test, expect } from '@playwright/test';
import { collectErrors, signIn } from './helpers.js';

// Live updates (/api/live): a change shows on an open dashboard within seconds, without a reload and long before
// the once-a-minute safety poll.
test.describe('live updates', () => {
  test('an app added elsewhere appears on the open dashboard by itself', async ({ page, context }) => {
    const errors = collectErrors(page);
    await signIn(page);
    const connected = page.waitForResponse((r) => r.url().endsWith('/api/live') && r.status() === 200);
    await page.goto('/');
    await expect(page.locator('.tile').first()).toBeVisible();
    await connected;
    const admin = await context.newPage();
    const r = await admin.request.post('/api/admin/apps', { data: { title: 'Live Test App', url: 'http://live-test.lan', group: 'Live' } });
    expect(r.ok(), await r.text()).toBeTruthy();
    const { id } = await r.json();
    await expect(page.locator('.tile', { hasText: 'Live Test App' })).toBeVisible({ timeout: 8000 });
    const d = await admin.request.delete(`/api/admin/apps/${encodeURIComponent(id)}`, { headers: { 'content-type': 'application/json' }, data: {} });
    expect(d.ok(), `${id}: ${await d.text()}`).toBeTruthy();
    await expect(page.locator('.tile', { hasText: 'Live Test App' })).toHaveCount(0, { timeout: 8000 });
    expect(errors).toEqual([]);
  });
});
