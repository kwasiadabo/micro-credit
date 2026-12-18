'use strict';

// Vendor bills: paid once the vendor confirms its receipt number.
const schema = require('../schema-migration.cjs');

module.exports = {
  up: (queryInterface, Sequelize) => schema.up(queryInterface, Sequelize, 58),
  down: (queryInterface, Sequelize) => schema.down(queryInterface, Sequelize, 58),
};
