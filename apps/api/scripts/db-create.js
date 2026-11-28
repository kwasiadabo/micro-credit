// Creates the application and test databases if they do not exist (local/dev convenience).
import { Sequelize } from 'sequelize';
import tedious from 'tedious';
import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

dotenv.config({ path: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../.env'), quiet: true });
const names = [process.env.DB_NAME, process.env.DB_NAME_TEST || `${process.env.DB_NAME}_test`];
const master = new Sequelize('master', process.env.DB_USER, process.env.DB_PASSWORD, {
  dialect: 'mssql',
  dialectModule: tedious,
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT),
  logging: false,
  dialectOptions: { options: { encrypt: process.env.DB_ENCRYPT !== 'false', trustServerCertificate: process.env.DB_TRUST_SERVER_CERT === 'true' } },
});
for (const name of names) {
  if (!/^[A-Za-z0-9_]+$/.test(name)) throw new Error(`Unsafe database name: ${name}`);
  await master.query(`IF DB_ID(N'${name}') IS NULL CREATE DATABASE [${name}]`);
  await master.query(`ALTER DATABASE [${name}] SET READ_COMMITTED_SNAPSHOT ON WITH ROLLBACK IMMEDIATE`);
  console.log(`database ready: ${name}`);
}
await master.close();
