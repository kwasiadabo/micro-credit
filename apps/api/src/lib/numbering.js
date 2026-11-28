import { sequelize } from '../config/database.js';

/**
 * Gap-tolerant, concurrency-safe document numbers (customer, account, loan, receipt).
 * Uses a Counters row locked with UPDLOCK/HOLDLOCK inside the caller's transaction.
 */
export async function nextNumber(name, { prefix, width = 6, transaction }) {
  const [rows] = await sequelize.query(
    `MERGE [Counters] WITH (HOLDLOCK) AS t
     USING (SELECT :name AS name) AS s ON t.name = s.name
     WHEN MATCHED THEN UPDATE SET value = t.value + 1
     WHEN NOT MATCHED THEN INSERT (name, value) VALUES (:name, 1)
     OUTPUT inserted.value AS value;`,
    { replacements: { name }, transaction },
  );
  return `${prefix}${String(rows[0].value).padStart(width, '0')}`;
}
