'use strict';

// BoG KYC: ID expiry, employment, source of funds, periodic KYC reviews and customer consents.
const schema = require('../schema-migration.cjs');

module.exports = {
  up: (queryInterface, Sequelize) => schema.up(queryInterface, Sequelize, 43),
  down: (queryInterface, Sequelize) => schema.down(queryInterface, Sequelize, 43),
};
