'use strict';

// The yearly SikaDesk plan: 12 months for the price of 10.
const schema = require('../schema-migration.cjs');

module.exports = {
  up: (queryInterface, Sequelize) => schema.up(queryInterface, Sequelize, 59),
  down: (queryInterface, Sequelize) => schema.down(queryInterface, Sequelize, 59),
};
