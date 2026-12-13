import { defineConfig } from 'vitest/config';
import { BaseSequencer } from 'vitest/node';

// The files share one database. Vitest's own order follows earlier timings, so it varies from run to run; a fixed order
// (accounting first) has the books open for everything after it, and every posting is checked against the ledger.
class ByName extends BaseSequencer {
  async sort(files) {
    const first = (f) => (f.moduleId.endsWith('/accounting.test.js') ? 0 : 1);
    return [...files].sort((a, b) => first(a) - first(b) || a.moduleId.localeCompare(b.moduleId));
  }
}

export default defineConfig({
  test: {
    globalSetup: './tests/global-setup.js',
    fileParallelism: false,
    sequence: { sequencer: ByName },
    testTimeout: 60_000,
    hookTimeout: 120_000,
    env: { NODE_ENV: 'test', MOMO_MODE: 'mock', SMS_PROVIDER: 'log', SOFTWARE_SUPPORT_FEE: '0' }, // suites that test the fee switch it on
  },
});
