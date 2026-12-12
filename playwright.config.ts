import {defineConfig, devices} from '@playwright/test';

export default defineConfig({
  testDir: './e2e/tests',
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  timeout: 90_000,
  expect: {timeout: 30_000},
  outputDir: `./e2e/results/${process.env.E2E_RUN_ID || 'local'}`,
  reporter: [['list'], ['html', {outputFolder: './e2e/report', open: 'never'}]],
  globalSetup: './e2e/setup.ts',
  use: {
    baseURL: process.env.E2E_BASE_URL || 'https://modulon.local',
    actionTimeout: 30_000,
    navigationTimeout: 60_000,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
    reducedMotion: 'reduce',
  },
  projects: [{name: 'chromium', use: {...devices['Desktop Chrome']}}],
});
