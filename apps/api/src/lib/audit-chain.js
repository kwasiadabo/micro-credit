/**
 * Tamper evidence for the audit log. Entries are sealed in order into a hash chain: each sealed entry stores the
 * hash of the one before it and a SHA-256 of its own content plus that hash. Changing, deleting or inserting a
 * sealed entry afterwards breaks the chain from that point, and `verifyAuditChain` says where.
 *
 * Entries are written inside many different transactions, so they are sealed afterwards (every minute by the
 * worker, at end of day, and before a verification or export) in the order they are found committed, which is
 * the `chainNo` order. Sealing takes an application lock, so two sealers never number the same entry.
 */
import crypto from 'node:crypto';
import { Op } from 'sequelize';
import { sequelize } from '../config/database.js';
import { AuditLog } from '../models/index.js';

const GENESIS = '0'.repeat(64);
const FIELDS = ['id', 'userId', 'action', 'entityType', 'entityId', 'details', 'ip', 'createdAt', 'chainNo'];
const iso = (d) => (d instanceof Date ? d.toISOString() : new Date(d).toISOString());

/** The hash of one entry (a raw row: `details` as the stored JSON text) after `prevHash`. */
export function entryHash(prevHash, r) {
  const content = [r.id, r.userId ?? '', r.action, r.entityType, r.entityId ?? '', r.details ?? '', r.ip ?? '', iso(r.createdAt), r.chainNo].join('\u001f');
  return crypto.createHash('sha256').update(`${prevHash}\u001e${content}`).digest('hex');
}

/** Seal every unsealed entry. Returns how many were sealed. */
export async function sealAuditLog({ batch = 500 } = {}) {
  let sealed = 0;
  for (;;) {
    const n = await sequelize.transaction(async (transaction) => {
      await sequelize.query("EXEC sp_getapplock @Resource = 'audit-seal', @LockMode = 'Exclusive', @LockOwner = 'Transaction', @LockTimeout = 30000", { transaction });
      const last = await AuditLog.findOne({ where: { chainNo: { [Op.ne]: null } }, attributes: ['chainNo', 'hash'], order: [['chainNo', 'DESC']], raw: true, transaction });
      const rows = await AuditLog.findAll({ where: { chainNo: null }, attributes: FIELDS, order: [['id', 'ASC']], limit: batch, raw: true, transaction });
      let prev = last?.hash ?? GENESIS;
      let no = last?.chainNo ?? 0;
      for (const r of rows) {
        no += 1;
        const hash = entryHash(prev, { ...r, chainNo: no });
        await AuditLog.update({ chainNo: no, prevHash: prev, hash }, { where: { id: r.id, chainNo: null }, transaction, silent: true, hooks: false });
        prev = hash;
      }
      return rows.length;
    });
    sealed += n;
    if (n < batch) return sealed;
  }
}

/**
 * Recompute the chain. `{ ok, entries, unsealed, brokenAt?, problem? }`: brokenAt is the first sealed entry
 * (by chain number) whose content, link or number does not match: it or something just before it was changed.
 */
export async function verifyAuditChain({ batch = 2000 } = {}) {
  let prev = GENESIS;
  let expected = 1;
  let entries = 0;
  for (;;) {
    const rows = await AuditLog.findAll({ where: { chainNo: { [Op.gte]: expected } }, attributes: [...FIELDS, 'prevHash', 'hash'], order: [['chainNo', 'ASC']], limit: batch, raw: true });
    for (const r of rows) {
      const at = { id: r.id, chainNo: r.chainNo, action: r.action, createdAt: r.createdAt };
      if (r.chainNo !== expected) return { ok: false, entries, brokenAt: { chainNo: expected }, problem: `Entry ${expected} of the chain is missing (deleted)` };
      if (r.prevHash !== prev) return { ok: false, entries, brokenAt: at, problem: 'The link to the entry before does not match: an earlier entry was changed or removed' };
      if (entryHash(prev, r) !== r.hash) return { ok: false, entries, brokenAt: at, problem: 'This entry was changed after it was sealed' };
      prev = r.hash;
      expected += 1;
      entries += 1;
    }
    if (rows.length < batch) break;
  }
  const unsealed = await AuditLog.count({ where: { chainNo: null } });
  return { ok: true, entries, unsealed, lastHash: prev };
}
