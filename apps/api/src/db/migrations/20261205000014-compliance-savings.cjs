'use strict';

// Disclosure, affordability and credit scores, collateral register, two-step sign-in, KYC / AML screening,
// credit bureau checks, savings products, fixed deposits and susu.
const schema = require('../schema-migration.cjs');

module.exports = {
  up: (queryInterface, Sequelize) => schema.up(queryInterface, Sequelize, 14),
  down: (queryInterface, Sequelize) => schema.down(queryInterface, Sequelize, 14),
};
