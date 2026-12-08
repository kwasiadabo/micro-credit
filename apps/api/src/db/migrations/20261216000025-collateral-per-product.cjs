'use strict';

// Cash collateral is now required by the credit product alone: a collateral % above 0 requires it, 0 means none.
// The company switch (Settings.enforceCollateral) is no longer used. So that nothing changes on the day this
// goes live, if the switch was off, products and unpaid applications that carried a % are set to 0%.
module.exports = {
  up: async (queryInterface) => {
    const q = (sql) => queryInterface.sequelize.query(sql);
    const [rows] = await q('SELECT TOP 1 enforceCollateral FROM Settings ORDER BY id');
    const enforced = rows.length > 0 && (rows[0].enforceCollateral === true || rows[0].enforceCollateral === 1);
    if (enforced) return;
    await q('UPDATE CreditProducts SET collateralPct = 0 WHERE collateralPct <> 0');
    await q(`UPDATE Loans SET terms = JSON_MODIFY(terms, '$.collateralPct', '0')
             WHERE upfrontPaidDate IS NULL AND status IN ('PENDING', 'APPROVED') AND terms IS NOT NULL AND ISJSON(terms) = 1`);
  },
  down: async () => {},
};
