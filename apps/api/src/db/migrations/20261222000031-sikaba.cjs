'use strict';

// Sikaba, the in-app guide: its AI usage is recorded beside Ask SikaDesk's, told apart by AiUsages.feature.
const schema = require('../schema-migration.cjs');

module.exports = {
  up: (queryInterface, Sequelize) => schema.up(queryInterface, Sequelize, 31),
  down: (queryInterface, Sequelize) => schema.down(queryInterface, Sequelize, 31),
};
