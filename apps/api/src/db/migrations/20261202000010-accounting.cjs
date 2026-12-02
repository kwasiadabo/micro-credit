'use strict';

// Accounting: chart of accounts, journals and journal lines (general ledger), cash counts, bank statement
// lines for reconciliation, and the book-keeping settings (books opened / closed dates, provision rates).
const schema = require('../schema-migration.cjs');

module.exports = {
  up: (queryInterface, Sequelize) => schema.up(queryInterface, Sequelize, 10),
  down: (queryInterface, Sequelize) => schema.down(queryInterface, Sequelize, 10),
};
