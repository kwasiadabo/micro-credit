// Run by global-setup after seeding. Most tests pay out a loan and take a payment the same day, before the first
// instalment is due, so the "repayments only once due" rule is off for them; operations.test.js turns it on to test it.
import { sequelize } from '../src/models/index.js';
import { bookSettings } from '../src/modules/accounting/gl.service.js';

const s = await bookSettings();
await s.update({ opsSettings: { ...(s.opsSettings ?? {}), repayments: { onlyWhenDue: false } } });
await sequelize.close();
