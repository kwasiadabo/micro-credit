'use strict';

// Investments: a change of the maturity instruction, asked for and approved.
const schema = require('../schema-migration.cjs');

module.exports = {
  up: (queryInterface, Sequelize) => schema.up(queryInterface, Sequelize, 29),
  down: (queryInterface, Sequelize) => schema.down(queryInterface, Sequelize, 29),
};
