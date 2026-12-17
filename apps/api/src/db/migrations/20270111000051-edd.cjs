'use strict';

// Enhanced due diligence for high-risk and politically exposed customers.
const schema = require('../schema-migration.cjs');

module.exports = {
  up: (queryInterface, Sequelize) => schema.up(queryInterface, Sequelize, 51),
  down: (queryInterface, Sequelize) => schema.down(queryInterface, Sequelize, 51),
};
