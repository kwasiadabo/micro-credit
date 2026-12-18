'use strict';

// Overages from loan officers' daily accounts: open until accounted for, refunded or kept as income.
const schema = require('../schema-migration.cjs');

module.exports = {
  up: (queryInterface, Sequelize) => schema.up(queryInterface, Sequelize, 63),
  down: (queryInterface, Sequelize) => schema.down(queryInterface, Sequelize, 63),
};
