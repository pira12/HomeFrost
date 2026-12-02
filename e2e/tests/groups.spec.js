import { test, expect } from '@playwright/test';
import { collectErrors, signIn, tile } from './helpers.js';

// Editing groups on the dashboard. Each test leaves the groups as it found them.
const group = (page, name) => page.locator('#groups > .group', { has: page.locator('.grid', { has: page.locator(`xpath=self::*[@data-group="${name}"]`) }) });
const order = (page, name) => group(page, name).locator('.tile .name').evaluateAll((ns) => ns.map((n) => n.firstChild.textContent));

test.describe('groups in edit mode', () => {
  test.beforeEach(async ({ page }) => {
    await signIn(page);
    await page.goto('/');
    await expect(tile(page, 'Plex')).toBeVisible();
    await page.locator('#edit').click();
    await expect(page.locator('#editbar')).toBeVisible();
  });

  test('add, rename and remove a group', async ({ page }) => {
    const errors = collectErrors(page);
    await page.locator('.group-add').click();
    await page.locator('.group-new').fill('Scratch');
    await page.locator('.group-new').press('Enter');
    await expect(group(page, 'Scratch')).toBeVisible();
    await expect(page.locator('#editbar')).toBeVisible(); // still editing after the reload

    await group(page, 'Scratch').locator('.group-title').click();
    await page.locator('.group-rename').fill('Scratch 2');
    await page.locator('.group-rename').press('Enter');
    await expect(group(page, 'Scratch 2').locator('.group-title')).toHaveText('Scratch 2');

    await group(page, 'Scratch 2').locator('.group-remove').click(); // empty: no question asked
    await expect(group(page, 'Scratch 2')).toHaveCount(0);
    await page.locator('#edit-cancel').click();
    expect(errors).toEqual([]);
  });

  test('renaming to an existing name merges the groups, removing moves the apps to Apps', async ({ page }) => {
    page.on('dialog', (d) => d.accept());
    await group(page, 'Tools').locator('.group-title').click();
    await page.locator('.group-rename').fill('Monitoring');
    await page.locator('.group-rename').press('Enter');
    await expect(group(page, 'Tools')).toHaveCount(0);
    await expect(group(page, 'Monitoring').locator('.tile')).toHaveCount(3);

    // Put things back: Vaultwarden returns to Tools.
    await page.locator('#edit-cancel').click();
    const r = await page.request.put(`/api/admin/apps/${encodeURIComponent('docker:vaultwarden')}`, { data: { group: 'Tools' } });
    expect(r.ok(), await r.text()).toBe(true);
    await page.reload();
    await expect(group(page, 'Tools').locator('.tile')).toHaveCount(1);
    await expect(group(page, 'Monitoring').locator('.tile')).toHaveCount(2);
  });

  test('arrow keys resize a group; double-click goes back to automatic', async ({ page }) => {
    const media = group(page, 'Media');
    const grip = media.locator('.group-resize');
    const auto = await media.getAttribute('data-span');
    await grip.focus();
    await page.keyboard.press('ArrowLeft');
    await expect(media).toHaveAttribute('data-span', String(Number(auto) - 1));
    await expect(media).toHaveAttribute('data-size', String(Number(auto) - 1));
    await grip.dblclick();
    await expect(media).not.toHaveAttribute('data-size', /.*/);
    await expect(media).toHaveAttribute('data-span', auto);
    await page.locator('#edit-cancel').click();
  });

  test('a tile moved with the keyboard keeps its place after Done', async ({ page }) => {
    const before = await order(page, 'Media');
    await tile(page, 'Jellyfin').focus();
    await page.keyboard.press('ArrowLeft');
    const moved = await order(page, 'Media');
    expect(moved.indexOf('Jellyfin')).toBe(before.indexOf('Jellyfin') - 1);
    await page.locator('#edit-done').click();
    await expect(page.locator('#editbar')).toBeHidden();
    await page.reload();
    expect(await order(page, 'Media')).toEqual(moved);

    // Put it back.
    await page.locator('#edit').click();
    await tile(page, 'Jellyfin').focus();
    await page.keyboard.press('ArrowRight');
    await page.locator('#edit-done').click();
    await page.reload();
    expect(await order(page, 'Media')).toEqual(before);
  });

  test('a tile dragged with the mouse lands where it is dropped', async ({ page }) => {
    const before = await order(page, 'Media');
    const from = tile(page, 'Radarr');
    const to = tile(page, before[0]);
    await expect(page.locator('html')).toHaveClass(/is-loaded/); // cards have finished rising in
    await group(page, 'Media').scrollIntoViewIfNeeded();
    const a = await from.boundingBox();
    const b = await to.boundingBox();
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
    await page.mouse.down();
    await page.mouse.move(a.x + a.width / 2 + 10, a.y + a.height / 2, { steps: 3 });
    await page.mouse.move(b.x + 5, b.y + b.height / 2, { steps: 8 });
    await page.mouse.up();
    const after = await order(page, 'Media');
    expect(after[0]).toBe('Radarr');
    expect(after.length).toBe(before.length);
    await page.locator('#edit-cancel').click();
    await page.reload();
    expect(await order(page, 'Media')).toEqual(before); // Cancel saved nothing
  });
});
