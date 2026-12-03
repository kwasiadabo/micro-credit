'use strict';
/**
 * Base data: company settings, head-office branch, admin user, Ghana public holidays and
 * starter credit products. Idempotent — safe to run more than once.
 */
const argon2 = require('argon2');

// Fixed-date holidays recur every year. Movable feasts (Easter, Eid, Farmers' Day) must be
// confirmed and added each year from the official gazette — 2026/2027 dates are pre-loaded.
const HOLIDAYS = [
  ['2026-01-01', "New Year's Day", true],
  ['2026-01-07', 'Constitution Day', true],
  ['2026-03-06', 'Independence Day', true],
  ['2026-05-01', 'May Day', true],
  ['2026-07-01', 'Republic Day', true],
  ['2026-08-04', "Founders' Day", true],
  ['2026-09-21', 'Kwame Nkrumah Memorial Day', true],
  ['2026-12-25', 'Christmas Day', true],
  ['2026-12-26', 'Boxing Day', true],
  ['2026-03-20', 'Eid al-Fitr', false],
  ['2026-04-03', 'Good Friday', false],
  ['2026-04-06', 'Easter Monday', false],
  ['2026-05-27', 'Eid al-Adha', false],
  ['2026-12-04', "Farmers' Day", false],
  ['2027-03-10', 'Eid al-Fitr', false],
  ['2027-03-26', 'Good Friday', false],
  ['2027-03-29', 'Easter Monday', false],
  ['2027-05-17', 'Eid al-Adha', false],
  ['2027-12-03', "Farmers' Day", false],
];

async function exists(qi, table, where) {
  const keys = Object.keys(where);
  const [rows] = await qi.sequelize.query(`SELECT TOP 1 id FROM [${table}] WHERE ${keys.map((k) => `[${k}] = :${k}`).join(' AND ')}`, { replacements: where });
  return rows[0]?.id;
}

module.exports = {
  async up(qi) {
    const now = new Date();
    const ts = { createdAt: now, updatedAt: now };

    if (!(await exists(qi, 'Settings', { id: 1 }))) {
      await qi.sequelize.query(
        `SET IDENTITY_INSERT [Settings] ON;
         INSERT INTO [Settings] (id, companyName, currency, weekendDays, shiftRule, daysInYear, createdAt, updatedAt)
         VALUES (1, 'First Time Grade Consult Ltd.', 'GHS', '0,6', 'NEXT', 365, SYSUTCDATETIME(), SYSUTCDATETIME());
         SET IDENTITY_INSERT [Settings] OFF;`,
      );
    }

    if (!(await exists(qi, 'Branches', { code: 'HQ' }))) {
      await qi.bulkInsert('Branches', [{ code: 'HQ', name: 'Head Office', address: 'Accra', active: true, ...ts }]);
    }

    const email = (process.env.SEED_ADMIN_EMAIL || 'admin@microcredit.local').toLowerCase();
    if (process.env.NODE_ENV === 'production' && (!process.env.SEED_ADMIN_PASSWORD || process.env.SEED_ADMIN_PASSWORD === 'Admin@12345' || process.env.SEED_ADMIN_PASSWORD.length < 12)) {
      throw new Error('Set a strong SEED_ADMIN_PASSWORD (12+ characters) before seeding production');
    }
    if (!(await exists(qi, 'Users', { email }))) {
      await qi.bulkInsert('Users', [{
        name: 'System Administrator',
        email,
        passwordHash: await argon2.hash(process.env.SEED_ADMIN_PASSWORD || 'Admin@12345'),
        role: 'ADMIN',
        active: true,
        // The setup password sits in the server's settings: in production it must be replaced at first sign-in.
        mustChangePassword: process.env.NODE_ENV === 'production',
        ...ts,
      }]);
    }

    for (const [date, name, recurring] of HOLIDAYS) {
      if (!(await exists(qi, 'Holidays', { date }))) await qi.bulkInsert('Holidays', [{ date, name, recurring, ...ts }]);
    }

    const products = [
      {
        code: 'SME-M', name: 'SME Monthly Loan', description: 'Working-capital loan for small businesses, repaid monthly.',
        minPrincipal: 100000, maxPrincipal: 5000000, minInstalments: 3, maxInstalments: 12, frequencies: 'MONTHLY',
        ratePct: 5, rateBasis: 'PER_MONTH', graceDays: 0, penaltyMode: 'PERCENT_ONCE', penaltyRatePct: 5, penaltyGraceDays: 3,
        defaultDpdThreshold: 30, requireGuarantor: true,
        charges: [
          { code: 'INS', name: 'Credit life insurance', calcType: 'PERCENT', ratePct: 1, amount: 0, timing: 'UPFRONT_DEDUCTED' },
        ],
      },
      {
        code: 'MKT-W', name: 'Market Women Weekly', description: 'Group-style trader loan repaid weekly or bi-weekly.',
        minPrincipal: 50000, maxPrincipal: 1000000, minInstalments: 4, maxInstalments: 26, frequencies: 'WEEKLY,BIWEEKLY',
        ratePct: 20, rateBasis: 'PER_LOAN', graceDays: 0, penaltyMode: 'FIXED_ONCE', penaltyAmount: 1000, penaltyGraceDays: 1,
        defaultDpdThreshold: 14, requireGuarantor: false,
        charges: [{ code: 'ADMIN', name: 'Admin fee', calcType: 'FIXED', amount: 2000, timing: 'CAPITALISED' }],
      },
      {
        code: 'SUSU-D', name: 'Daily Susu Loan', description: 'Short daily-repayment loan for petty traders (business days only).',
        minPrincipal: 20000, maxPrincipal: 300000, minInstalments: 10, maxInstalments: 60, frequencies: 'DAILY',
        ratePct: 15, rateBasis: 'PER_LOAN', graceDays: 0, penaltyMode: 'PERCENT_DAILY', penaltyRatePct: 0.5, penaltyGraceDays: 2, penaltyCapPct: 10,
        defaultDpdThreshold: 7, requireGuarantor: false,
        charges: [{ code: 'COLL', name: 'Collection fee', calcType: 'FIXED', amount: 50, timing: 'PER_INSTALMENT' }],
      },
    ];
    for (const { charges, ...p } of products) {
      if (await exists(qi, 'CreditProducts', { code: p.code })) continue;
      await qi.bulkInsert('CreditProducts', [{
        currency: 'GHS', interestMethod: 'FLAT', allocationOrder: 'PENALTY,CHARGES,INTEREST,PRINCIPAL', active: true,
        penaltyAmount: 0, penaltyRatePct: null, penaltyCapPct: null, ...p, ...ts,
      }]);
      const productId = await exists(qi, 'CreditProducts', { code: p.code });
      await qi.bulkInsert('ProductCharges', charges.map((c) => ({ ...c, productId, active: true, ...ts })));
    }
  },

  async down() {
    // Base data is not removed automatically.
  },
};
