'use strict';

// Processing fee and cash collateral paid before approval: company-wide rates on Settings, payment and
// collateral-lien columns on Loans.
const schema = require('../schema-migration.cjs');

module.exports = {
  up: (queryInterface, Sequelize) => schema.up(queryInterface, Sequelize, 9),
  down: (queryInterface, Sequelize) => schema.down(queryInterface, Sequelize, 9),
};
