'use strict';

// Data import from the previous system: the old reference on customers and loans, and when a loan was brought over.
const schema = require('../schema-migration.cjs');

module.exports = {
  up: (queryInterface, Sequelize) => schema.up(queryInterface, Sequelize, 12),
  down: (queryInterface, Sequelize) => schema.down(queryInterface, Sequelize, 12),
};
