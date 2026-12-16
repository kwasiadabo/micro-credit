'use strict';

// Idempotency keys: a save sent twice (double click, slow network, retry) is done once and answered the same.
const schema = require('../schema-migration.cjs');

module.exports = {
  up: (queryInterface, Sequelize) => schema.up(queryInterface, Sequelize, 41),
  down: (queryInterface, Sequelize) => schema.down(queryInterface, Sequelize, 41),
};
