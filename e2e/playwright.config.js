// Runs HomeFrost in demo mode with a fresh data folder and drives it in Chromium.
// From this folder: npm ci && npx playwright install chromium && npm test
import { defineConfig, devices } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PORT = Number(process.env.E2E_PORT || 7599);
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'homefrost-e2e-'));
export const ADMIN_PASSWORD = 'e2e-password-123';
export const BASE_URL = `http://127.0.0.1:${PORT}`;

export default defineConfig({
  testDir: './tests',
  fullyParallel: false, // one server with shared settings
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: BASE_URL,
    trace: 'retain-on-failure',
    ...devices['Desktop Chrome'],
  },
  webServer: {
    command: 'node server.js',
    cwd: '..',
    url: `http://127.0.0.1:${PORT}/healthz`,
    reuseExistingServer: false,
    timeout: 30_000,
    env: {
      PORT: String(PORT),
      DEMO: '1',
      DATA_DIR: dataDir,
      ADMIN_PASSWORD,
      HOMEFROST_NO_ICON_FETCH: '1',
    },
  },
});
