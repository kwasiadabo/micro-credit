/**
 * One-time production database setup, run with the SQL Server administrator (sa) password:
 *   - creates the application database (READ_COMMITTED_SNAPSHOT on)
 *   - creates the application login DB_USER / DB_PASSWORD (password policy enforced by SQL Server)
 *   - makes it owner of THIS database only — no server-level rights, no access to other databases
 * Safe to re-run: existing objects are kept and the login's password is reset to DB_PASSWORD.
 *
 *   docker compose -f docker-compose.prod.yml --env-file .env.production run --rm api node scripts/db-provision.js
 */
import { Sequelize } from 'sequelize';
import tedious from 'tedious';

const { DB_HOST, DB_PORT = '1433', DB_NAME, DB_USER, DB_PASSWORD, MSSQL_SA_PASSWORD, DB_TRUST_SERVER_CERT } = process.env;
for (const [k, v] of Object.entries({ DB_HOST, DB_NAME, DB_USER, DB_PASSWORD, MSSQL_SA_PASSWORD })) {
  if (!v) throw new Error(`${k} is required`);
}
if (!/^[A-Za-z0-9_]+$/.test(DB_NAME) || !/^[A-Za-z0-9_]+$/.test(DB_USER)) throw new Error('DB_NAME and DB_USER may only contain letters, digits and _');
if (DB_USER.toLowerCase() === 'sa') throw new Error('DB_USER must not be sa');

const master = new Sequelize('master', 'sa', MSSQL_SA_PASSWORD, {
  dialect: 'mssql',
  dialectModule: tedious,
  host: DB_HOST,
  port: Number(DB_PORT),
  logging: false,
  dialectOptions: { options: { encrypt: true, trustServerCertificate: DB_TRUST_SERVER_CERT === 'true' } },
});

const replacements = { db: DB_NAME, login: DB_USER, pw: DB_PASSWORD };
// Dynamic SQL is built into a variable with QUOTENAME (identifiers) / QUOTENAME(...,'''') (the password),
// so names and the password can never break out of the statement.
const run = (body) =>
  master.query(`DECLARE @db sysname = :db, @login sysname = :login, @pw nvarchar(128) = :pw, @sql nvarchar(max); ${body}`, { replacements });

await run(`IF DB_ID(@db) IS NULL BEGIN SET @sql = N'CREATE DATABASE ' + QUOTENAME(@db); EXEC sp_executesql @sql; END`);
await run(`SET @sql = N'ALTER DATABASE ' + QUOTENAME(@db) + N' SET READ_COMMITTED_SNAPSHOT ON WITH ROLLBACK IMMEDIATE'; EXEC sp_executesql @sql;`);
await run(`IF SUSER_ID(@login) IS NULL
    SET @sql = N'CREATE LOGIN ' + QUOTENAME(@login) + N' WITH PASSWORD = ' + QUOTENAME(@pw, '''') + N', CHECK_POLICY = ON, DEFAULT_DATABASE = ' + QUOTENAME(@db);
  ELSE
    SET @sql = N'ALTER LOGIN ' + QUOTENAME(@login) + N' WITH PASSWORD = ' + QUOTENAME(@pw, '''');
  EXEC sp_executesql @sql;`);
await run(`SET @sql = N'USE ' + QUOTENAME(@db) + N';
    IF USER_ID(' + QUOTENAME(@login, '''') + N') IS NULL CREATE USER ' + QUOTENAME(@login) + N' FOR LOGIN ' + QUOTENAME(@login) + N';
    ELSE ALTER USER ' + QUOTENAME(@login) + N' WITH LOGIN = ' + QUOTENAME(@login) + N';
    ALTER ROLE db_owner ADD MEMBER ' + QUOTENAME(@login) + N';';
  EXEC sp_executesql @sql;`);
await master.close();
console.log(`Database "${DB_NAME}" ready; application login "${DB_USER}" owns it (no server-level rights).`);
