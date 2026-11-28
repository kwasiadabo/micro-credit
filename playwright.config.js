import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  workers: 1,
  use: {
    baseURL: process.env.E2E_BASE_URL || 'http://localhost:5174',
    channel: process.env.PW_CHANNEL || 'chrome',
    screenshot: 'only-on-failure',
    viewport: { width: 1400, height: 900 },
    // A fake camera so customer-photo capture can be tested without real hardware.
    launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] },
  },
});
