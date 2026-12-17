'use strict';

// Audit log hash chain (tamper evidence).
const schema = require('../schema-migration.cjs');

module.exports = {
  up: (queryInterface, Sequelize) => schema.up(queryInterface, Sequelize, 56),
  down: (queryInterface, Sequelize) => schema.down(queryInterface, Sequelize, 56),
};
