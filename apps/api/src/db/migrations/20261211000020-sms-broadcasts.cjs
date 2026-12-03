'use strict';

// Broadcast text messages to customers and staff.
const schema = require('../schema-migration.cjs');

module.exports = {
  up: (queryInterface, Sequelize) => schema.up(queryInterface, Sequelize, 20),
  down: (queryInterface, Sequelize) => schema.down(queryInterface, Sequelize, 20),
};
