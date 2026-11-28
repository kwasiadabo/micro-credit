// Used by sequelize-cli for migrations and seeds. The runtime connection lives in src/config/database.js.
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../../../../.env'), quiet: true });

const base = {
  dialect: 'mssql',
  // Pass the driver explicitly so it resolves from this package regardless of how npm hoists dependencies.
  dialectModule: require('tedious'),
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT || 1433),
  username: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  logging: process.env.DB_LOGGING === 'true' ? console.log : false,
  migrationStorageTableName: 'SequelizeMeta',
  seederStorage: 'sequelize',
  seederStorageTableName: 'SequelizeData',
  dialectOptions: {
    options: {
      encrypt: process.env.DB_ENCRYPT !== 'false',
      trustServerCertificate: process.env.DB_TRUST_SERVER_CERT === 'true',
      useUTC: true,
    },
  },
};

module.exports = {
  development: base,
  test: { ...base, database: process.env.DB_NAME_TEST || `${process.env.DB_NAME}_test` },
  staging: base,
  production: base,
};
