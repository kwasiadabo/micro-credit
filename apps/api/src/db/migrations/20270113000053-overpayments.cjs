'use strict';

// Overpayments held until refunded or moved to savings.
const schema = require('../schema-migration.cjs');

module.exports = {
  up: (queryInterface, Sequelize) => schema.up(queryInterface, Sequelize, 53),
  down: (queryInterface, Sequelize) => schema.down(queryInterface, Sequelize, 53),
};
