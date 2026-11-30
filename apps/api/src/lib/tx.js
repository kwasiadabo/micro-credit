import { sequelize } from '../config/database.js';

/** Run `fn` in the caller's transaction when given one, otherwise in a new transaction. */
export const withTx = (transaction, fn) => (transaction ? fn(transaction) : sequelize.transaction(fn));
