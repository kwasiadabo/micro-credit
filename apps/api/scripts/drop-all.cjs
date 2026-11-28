// Drops every table (and the migration/seed history) in the configured database. Dev/test only.
// Used by db:reset and the API test setup — faster and more robust than replaying every down migration.
const { Sequelize } = require('sequelize');
const config = require('../src/db/config.cjs')[process.env.NODE_ENV || 'development'];

if (process.env.NODE_ENV === 'production') throw new Error('drop-all is disabled in production');

(async () => {
  const db = new Sequelize(config.database, config.username, config.password, config);
  await db.query(`
    DECLARE @sql NVARCHAR(MAX) = N'';
    SELECT @sql += N'ALTER TABLE ' + QUOTENAME(OBJECT_SCHEMA_NAME(parent_object_id)) + N'.' + QUOTENAME(OBJECT_NAME(parent_object_id))
                 + N' DROP CONSTRAINT ' + QUOTENAME(name) + N';' FROM sys.foreign_keys;
    EXEC sp_executesql @sql;
    SET @sql = N'';
    SELECT @sql += N'DROP TABLE ' + QUOTENAME(SCHEMA_NAME(schema_id)) + N'.' + QUOTENAME(name) + N';' FROM sys.tables;
    EXEC sp_executesql @sql;`);
  await db.close();
  console.log(`dropped all tables in ${config.database}`);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
