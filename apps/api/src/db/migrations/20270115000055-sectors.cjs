'use strict';

// Business sector of customers and loans, for the sector concentration report.
const schema = require('../schema-migration.cjs');

module.exports = {
  up: (queryInterface, Sequelize) => schema.up(queryInterface, Sequelize, 55),
  down: (queryInterface, Sequelize) => schema.down(queryInterface, Sequelize, 55),
};
