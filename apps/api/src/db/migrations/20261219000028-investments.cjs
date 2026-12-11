'use strict';

// Investments: products, investors, investments and their payments; withholding tax rate in settings.
const schema = require('../schema-migration.cjs');

module.exports = {
  up: (queryInterface, Sequelize) => schema.up(queryInterface, Sequelize, 28),
  down: (queryInterface, Sequelize) => schema.down(queryInterface, Sequelize, 28),
};
