'use strict';

// Susu is now a product the company sets up, and every susu account must be on one. Accounts opened without a
// product used a 31-day cycle and one day's commission; they are put on a "Standard susu" product with exactly
// those terms, so nothing changes for them. Nothing is created when there are no such accounts.
module.exports = {
  up: async (queryInterface) => {
    const q = (sql, replacements) => queryInterface.sequelize.query(sql, { replacements });
    const [[{ n }]] = await q("SELECT COUNT(*) AS n FROM Accounts WHERE type = 'SUSU' AND savingsProductId IS NULL");
    if (!n) return;
    let code = 'SUSU-STD';
    for (let i = 2; (await q('SELECT id FROM SavingsProducts WHERE code = ?', [code]))[0].length; i += 1) code = `SUSU-STD${i}`;
    await q(`INSERT INTO SavingsProducts (code, name, kind, ratePct, minBalance, breakPenaltyPct, susuCommissionDays, susuCycleDays, description, active, createdAt, updatedAt)
             VALUES (?, 'Standard susu', 'SUSU', 0, 0, 0, 1, 31, 'Daily contributions over a 31-day cycle; one day''s contribution each cycle is the company''s commission.', 1, SYSDATETIMEOFFSET(), SYSDATETIMEOFFSET())`, [code]);
    const [[{ id }]] = await q('SELECT id FROM SavingsProducts WHERE code = ?', [code]);
    await q("UPDATE Accounts SET savingsProductId = ? WHERE type = 'SUSU' AND savingsProductId IS NULL", [id]);
  },
  down: async () => {},
};
