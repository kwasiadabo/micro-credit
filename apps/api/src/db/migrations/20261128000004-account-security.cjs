'use strict';

// Account lockout and server-side session revocation for users.
const schema = require('../schema-migration.cjs');

module.exports = {
  up: (queryInterface, Sequelize) => schema.up(queryInterface, Sequelize, 4),
  down: (queryInterface, Sequelize) => schema.down(queryInterface, Sequelize, 4),
};
