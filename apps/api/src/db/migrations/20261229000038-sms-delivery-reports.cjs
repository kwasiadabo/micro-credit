'use strict';

// SMS delivery reports: what the provider says happened to each message after accepting it (SmsMessages.delivery*).
const schema = require('../schema-migration.cjs');

module.exports = {
  up: (queryInterface, Sequelize) => schema.up(queryInterface, Sequelize, 38),
  down: (queryInterface, Sequelize) => schema.down(queryInterface, Sequelize, 38),
};
