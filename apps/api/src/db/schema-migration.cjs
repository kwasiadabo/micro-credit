'use strict';
/**
 * Helpers for versioned migrations driven by src/models/schema.js.
 * Version 1 = every table/column without `addedIn`. Version N = pieces marked `addedIn: N`
 * (whole tables, or individual columns added to an existing table).
 */
const path = require('path');
const { pathToFileURL } = require('url');

async function loadSchema(Sequelize) {
  const mod = await import(pathToFileURL(path.resolve(__dirname, '../models/schema.js')).href);
  return mod.defineSchema(Sequelize.DataTypes);
}

const versionOf = (x) => x.addedIn ?? 1;
const indexOpts = (index) => ({ unique: !!index.unique, ...(index.name && { name: index.name }) });

/** Drop an index by its name, or (for indexes created before names were explicit) by columns + uniqueness. */
async function dropIndex(queryInterface, table, index) {
  const [rows] = await queryInterface.sequelize.query(
    `SELECT i.name, CAST(i.is_unique AS INT) AS isUnique,
            STRING_AGG(c.name, ',') WITHIN GROUP (ORDER BY ic.key_ordinal) AS cols
     FROM sys.indexes i
     JOIN sys.index_columns ic ON ic.object_id = i.object_id AND ic.index_id = i.index_id
     JOIN sys.columns c ON c.object_id = i.object_id AND c.column_id = ic.column_id
     WHERE i.object_id = OBJECT_ID(:table) AND i.is_primary_key = 0
     GROUP BY i.name, i.is_unique`,
    { replacements: { table } },
  );
  const match =
    rows.find((r) => r.name === index.name) ??
    rows.find((r) => r.cols === index.fields.join(',') && !!r.isUnique === !!index.unique);
  if (match) await queryInterface.removeIndex(table, match.name);
}

function column(attr) {
  const { get, set, addedIn, ...rest } = attr; // model-only keys
  return rest;
}

function tableColumns(def, Sequelize, version) {
  const cols = {};
  for (const [name, attr] of Object.entries(def.attributes)) {
    if (versionOf(def) === version || versionOf(attr) <= version) cols[name] = column(attr);
  }
  if (def.timestamps !== false) {
    cols.createdAt = { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('SYSUTCDATETIME()') };
    if (def.updatedAt !== false) cols.updatedAt = { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.literal('SYSUTCDATETIME()') };
  }
  return cols;
}

async function up(queryInterface, Sequelize, version) {
  const schema = await loadSchema(Sequelize);
  for (const def of schema) {
    if (versionOf(def) === version) {
      // Columns from later versions are left for their own migration.
      const cols = tableColumns(def, Sequelize, version);
      for (const [name, attr] of Object.entries(def.attributes)) if (versionOf(attr) > version) delete cols[name];
      await queryInterface.createTable(def.table, cols);
      for (const index of def.indexes ?? []) {
        if ((index.addedIn ?? version) === version) await queryInterface.addIndex(def.table, index.fields, indexOpts(index));
      }
    } else if (versionOf(def) < version) {
      for (const [name, attr] of Object.entries(def.attributes)) {
        if (versionOf(attr) === version) await queryInterface.addColumn(def.table, name, column(attr));
      }
      for (const index of def.indexes ?? []) {
        if (index.removedIn === version) await dropIndex(queryInterface, def.table, index);
        if (index.addedIn === version) await queryInterface.addIndex(def.table, index.fields, indexOpts(index));
      }
    }
  }
}

async function down(queryInterface, Sequelize, version) {
  const schema = await loadSchema(Sequelize);
  for (const def of [...schema].reverse()) {
    if (versionOf(def) < version) {
      for (const index of def.indexes ?? []) {
        if (index.addedIn === version) await dropIndex(queryInterface, def.table, index);
        if (index.removedIn === version) await queryInterface.addIndex(def.table, index.fields, indexOpts(index));
      }
      for (const [name, attr] of Object.entries(def.attributes)) {
        if (versionOf(attr) !== version) continue;
        if (attr.references) {
          // SQL Server needs the FK constraint dropped before the column.
          const [fks] = await queryInterface.sequelize.query(
            `SELECT fk.name FROM sys.foreign_keys fk JOIN sys.foreign_key_columns fc ON fc.constraint_object_id = fk.object_id
             JOIN sys.columns c ON c.object_id = fc.parent_object_id AND c.column_id = fc.parent_column_id
             WHERE fk.parent_object_id = OBJECT_ID(:table) AND c.name = :name`,
            { replacements: { table: def.table, name } },
          );
          for (const fk of fks) await queryInterface.removeConstraint(def.table, fk.name);
        }
        await queryInterface.removeColumn(def.table, name);
      }
    }
  }
  for (const def of [...schema].reverse()) if (versionOf(def) === version) await queryInterface.dropTable(def.table);
}

module.exports = { up, down };
