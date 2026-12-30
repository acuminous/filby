import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: '.',
  testMatch: 'features.spec.ts',
  outputDir: '../../test-results',
  globalSetup: './servers.ts',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: process.env.CI ? [['line'], ['github']] : 'line',
  timeout: 30000,
  use: {
    locale: 'en-GB',
    timezoneId: 'Europe/London',
    viewport: { width: 1280, height: 720 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'webkit', use: devices['Desktop Safari'] },
    { name: 'chromium', use: devices['Desktop Chrome'] },
  ],
});
