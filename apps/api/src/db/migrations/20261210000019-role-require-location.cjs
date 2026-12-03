'use strict';

// Roles can require their users to share the device's location; on for field roles (those holding a portfolio).
const schema = require('../schema-migration.cjs');

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await schema.up(queryInterface, Sequelize, 19);
    await queryInterface.sequelize.query("UPDATE Roles SET requireLocation = 1 WHERE scope = 'PORTFOLIO'");
  },
  down: (queryInterface, Sequelize) => schema.down(queryInterface, Sequelize, 19),
};
