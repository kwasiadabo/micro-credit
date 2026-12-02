'use strict';

// Accounting phase 2: fixed assets, budgets, employees and payroll, suppliers, bills and supplier payments,
// and the finance settings (tax rates, payroll statutory rates, prudential minimums).
const schema = require('../schema-migration.cjs');

module.exports = {
  up: (queryInterface, Sequelize) => schema.up(queryInterface, Sequelize, 11),
  down: (queryInterface, Sequelize) => schema.down(queryInterface, Sequelize, 11),
};
