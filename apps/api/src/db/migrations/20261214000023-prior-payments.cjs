'use strict';

// Payments made in the previous system on imported loans, itemised so they show with the loan's repayments.
const schema = require('../schema-migration.cjs');

module.exports = {
  up: (queryInterface, Sequelize) => schema.up(queryInterface, Sequelize, 23),
  down: (queryInterface, Sequelize) => schema.down(queryInterface, Sequelize, 23),
};
