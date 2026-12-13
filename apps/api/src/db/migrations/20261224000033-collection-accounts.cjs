'use strict';

// Daily accounts: what each loan officer handed over for a day, against what was recorded.
const schema = require('../schema-migration.cjs');

module.exports = {
  up: (queryInterface, Sequelize) => schema.up(queryInterface, Sequelize, 33),
  down: (queryInterface, Sequelize) => schema.down(queryInterface, Sequelize, 33),
};
