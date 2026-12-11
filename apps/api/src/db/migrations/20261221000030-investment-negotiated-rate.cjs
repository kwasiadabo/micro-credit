'use strict';

// Investments: rates agreed with the investor (standard rate and reason kept); a product ceiling.
const schema = require('../schema-migration.cjs');

module.exports = {
  up: (queryInterface, Sequelize) => schema.up(queryInterface, Sequelize, 30),
  down: (queryInterface, Sequelize) => schema.down(queryInterface, Sequelize, 30),
};
