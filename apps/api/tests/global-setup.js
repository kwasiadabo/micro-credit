import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/** Rebuild the test database from scratch: drop all tables, migrate, seed. */
export default function setup() {
  const env = { ...process.env, NODE_ENV: 'test' };
  const cwd = fileURLToPath(new URL('..', import.meta.url));
  const run = (cmd) => execSync(cmd, { stdio: 'pipe', env, cwd });
  run('node scripts/drop-all.cjs');
  run('npx sequelize-cli db:migrate');
  run('npx sequelize-cli db:seed:all');
  run('node tests/test-settings.js');
}
