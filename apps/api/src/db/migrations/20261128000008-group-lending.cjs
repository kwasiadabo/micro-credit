'use strict';

// Group lending: groups and their members, group loan applications (one member loan each), group repayments.
const schema = require('../schema-migration.cjs');

module.exports = {
  up: (queryInterface, Sequelize) => schema.up(queryInterface, Sequelize, 8),
  down: (queryInterface, Sequelize) => schema.down(queryInterface, Sequelize, 8),
};
