import { test, expect } from '@playwright/test';
import { collectErrors, saveSettings, signIn } from './helpers.js';

// Demo mode has a scripted assistant (no model server), so the chat itself can be tried and tested.
test.describe('assistant', () => {
  test('the ✦ button opens the chat; a suggested question gets an answer from the real apps', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/');
    await expect(page.locator('.tile').first()).toBeVisible();
    await page.locator('#ask').click();
    const chat = page.locator('#chat');
    await expect(chat).toBeVisible();
    await expect(chat.locator('.chat-input')).toBeFocused();
    await chat.getByRole('button', { name: 'Is anything down?' }).click();
    await expect(chat.locator('.chat-msg.me')).toHaveText('Is anything down?');
    const reply = chat.locator('.chat-msg.bot').last();
    await expect(reply.locator('.chat-tool')).toHaveText('Checked the apps');
    await expect(reply).toContainText('apps need a look');
    await expect(reply).toContainText('Zigbee2MQTT');
    await expect(reply.locator('strong').first()).toBeVisible(); // Markdown is drawn, not shown as asterisks
    // kept for the tab: a reload shows the conversation again
    await page.reload();
    await page.locator('#ask').click();
    await expect(page.locator('#chat .chat-msg')).toHaveCount(2);
    await page.locator('#chat').getByRole('button', { name: 'New chat' }).click();
    await expect(page.locator('#chat .chat-msg')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.locator('#chat')).toBeHidden();
    expect(errors).toEqual([]);
  });

  test('Ctrl+K: a typed question goes to the assistant', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('.tile').first()).toBeVisible();
    await page.keyboard.press('Control+k');
    await page.keyboard.type('what about my widgets');
    await page.locator('.pal-title', { hasText: 'Ask “what about my widgets”' }).click();
    await expect(page.locator('#chat .chat-msg.me')).toHaveText('what about my widgets');
    await expect(page.locator('#chat .chat-msg.bot').last()).toContainText('widgets on the dashboard');
  });

  test('admin: the settings card saves, and keeps the key out of the page', async ({ page }) => {
    await signIn(page);
    await page.goto('/admin#dashboard');
    const form = page.locator('#assistant-form');
    await expect(form).toBeVisible();
    await form.locator('input[name=enabled]').check(); // a card that is off shows only its heading
    await form.locator('select[name=provider]').selectOption('anthropic');
    await expect(form.locator('input[name=model]')).toHaveAttribute('placeholder', 'claude-opus-5-5');
    await form.locator('input[name=apiKey]').fill('sk-ant-test-key');
    await form.getByRole('button', { name: 'Save' }).click();
    await expect(form.locator('input[name=apiKey]')).toHaveAttribute('placeholder', /Saved/);
    const state = await (await page.request.get('/api/admin/state')).json();
    expect(state.settings.assistant).toMatchObject({ enabled: true, provider: 'anthropic', apiKeySet: true });
    expect(JSON.stringify(state)).not.toContain('sk-ant-test-key');
    await saveSettings(page, { assistant: { enabled: false, provider: 'openai', clearApiKey: true } });
  });
});
