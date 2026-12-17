'use strict';

// Four eyes on reversals, restructures and write-offs: asked by one person, approved and done by another.
const schema = require('../schema-migration.cjs');

module.exports = {
  up: (queryInterface, Sequelize) => schema.up(queryInterface, Sequelize, 42),
  down: (queryInterface, Sequelize) => schema.down(queryInterface, Sequelize, 42),
};
