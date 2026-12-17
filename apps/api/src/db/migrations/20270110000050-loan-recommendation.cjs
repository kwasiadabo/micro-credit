'use strict';

// The loan officer's recommendation on a loan application.
const schema = require('../schema-migration.cjs');

module.exports = {
  up: (queryInterface, Sequelize) => schema.up(queryInterface, Sequelize, 50),
  down: (queryInterface, Sequelize) => schema.down(queryInterface, Sequelize, 50),
};
