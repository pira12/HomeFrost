import { test, expect } from '@playwright/test';
import { collectErrors, saveSettings, signIn } from './helpers.js';

test.describe('how Butler addresses you', () => {
  test('picked under Dashboard → General; the dashboard and the chat greet you with it', async ({ page }) => {
    const errors = collectErrors(page);
    await signIn(page);
    await page.goto('/admin#dashboard');
    const look = page.locator('#look-form');
    await look.getByRole('radio', { name: 'Something else' }).check();
    const own = look.getByRole('textbox', { name: 'How Butler should address you' });
    await expect(own).toBeVisible();
    await own.fill('Master James');
    await look.getByRole('button', { name: 'Save' }).click();
    await expect.poll(async () => (await (await page.request.get('/api/admin/state')).json()).settings.address).toBe('Master James');

    await page.goto('/');
    await expect(page.locator('#hello')).toHaveText(/^Good (night|morning|afternoon|evening), Master James$/);
    await page.locator('#ask').click();
    await expect(page.locator('#chat .chat-greet')).toHaveText(/, Master James\. How may I help\?$/);

    await saveSettings(page, { address: 'sir' });
    await page.goto('/admin#dashboard');
    await expect(look.getByRole('radio', { name: 'Sir' })).toBeChecked();
    await expect(own).toBeHidden();
    await saveSettings(page, { address: '' });
    await page.goto('/');
    await expect(page.locator('#hello')).toHaveText(/^Good (night|morning|afternoon|evening)$/);
    expect(errors).toEqual([]);
  });
});
