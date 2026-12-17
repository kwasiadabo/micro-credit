'use strict';

// Product versions with effective dates; the version each loan was applied under.
const schema = require('../schema-migration.cjs');

module.exports = {
  up: (queryInterface, Sequelize) => schema.up(queryInterface, Sequelize, 52),
  down: (queryInterface, Sequelize) => schema.down(queryInterface, Sequelize, 52),
};
