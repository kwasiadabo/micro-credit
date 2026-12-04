'use strict';

// Holiday greetings: a message per holiday (or none), and which broadcast greeted which holiday.
const schema = require('../schema-migration.cjs');

module.exports = {
  up: (queryInterface, Sequelize) => schema.up(queryInterface, Sequelize, 21),
  down: (queryInterface, Sequelize) => schema.down(queryInterface, Sequelize, 21),
};
