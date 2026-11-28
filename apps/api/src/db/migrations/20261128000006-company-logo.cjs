'use strict';

// Uploadable company logo in settings.
const schema = require('../schema-migration.cjs');

module.exports = {
  up: (queryInterface, Sequelize) => schema.up(queryInterface, Sequelize, 6),
  down: (queryInterface, Sequelize) => schema.down(queryInterface, Sequelize, 6),
};
