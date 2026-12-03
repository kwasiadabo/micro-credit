'use strict';

// Lets permissions added in later versions reach the built-in roles automatically.
const schema = require('../schema-migration.cjs');

module.exports = {
  up: (queryInterface, Sequelize) => schema.up(queryInterface, Sequelize, 17),
  down: (queryInterface, Sequelize) => schema.down(queryInterface, Sequelize, 17),
};
