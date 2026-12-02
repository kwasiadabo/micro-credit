import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globalSetup: './tests/global-setup.js',
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 120_000,
    env: { NODE_ENV: 'test', MOMO_MODE: 'mock', SMS_PROVIDER: 'log', SOFTWARE_SUPPORT_FEE: '0' }, // suites that test the fee switch it on
  },
});
