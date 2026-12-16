'use strict';

// SikaDesk plan billing: the band, active loans, plan fee and discount on the monthly bill (VendorInvoices), how many
// texts each message took (SmsMessages.parts) and the extra texts on the bill (VendorInvoices.textsAmount and others).
const schema = require('../schema-migration.cjs');

module.exports = {
  up: (queryInterface, Sequelize) => schema.up(queryInterface, Sequelize, 40),
  down: (queryInterface, Sequelize) => schema.down(queryInterface, Sequelize, 40),
};
