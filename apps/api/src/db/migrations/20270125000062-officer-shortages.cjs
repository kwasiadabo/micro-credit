'use strict';

// Shortages from loan officers' daily accounts, and what is paid back.
const schema = require('../schema-migration.cjs');

module.exports = {
  up: (queryInterface, Sequelize) => schema.up(queryInterface, Sequelize, 62),
  down: (queryInterface, Sequelize) => schema.down(queryInterface, Sequelize, 62),
};
