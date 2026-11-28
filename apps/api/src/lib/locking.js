import { sequelize } from '../config/database.js';

/**
 * Row lock for SQL Server. Sequelize ignores `lock: UPDATE` on mssql, so take an UPDLOCK explicitly,
 * then read the row. Must run inside a transaction. Lock order: loan -> account -> schedule rows.
 */
export async function findForUpdate(Model, where, { transaction, ...options }) {
  if (!transaction) throw new Error('findForUpdate requires a transaction');
  const table = Model.getTableName();
  const clause = Object.keys(where)
    .map((c) => `[${Model.rawAttributes[c]?.field ?? c}] = :${c}`)
    .join(' AND ');
  await sequelize.query(`SELECT 1 FROM [${table}] WITH (UPDLOCK, ROWLOCK) WHERE ${clause}`, { replacements: where, transaction });
  return Model.findOne({ where, transaction, ...options });
}
