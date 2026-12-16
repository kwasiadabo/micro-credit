'use strict';

// A customer's choice about text messages: who switched them on or off, when and why (Customers.smsChanged*).
const schema = require('../schema-migration.cjs');

module.exports = {
  up: (queryInterface, Sequelize) => schema.up(queryInterface, Sequelize, 39),
  down: (queryInterface, Sequelize) => schema.down(queryInterface, Sequelize, 39),
};
