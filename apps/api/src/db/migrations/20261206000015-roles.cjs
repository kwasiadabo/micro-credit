'use strict';

// Roles stored in the database so administrators can create roles and change what each may do.
const schema = require('../schema-migration.cjs');

module.exports = {
  up: (queryInterface, Sequelize) => schema.up(queryInterface, Sequelize, 15),
  down: (queryInterface, Sequelize) => schema.down(queryInterface, Sequelize, 15),
};
