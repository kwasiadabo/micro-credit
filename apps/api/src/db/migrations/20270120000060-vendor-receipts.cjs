'use strict';

// Receipt numbers for paying the software vendor, issued by the system each month.
const schema = require('../schema-migration.cjs');

module.exports = {
  up: (queryInterface, Sequelize) => schema.up(queryInterface, Sequelize, 60),
  down: (queryInterface, Sequelize) => schema.down(queryInterface, Sequelize, 60),
};
