'use strict';

// Collateral the customer already had (free savings, or held on the loan being topped up), reused for a new loan.
const schema = require('../schema-migration.cjs');

module.exports = {
  up: (queryInterface, Sequelize) => schema.up(queryInterface, Sequelize, 27),
  down: (queryInterface, Sequelize) => schema.down(queryInterface, Sequelize, 27),
};
