'use strict';

// Secure disposal: customers anonymised after the retention period.
const schema = require('../schema-migration.cjs');

module.exports = {
  up: (queryInterface, Sequelize) => schema.up(queryInterface, Sequelize, 49),
  down: (queryInterface, Sequelize) => schema.down(queryInterface, Sequelize, 49),
};
