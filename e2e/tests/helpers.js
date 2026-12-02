import { expect } from '@playwright/test';
import { ADMIN_PASSWORD } from '../playwright.config.js';

// Signs the browser context in as the admin (the session cookie is shared with the page).
export async function signIn(page) {
  const r = await page.request.post('/api/login', { data: { password: ADMIN_PASSWORD } });
  expect(r.ok(), await r.text()).toBeTruthy();
}

export async function saveSettings(page, body) {
  const r = await page.request.put('/api/admin/settings', { data: body });
  expect(r.ok(), await r.text()).toBeTruthy();
  return r.json();
}

// Everything the browser tries to open outside HomeFrost (app links, web searches) is recorded and refused,
// so tests never touch the network. Returns the list of URLs, newest last.
export async function trapOutsideNavigation(page) {
  const seen = [];
  const local = new URL(page.context()._options.baseURL || 'http://127.0.0.1').host;
  await page.context().route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.host === local || url.protocol === 'data:' || url.protocol === 'blob:') return route.continue();
    if (route.request().isNavigationRequest()) seen.push(url.href);
    return route.abort();
  });
  return seen;
}

// Page errors and console errors, minus the ones a demo without internet access is expected to log.
export function collectErrors(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const t = m.text();
    if (/Failed to load resource|net::ERR_/.test(t)) return; // icons and outside links that tests refuse
    errors.push(`console: ${t}`);
  });
  return errors;
}

export const tile = (page, name) => page.locator('#groups .tile', { has: page.locator('.name', { hasText: name }) }).first();
