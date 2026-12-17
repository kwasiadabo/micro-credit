'use strict';

// Transaction monitoring alerts.
const schema = require('../schema-migration.cjs');

module.exports = {
  up: (queryInterface, Sequelize) => schema.up(queryInterface, Sequelize, 48),
  down: (queryInterface, Sequelize) => schema.down(queryInterface, Sequelize, 48),
};
