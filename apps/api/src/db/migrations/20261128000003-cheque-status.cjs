'use strict';

// Cheque clearing / cancellation tracking; a loan may now have several cheques (cancelled + replacement).
const schema = require('../schema-migration.cjs');

module.exports = {
  up: (queryInterface, Sequelize) => schema.up(queryInterface, Sequelize, 3),
  async down(queryInterface, Sequelize) {
    // Version 2 allowed one cheque per loan; refuse rather than silently delete cheque history.
    const [rows] = await queryInterface.sequelize.query('SELECT TOP 1 loanId FROM DisbursementCheques GROUP BY loanId HAVING COUNT(*) > 1');
    if (rows.length) throw new Error('Cannot roll back: some loans have replacement cheques, which the previous schema cannot hold.');
    return schema.down(queryInterface, Sequelize, 3);
  },
};
