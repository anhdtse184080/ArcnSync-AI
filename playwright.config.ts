import { defineConfig, devices } from '@playwright/test';
import dotenv from 'dotenv';
import path from 'node:path';

dotenv.config({ path: path.resolve(process.cwd(), 'e2e/.env.e2e') });

const baseURL = process.env.E2E_BASE_URL ?? 'http://localhost:5173';
const manualOnly = process.env.E2E_MANUAL === '1';
const destructiveOnly = process.env.E2E_DESTRUCTIVE === '1';

export default defineConfig({
  testDir: './e2e/specs',
  fullyParallel: false,
  workers: 1,
  retries: 1,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [['html', { open: 'never' }], ['list']],
  globalSetup: './e2e/support/global-setup.ts',
  use: {
    baseURL,
    navigationTimeout: 30_000,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'node ./e2e/support/port-preflight.mjs && npm run dev -- --port 5173 --strictPort',
    url: baseURL,
    reuseExistingServer: false,
    timeout: 30_000,
  },
  grep: manualOnly ? /@manual/ : undefined,
  grepInvert: manualOnly || destructiveOnly ? undefined : /@manual|@destructive/,
});
