// Run end-of-day processing manually: npm run eod [-- 2026-11-28]
import { sequelize } from '../src/models/index.js';
import { runEod } from '../src/modules/eod/eod.service.js';
const asOf = process.argv[2];
const run = await runEod(asOf ? { asOf } : {});
console.log(JSON.stringify(run.get({ plain: true }), null, 2));
await sequelize.close();
