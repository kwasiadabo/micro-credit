'use strict';

const schema = require('../schema-migration.cjs');

module.exports = {
  up: (queryInterface, Sequelize) => schema.up(queryInterface, Sequelize, 1),
  down: (queryInterface, Sequelize) => schema.down(queryInterface, Sequelize, 1),
};
