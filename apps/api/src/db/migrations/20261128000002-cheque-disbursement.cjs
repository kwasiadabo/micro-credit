'use strict';

// Company bank accounts, cheque register and the source bank account on loan disbursements.
const schema = require('../schema-migration.cjs');

module.exports = {
  up: (queryInterface, Sequelize) => schema.up(queryInterface, Sequelize, 2),
  down: (queryInterface, Sequelize) => schema.down(queryInterface, Sequelize, 2),
};
