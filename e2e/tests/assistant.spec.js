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
    await expect(reply.locator('.chat-step')).toHaveText(/Checked the apps/);
    // a live card of the apps, the time it took, and what to ask next
    await expect(reply.locator('.chat-apps')).toContainText(/of \d+ apps are up/);
    await expect(reply.locator('.chat-apps-row', { hasText: 'Zigbee2MQTT' })).toBeVisible();
    await expect(reply.locator('.chat-worked')).toHaveText(/^Worked for [\d.,]+ s$/);
    await expect(chat.locator('.chat-follow .chat-chip').first()).toBeVisible();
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

  test('a change waits for approval: the button runs it, Not now leaves it; only admins can ask', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/');
    await page.locator('#ask').click();
    const chat = page.locator('#chat');
    // signed out: it can only look
    await chat.locator('.chat-input').fill('pause the ad blocker');
    await page.keyboard.press('Enter');
    await expect(chat.locator('.chat-msg.bot').last()).toContainText('Sign in as an admin');
    await expect(chat.locator('.chat-action')).toHaveCount(0);

    await signIn(page);
    await page.goto('/');
    await page.locator('#ask').click();
    await chat.getByRole('button', { name: 'New chat' }).click();
    await chat.locator('.chat-input').fill('pause the ad blocker for 5 min');
    await page.keyboard.press('Enter');
    const card = chat.locator('.chat-action').last();
    await expect(card).toHaveClass(/is-pending/);
    await expect(card.locator('.chat-action-title')).toHaveText(/^Pause .* for 5 minutes\?$/);
    await card.getByRole('button', { name: 'Pause', exact: true }).click();
    await expect(card).toHaveClass(/is-done/);
    await expect(card.locator('.chat-action-title')).toHaveText(/^Pause .* for 5 minutes$/);
    await expect(card).toContainText('Demo mode');
    await expect(chat.locator('.chat-msg.bot').last().locator('.chat-text')).toHaveText('Taken care of.');
    await expect(chat.locator('.chat-msg.bot').last().locator('.chat-wcard')).toBeVisible(); // the widget it paused, live

    await chat.locator('.chat-input').fill('resume it');
    await page.keyboard.press('Enter');
    const second = chat.locator('.chat-action').last();
    await expect(second).toHaveClass(/is-pending/);
    await second.getByRole('button', { name: 'Not now' }).click();
    await expect(second).toHaveClass(/is-declined/);
    await expect(chat.locator('.chat-msg.bot').last()).toContainText('left it as it is');
    expect(errors).toEqual([]);
  });

  test('what is playing: the live widget card shows in the answer; copy and ask again', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/');
    await expect(page.locator('.tile').first()).toBeVisible();
    await page.locator('#ask').click();
    const chat = page.locator('#chat');
    await chat.locator('.chat-input').fill('what is playing right now?');
    await page.keyboard.press('Enter');
    const reply = chat.locator('.chat-msg.bot').last();
    await expect(reply.locator('.chat-wcard')).toBeVisible();
    await expect(reply.locator('.chat-wcard .w-body')).not.toBeEmpty();
    await expect(reply.locator('.chat-thinking')).toHaveCount(0);
    await expect(reply.getByRole('button', { name: 'Ask again' })).toBeVisible();
    await reply.getByRole('button', { name: 'Ask again' }).click();
    await expect(chat.locator('.chat-msg.me')).toHaveCount(1);
    await expect(chat.locator('.chat-msg.bot').last().locator('.chat-wcard')).toBeVisible();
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

  test('/ commands, @ names and the model menu', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/');
    await expect(page.locator('.tile').first()).toBeVisible();
    await page.locator('#ask').click();
    const chat = page.locator('#chat');
    const input = chat.locator('.chat-input');
    const menu = chat.locator('.chat-menu');
    await input.pressSequentially('/');
    await expect(menu).toBeVisible();
    await expect(menu.locator('.chat-menu-title', { hasText: '/status' })).toBeVisible();
    await expect(menu.locator('.chat-menu-title', { hasText: '/pause' })).toHaveCount(0); // signed out: no changes
    await input.pressSequentially('he');
    await expect(menu.locator('.chat-menu-item')).toHaveCount(1);
    await page.keyboard.press('Enter');
    await expect(chat.locator('.chat-msg.bot').last()).toContainText('Commands:');
    await expect(chat.locator('.chat-msg.bot').last()).toContainText('/downloads');

    // the model menu: the pick goes along with the question
    const pick = chat.locator('.chat-model');
    await expect(pick.locator('option')).toHaveText(['demo-large', 'demo-small']);
    await pick.selectOption('demo-small');
    const sent = page.waitForRequest((r) => r.url().endsWith('/api/assistant'));
    await input.fill('/downloads');
    await page.keyboard.press('Enter');
    expect((await sent).postDataJSON()).toMatchObject({ model: 'demo-small' });
    await expect(chat.locator('.chat-msg.me').last()).toHaveText('What is downloading right now?');
    await expect(chat.locator('.chat-msg.bot').last().locator('.chat-step').first()).toBeVisible();
    // the help answer stays on screen but is not sent to the model
    expect((await sent).postDataJSON().messages.some((m) => m.content.includes('Commands:'))).toBe(false);

    await input.pressSequentially('is @son');
    await expect(menu.locator('.chat-menu-title').first()).toHaveText('Sonarr');
    await page.keyboard.press('Tab');
    await expect(input).toHaveValue('is @Sonarr ');
    await expect(menu).toBeHidden();
    await page.reload();
    await page.locator('#ask').click();
    await expect(page.locator('#chat .chat-model')).toHaveValue('demo-small'); // remembered on this device
    expect(errors).toEqual([]);
  });

  test('signed in, /pause asks for what to pause first', async ({ page }) => {
    await signIn(page);
    await page.goto('/');
    await page.locator('#ask').click();
    const input = page.locator('#chat .chat-input');
    await input.pressSequentially('/pa');
    await expect(page.locator('#chat .chat-menu-title').first()).toHaveText(/^\/pause /);
    await page.keyboard.press('Enter');
    await expect(input).toHaveValue('/pause ');
    await input.pressSequentially('pi-hole 10');
    await page.keyboard.press('Enter');
    await expect(page.locator('#chat .chat-msg.me').last()).toHaveText('Pause pi-hole for 10 minutes');
    await expect(page.locator('#chat .chat-action')).toBeVisible(); // the demo assistant asks for approval
  });

  test('rules: "tell me when" asks for approval with the exact rule; /rules lists them; the admin page has the list', async ({ page }) => {
    const errors = collectErrors(page);
    await signIn(page);
    await page.goto('/');
    await page.locator('#ask').click();
    const input = page.locator('#chat .chat-input');
    await input.fill('/rule the queue is long');
    await page.keyboard.press('Enter');
    await expect(page.locator('#chat .chat-msg.me').last()).toHaveText('Tell me when the queue is long');
    const card = page.locator('#chat .chat-action').last();
    await expect(card.locator('.chat-action-title')).toContainText('Add a rule:');
    await expect(card.locator('.chat-action-detail')).toContainText('badge above');
    await card.getByRole('button', { name: 'Set up' }).click();
    await expect(card).toContainText('demo mode');
    await expect(page.locator('#chat .chat-msg.bot').last()).toContainText('you\'d get a message');
    await expect(page.locator('#chat .chat-thinking')).toHaveCount(0); // finished writing: a new question is taken
    await input.fill('/rules');
    await page.keyboard.press('Enter');
    await expect(page.locator('#chat .chat-msg.bot').last()).toContainText('no rules yet'); // demo mode saved nothing
    await page.goto('/admin#status');
    await expect(page.locator('#rules-list')).toContainText('No rules yet.');
    expect(errors).toEqual([]);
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
