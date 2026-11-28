import { Sequelize } from 'sequelize';
import tedious from 'tedious';
import env from './env.js';
import logger from '../lib/logger.js';

export const sequelize = new Sequelize(env.DB_NAME, env.DB_USER, env.DB_PASSWORD, {
  dialect: 'mssql',
  dialectModule: tedious,
  host: env.DB_HOST,
  port: env.DB_PORT,
  logging: env.DB_LOGGING ? (sql) => logger.debug({ sql }, 'sql') : false,
  pool: { max: 10, min: 0, idle: 10_000, acquire: 30_000 },
  dialectOptions: { options: { encrypt: env.DB_ENCRYPT, trustServerCertificate: env.DB_TRUST_SERVER_CERT, useUTC: true } },
});
