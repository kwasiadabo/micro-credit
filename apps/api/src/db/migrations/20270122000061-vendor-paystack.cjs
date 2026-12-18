'use strict';

// Paying the software vendor through Paystack.
const schema = require('../schema-migration.cjs');

module.exports = {
  up: (queryInterface, Sequelize) => schema.up(queryInterface, Sequelize, 61),
  down: (queryInterface, Sequelize) => schema.down(queryInterface, Sequelize, 61),
};
