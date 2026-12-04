import { test, expect } from '@playwright/test';
import http from 'node:http';
import { BASE_URL } from '../playwright.config.js';
import { collectErrors, saveSettings, signIn, tile } from './helpers.js';

const openTab = async (page, name) => {
  await page.goto('/admin');
  await page.locator(`[role=tab][data-tab="${name}"]`).click();
};

test.describe('status checks and uptime', () => {
  let linkId;
  test.beforeEach(async ({ page }) => {
    await signIn(page);
    // A link to HomeFrost itself, so the check has something real to reach.
    const r = await page.request.post('/api/admin/apps', { data: { title: 'Self', url: `${BASE_URL}/healthz`, group: 'Checks' } });
    linkId = (await r.json()).id;
    await saveSettings(page, { statusChecks: true });
  });
  test.afterEach(async ({ page }) => {
    await page.request.delete(`/api/admin/apps/${encodeURIComponent(linkId)}`);
    await saveSettings(page, { statusChecks: false });
  });

  test('a checked link shows its answer time, and its uptime bar in the admin page', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/');
    await expect.poll(async () => {
      await page.reload();
      return tile(page, 'Self').getAttribute('title');
    }, { timeout: 30_000, intervals: [1000] }).toMatch(/Up · \d+ ms/);

    await page.goto('/admin');
    const row = page.locator('#app-list .row', { hasText: 'Self' });
    await expect(row.locator('.uptime-bar span')).toHaveCount(24);
    await expect(row.locator('.uptime-bar .ok')).toHaveCount(1);
    await expect(row.locator('.uptime-text')).toHaveText('100% · 24 h');
    expect(errors).toEqual([]);
  });
});

test.describe('alerts', () => {
  let hook;
  const received = [];
  test.beforeAll(async () => {
    hook = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', () => { received.push({ path: req.url, auth: req.headers.authorization, body: JSON.parse(body || 'null') });
        // a pretend Telegram Bot API answers like the real one
        if (req.url.startsWith('/bot')) { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(req.url.endsWith('/sendMessage') ? { ok: true, result: {} } : { ok: true, result: [] })); }
        else res.end('ok');
      });
    });
    await new Promise((r) => hook.listen(0, '127.0.0.1', r));
  });
  test.afterAll(() => hook.close());
  test.beforeEach(async ({ page }) => { await signIn(page); });
  test.afterEach(async ({ page }) => { await saveSettings(page, { alerts: { enabled: false, url: '', kind: 'ntfy', clearToken: true } }); });

  test('the form explains each service, sends a test and saves', async ({ page }) => {
    const errors = collectErrors(page);
    const url = `http://127.0.0.1:${hook.address().port}/hook`;
    await openTab(page, 'status');
    const form = page.locator('#alerts-form');
    await expect(form.getByRole('heading', { name: 'Alerts' })).toBeVisible();
    // switched off, the card shows only its heading; switching it on opens it
    await expect(form.locator('select[name=kind]')).toBeHidden();
    await form.locator('input[name=enabled]').check();
    await expect(form.locator('.unsaved-note')).toHaveText('Not saved yet');

    await form.locator('select[name=kind]').selectOption('discord');
    await expect(form.locator('#alerts-token-field')).toBeHidden();
    await form.locator('select[name=kind]').selectOption('webhook');
    await expect(form.locator('#alerts-token-field')).toBeVisible();
    await expect(form.locator('#alerts-token-label')).toHaveText('Bearer token');

    await form.locator('input[name=url]').fill(url);
    await form.locator('input[name=token]').fill('e2e-token');
    await form.locator('#alerts-test').click();
    await expect(page.getByText('Test alert sent')).toBeVisible();
    expect(received.at(-1)).toMatchObject({ path: '/hook', auth: 'Bearer e2e-token', body: { event: 'test', title: 'HomeFrost test alert' } });

    await form.locator('select[name=graceMinutes]').selectOption('5');
    const saved = page.waitForResponse((r) => r.url().endsWith('/api/admin/settings') && r.request().method() === 'PUT');
    await form.getByRole('button', { name: 'Save' }).click();
    expect((await saved).ok()).toBe(true);
    await expect(form.locator('.unsaved-note')).toHaveCount(0);

    await page.reload();
    await expect(page.locator('section[data-tab="status"]')).toBeVisible(); // the tab is kept in the address
    await expect(form.locator('input[name=url]')).toHaveValue(url);
    await expect(form.locator('select[name=graceMinutes]')).toHaveValue('5');
    await expect(form.locator('input[name=enabled]')).toBeChecked();
    await expect(form.locator('input[name=token]')).toHaveValue('');
    await expect(form.locator('input[name=token]')).toHaveAttribute('placeholder', /Saved/);
    expect(errors).toEqual([]);
  });

  test('Telegram: bot token and chat id, and the question switch', async ({ page }) => {
    await openTab(page, 'status');
    const form = page.locator('#alerts-form');
    await form.locator('input[name=enabled]').check();
    await expect(form.locator('#alerts-telegram')).toBeHidden();
    await form.locator('select[name=kind]').selectOption('telegram');
    await expect(form.locator('#alerts-telegram')).toBeVisible();
    await expect(form.locator('#alerts-token-label')).toHaveText('Bot token');
    await expect(form.locator('input[name=url]')).toHaveValue('https://api.telegram.org');
    await form.locator('input[name=url]').fill(`http://127.0.0.1:${hook.address().port}`);
    await form.locator('input[name=token]').fill('123:e2e');
    await form.locator('input[name=chatId]').fill('42');
    await form.locator('#alerts-test').click();
    await expect(page.getByText('Test alert sent')).toBeVisible();
    expect(received.at(-1)).toMatchObject({ path: '/bot123:e2e/sendMessage', body: { chat_id: '42', text: '🔔 HomeFrost test alert\nAlerts work. You will hear from HomeFrost when an app goes down.' } });
    await form.locator('input[name=chatId]').fill('not a chat');
    await form.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText(/chat id is a number/)).toBeVisible();
    await form.locator('select[name=kind]').selectOption('ntfy');
    await expect(form.locator('#alerts-telegram')).toBeHidden();
    await expect(form.locator('input[name=url]')).toHaveValue('');
  });

  test('a test to an address that does not answer says why', async ({ page }) => {
    await openTab(page, 'status');
    const form = page.locator('#alerts-form');
    await form.locator('input[name=enabled]').check();
    await form.locator('select[name=kind]').selectOption('webhook');
    await form.locator('input[name=url]').fill('http://127.0.0.1:9/nothing-here');
    await form.locator('#alerts-test').click();
    await expect(page.getByText(/Not sent: Connection refused/)).toBeVisible();
  });
});
