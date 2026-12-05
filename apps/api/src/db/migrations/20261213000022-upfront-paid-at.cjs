'use strict';

// The time a registration fee and collateral payment was recorded (other payments already keep theirs).
const schema = require('../schema-migration.cjs');

module.exports = {
  up: (queryInterface, Sequelize) => schema.up(queryInterface, Sequelize, 22),
  down: (queryInterface, Sequelize) => schema.down(queryInterface, Sequelize, 22),
};
