'use strict';

// Operations: SMS outbox, MTN MoMo transactions, arrears follow-up actions, waivers, commission runs,
// amount-based loan approvals, restructure / top-up links, offline-sync references.
const schema = require('../schema-migration.cjs');

module.exports = {
  up: (queryInterface, Sequelize) => schema.up(queryInterface, Sequelize, 13),
  down: (queryInterface, Sequelize) => schema.down(queryInterface, Sequelize, 13),
};
