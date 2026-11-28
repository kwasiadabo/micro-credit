'use strict';

// Grace period in days, weeks or months on products and loans (existing rows default to days).
const schema = require('../schema-migration.cjs');

module.exports = {
  up: (queryInterface, Sequelize) => schema.up(queryInterface, Sequelize, 5),
  down: (queryInterface, Sequelize) => schema.down(queryInterface, Sequelize, 5),
};
