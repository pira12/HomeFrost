import { test, expect } from '@playwright/test';
import { saveSettings, signIn, tile } from './helpers.js';

const group = (page, name) => page.locator('#groups > .group', { has: page.locator(`.grid[data-group="${name}"]`) });
const groupOrder = (page) => page.locator('#groups > .group .grid').evaluateAll((gs) => gs.map((g) => g.dataset.group));

test.describe('folders and group placement', () => {
  test.beforeEach(async ({ page }) => {
    await signIn(page);
    await page.goto('/');
    await expect(tile(page, 'Plex')).toBeVisible();
  });
  test.afterEach(async ({ page }) => { await saveSettings(page, { groupFolders: [], groupOrder: [] }); });

  test('"Make folder" shows the folder at once; Cancel undoes it, Done keeps it', async ({ page }) => {
    await page.locator('#edit').click();
    const tools = group(page, 'Tools');
    await tools.locator('.group-fold').click();
    await expect(tools).toHaveClass(/is-folder/); // straight away, while still editing
    await expect(tools.locator('.group-fold')).toHaveAttribute('aria-pressed', 'true');

    await page.locator('#edit-cancel').click();
    await expect(page.locator('.folder-tile', { hasText: 'Tools' })).toHaveCount(0);
    await expect(tile(page, 'Vaultwarden')).toBeVisible();

    await page.locator('#edit').click();
    await tools.locator('.group-fold').click();
    await page.locator('#edit-done').click();
    const folder = page.locator('.folder-tile', { hasText: 'Tools' });
    await expect(folder).toBeVisible();
    await expect(tile(page, 'Vaultwarden')).toBeHidden();
    await page.reload();
    await expect(folder).toBeVisible();
  });

  test('a folder sits in its own group\'s place', async ({ page }) => {
    await saveSettings(page, { groupFolders: ['Network'] });
    await page.reload();
    // in page order, the Network folder comes right after the (hidden) Network group, before Tools
    const order = await page.locator('#groups > *').evaluateAll((ns) => ns.map((n) => n.dataset.folder ? `folder:${n.dataset.folder}` : n.querySelector('.grid')?.dataset.group || n.className));
    const at = order.indexOf('folder:Network');
    expect(order[at - 1]).toBe('Network');
    expect(order[at + 1]).toBe('Tools');
    await expect(page.locator('.folder-tile', { hasText: 'Network' }).locator('.folder-icons.four .app-icon')).toHaveCount(2);
  });

  test('groups move by their handle with the keyboard, and keep the order after Done', async ({ page }) => {
    const before = await groupOrder(page);
    await page.locator('#edit').click();
    await group(page, 'Tools').locator('.group-handle').focus();
    await page.keyboard.press('Home');
    await expect.poll(() => groupOrder(page)).toEqual(['Tools', ...before.filter((g) => g !== 'Tools')]);
    await page.locator('#edit-done').click();
    await page.reload();
    expect((await groupOrder(page))[0]).toBe('Tools');
  });

  test('a group dragged by its handle lands where it is dropped; tiles still drag on their own', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1600 });
    await page.locator('#edit').click();
    const before = await groupOrder(page);
    const [firstName, secondName] = before;
    await group(page, firstName).scrollIntoViewIfNeeded();
    const a = await group(page, secondName).locator('.group-handle').boundingBox();
    const b = await group(page, firstName).boundingBox();
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
    await page.mouse.down();
    await page.mouse.move(a.x + 20, a.y + 10, { steps: 3 });
    await page.mouse.move(b.x + 10, b.y + 10, { steps: 10 });
    await page.mouse.up();
    expect((await groupOrder(page)).slice(0, 2)).toEqual([secondName, firstName]);
    // dragging a group never pulled a tile out of it
    expect(await group(page, secondName).locator('.tile').count()).toBeGreaterThan(0);
    await page.locator('#edit-cancel').click();
    await expect.poll(() => groupOrder(page)).toEqual(before); // Cancel: nothing saved
  });

  test('bookmark groups (which sit on the page grid too) drag with the mouse', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1600 });
    await page.locator('#edit').click();
    const names = () => page.locator('#bookmarks .bm-title').allTextContents();
    expect(await names()).toEqual(['Daily', 'Docs']);
    const docs = page.locator('.bm-group', { hasText: 'Docs' });
    const daily = page.locator('.bm-group', { hasText: 'Daily' });
    await daily.scrollIntoViewIfNeeded();
    const a = await docs.boundingBox();
    const b = await daily.boundingBox();
    await page.mouse.move(a.x + 40, a.y + 20);
    await page.mouse.down();
    await page.mouse.move(a.x + 60, a.y + 30, { steps: 3 });
    await page.mouse.move(b.x + 10, b.y + 10, { steps: 10 });
    await page.mouse.up();
    expect(await names()).toEqual(['Docs', 'Daily']);
    await page.locator('#edit-cancel').click();
  });
});
