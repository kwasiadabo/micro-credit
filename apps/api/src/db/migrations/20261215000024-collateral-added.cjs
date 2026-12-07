'use strict';

// Cash collateral added to an approved or running loan after its fee & collateral receipt.
const schema = require('../schema-migration.cjs');

module.exports = {
  up: (queryInterface, Sequelize) => schema.up(queryInterface, Sequelize, 24),
  down: (queryInterface, Sequelize) => schema.down(queryInterface, Sequelize, 24),
};
