'use strict';

// "Ask FTG" analytics assistant: saved conversations and per-question usage (cost and limits).
const schema = require('../schema-migration.cjs');

module.exports = {
  up: (queryInterface, Sequelize) => schema.up(queryInterface, Sequelize, 7),
  down: (queryInterface, Sequelize) => schema.down(queryInterface, Sequelize, 7),
};
