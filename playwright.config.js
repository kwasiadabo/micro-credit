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
    // Field roles must share their location: give the browser a position in Accra.
    geolocation: { latitude: 5.603717, longitude: -0.186964, accuracy: 20 },
    permissions: ['geolocation'],
    // API calls made directly by the tests (the `request` fixture) carry a recent position too.
    extraHTTPHeaders: { 'X-Client-Location': '5.603717,-0.186964,20,0' },
    // A fake camera so customer-photo capture can be tested without real hardware.
    launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] },
  },
});
