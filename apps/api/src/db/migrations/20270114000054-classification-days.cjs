'use strict';

// Loan classification bands (first day past due of each class) as an accounting setting.
const schema = require('../schema-migration.cjs');

module.exports = {
  up: (queryInterface, Sequelize) => schema.up(queryInterface, Sequelize, 54),
  down: (queryInterface, Sequelize) => schema.down(queryInterface, Sequelize, 54),
};
