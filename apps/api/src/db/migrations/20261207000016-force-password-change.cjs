'use strict';

// Users must choose their own password at first sign-in (and after an administrator sets one for them).
const schema = require('../schema-migration.cjs');

module.exports = {
  up: (queryInterface, Sequelize) => schema.up(queryInterface, Sequelize, 16),
  down: (queryInterface, Sequelize) => schema.down(queryInterface, Sequelize, 16),
};
