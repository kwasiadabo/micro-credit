'use strict';

// The "Daily Susu Loan" credit product (code SUSU-D, from the first setup) is withdrawn while susu is reworked.
// Never used: deleted with its charges. Used by any loan or group loan: switched off instead, so no new loan can
// be made on it while the loans already on it keep their history.
module.exports = {
  up: async (queryInterface) => {
    const q = (sql, replacements) => queryInterface.sequelize.query(sql, { replacements });
    const [rows] = await q("SELECT id FROM CreditProducts WHERE code = 'SUSU-D'");
    if (!rows.length) return;
    const { id } = rows[0];
    const [[{ used }]] = await q('SELECT (SELECT COUNT(*) FROM Loans WHERE productId = ?) + (SELECT COUNT(*) FROM GroupLoans WHERE productId = ?) AS used', [id, id]);
    if (used) {
      await q('UPDATE CreditProducts SET active = 0, updatedAt = SYSDATETIMEOFFSET() WHERE id = ?', [id]);
      return;
    }
    await q('DELETE FROM ProductCharges WHERE productId = ?', [id]);
    await q('DELETE FROM CreditProducts WHERE id = ?', [id]);
  },
  down: async () => {},
};
