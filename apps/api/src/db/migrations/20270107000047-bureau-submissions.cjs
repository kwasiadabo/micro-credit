'use strict';

// Credit bureau submissions log: sent, acknowledged, rejected records, resubmissions.
const schema = require('../schema-migration.cjs');

module.exports = {
  up: (queryInterface, Sequelize) => schema.up(queryInterface, Sequelize, 47),
  down: (queryInterface, Sequelize) => schema.down(queryInterface, Sequelize, 47),
};
