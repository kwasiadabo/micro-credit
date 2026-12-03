'use strict';

// Audit log: the device each action came from and, when the user allows it, where it was.
const schema = require('../schema-migration.cjs');

module.exports = {
  up: (queryInterface, Sequelize) => schema.up(queryInterface, Sequelize, 18),
  down: (queryInterface, Sequelize) => schema.down(queryInterface, Sequelize, 18),
};
