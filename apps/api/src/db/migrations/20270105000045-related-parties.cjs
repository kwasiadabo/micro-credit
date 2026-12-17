'use strict';

// Related parties: staff, directors, shareholders and their relatives.
const schema = require('../schema-migration.cjs');

module.exports = {
  up: (queryInterface, Sequelize) => schema.up(queryInterface, Sequelize, 45),
  down: (queryInterface, Sequelize) => schema.down(queryInterface, Sequelize, 45),
};
