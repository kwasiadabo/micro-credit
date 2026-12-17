'use strict';

// Sessions, account deactivation, backup encryption and restore tests.
const schema = require('../schema-migration.cjs');

module.exports = {
  up: (queryInterface, Sequelize) => schema.up(queryInterface, Sequelize, 57),
  down: (queryInterface, Sequelize) => schema.down(queryInterface, Sequelize, 57),
};
