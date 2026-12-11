'use strict';

// Sikaba chat history: every question and answer, readable by administrators.
const schema = require('../schema-migration.cjs');

module.exports = {
  up: (queryInterface, Sequelize) => schema.up(queryInterface, Sequelize, 32),
  down: (queryInterface, Sequelize) => schema.down(queryInterface, Sequelize, 32),
};
