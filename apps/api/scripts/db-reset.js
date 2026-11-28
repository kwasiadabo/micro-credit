// Drops all tables, re-runs migrations and seeders. Refuses to run in production.
import { execSync } from 'node:child_process';
if (process.env.NODE_ENV === 'production') throw new Error('db:reset is disabled in production');
const run = (cmd) => execSync(cmd, { stdio: 'inherit', env: process.env });
run('node scripts/drop-all.cjs');
run('npx sequelize-cli db:migrate');
run('npx sequelize-cli db:seed:all');
