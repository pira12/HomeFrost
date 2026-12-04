import { test, expect } from '@playwright/test';
import { collectErrors, signIn } from './helpers.js';

// The cards of the service catalog: shares as ring gauges, states as chips, numbers with a line chart of the
// last hours, and the Backups view. Demo mode fills them from each service's sample answers.
test.describe('catalog cards', () => {
  test('rings, a status chip, trends, and a Backups view', async ({ page }) => {
    const errors = collectErrors(page);
    await signIn(page);
    const add = async (type, view) => {
      const r = await page.request.post('/api/admin/widgets', { data: { type, view, size: 'medium', title: `${type} ${view}`, config: { url: 'http://catalog-test.lan' }, secrets: type === 'kopia' ? {} : { key: 'catalog-test-key' } } });
      expect(r.ok(), await r.text()).toBeTruthy();
      return (await r.json()).id;
    };
    const ids = [await add('proxmox-backup', 'overview'), await add('unifi', 'overview'), await add('kopia', 'backups')];
    try {
      await page.goto('/');
      const card = (title) => page.locator('.w-card', { hasText: title });
      const pbs = card('proxmox-backup overview');
      await expect(pbs.locator('.w-ring')).toHaveCount(3);
      await expect(pbs.locator('.w-ring').first()).toHaveAttribute('aria-label', '25%');
      await expect(pbs.locator('.w-cat-ring', { hasText: 'Datastore' })).toContainText('3.4 TB free');
      const unifi = card('unifi overview');
      await expect(unifi.locator('.w-chip')).toHaveText('Up');
      await expect(unifi.locator('.w-stat', { hasText: 'Wi-Fi clients' }).locator('.w-spark svg')).toBeVisible();
      const kopia = card('kopia backups');
      await expect(kopia.locator('.w-row')).toHaveCount(3);
      await expect(kopia.locator('.w-row').first()).toContainText('Never backed up');
      await expect(kopia.locator('.w-row').first()).toHaveAttribute('data-state', 'warn');
      await expect(kopia.locator('.w-row', { hasText: 'nas:/data' })).toContainText('Last backup 3 h ago');
      expect(errors).toEqual([]);
    } finally {
      for (const id of ids) await page.request.delete(`/api/admin/widgets/${id}`, { headers: { 'content-type': 'application/json' }, data: {} });
    }
  });
});
