'use strict';

// Expense categories: an expense account can be offered on the Expenses page or not (GlAccounts.expenseCategory).
const schema = require('../schema-migration.cjs');

module.exports = {
  up: (queryInterface, Sequelize) => schema.up(queryInterface, Sequelize, 37),
  down: (queryInterface, Sequelize) => schema.down(queryInterface, Sequelize, 37),
};
