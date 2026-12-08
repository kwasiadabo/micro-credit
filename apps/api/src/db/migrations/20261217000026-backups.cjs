'use strict';

// Automatic and manual backups run by the worker, with their copy off the server.
const schema = require('../schema-migration.cjs');

module.exports = {
  up: (queryInterface, Sequelize) => schema.up(queryInterface, Sequelize, 26),
  down: (queryInterface, Sequelize) => schema.down(queryInterface, Sequelize, 26),
};
