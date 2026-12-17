'use strict';

// Disclosure documents kept as issued, and the customer's acceptance of the terms.
const schema = require('../schema-migration.cjs');

module.exports = {
  up: (queryInterface, Sequelize) => schema.up(queryInterface, Sequelize, 46),
  down: (queryInterface, Sequelize) => schema.down(queryInterface, Sequelize, 46),
};
