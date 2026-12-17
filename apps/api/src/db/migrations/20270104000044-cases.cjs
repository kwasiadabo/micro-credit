'use strict';

// Cases register: complaints, credit bureau disputes, data protection requests and data breaches.
const schema = require('../schema-migration.cjs');

module.exports = {
  up: (queryInterface, Sequelize) => schema.up(queryInterface, Sequelize, 44),
  down: (queryInterface, Sequelize) => schema.down(queryInterface, Sequelize, 44),
};
