/**
 * Cash position and the daily cash count. A count compares the cash physically counted in a branch with
 * what the ledger says should be there. A count that agrees is final at once; otherwise, on approval (by
 * someone other than the counter) the shortage or
 * overage is posted:  shortage  Dr Cash shortages and overages  Cr Cash on hand;  overage: the reverse.
 */
import { Op } from 'sequelize';
import { COMPANY_WIDE_ROLES } from '@mc/shared';
import { badRequest, conflict, forbidden, notFound } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { findForUpdate } from '../../lib/locking.js';
import { today } from '../../lib/time.js';
import { sequelize, Branch, CashCount, GlAccount } from '../../models/index.js';
import { accountTotals, bookSettings, postJournal, signedBalance, systemAccount } from './gl.service.js';

const own = (user) => (COMPANY_WIDE_ROLES.includes(user.role) ? null : user.branchId);

/** Every cash, bank and mobile money account with its balance, and today's money in and out. */
export async function cashPosition(user, { branchId, date = today() } = {}) {
  const branch = own(user) ?? branchId ?? null;
  const accounts = await GlAccount.findAll({
    where: { isCash: true, active: true, ...(branch && { [Op.or]: [{ branchId: branch }, { branchId: null }] }) },
    include: [{ model: Branch, as: 'branch', attributes: ['id', 'name'] }],
    order: [['code', 'ASC']],
  });
  const bal = await accountTotals({ to: date, branchId: branch });
  const day = await accountTotals({ from: date, to: date, branchId: branch });
  return accounts.map((a) => {
    const t = bal.get(a.id) ?? { debit: 0, credit: 0 };
    const d = day.get(a.id) ?? { debit: 0, credit: 0 };
    return { id: a.id, code: a.code, name: a.name, systemKey: a.systemKey, branch: a.branch, balance: signedBalance(a.type, t.debit, t.credit), inToday: d.debit, outToday: d.credit };
  });
}

export async function expectedCash(accountId, date, transaction) {
  const a = await GlAccount.findByPk(accountId, { transaction });
  const t = (await accountTotals({ to: date, accountId }, transaction)).get(accountId) ?? { debit: 0, credit: 0 };
  return signedBalance(a.type, t.debit, t.credit);
}

export async function createCount(req, { accountId, counted, notes }) {
  return sequelize.transaction(async (transaction) => {
    if (!(await bookSettings(transaction)).booksOpenedDate) throw badRequest('The books are not open yet');
    const account = await GlAccount.findByPk(accountId, { transaction });
    if (!account || account.systemKey !== 'CASH') throw badRequest('Choose a branch cash account');
    if (own(req.user) && account.branchId !== req.user.branchId) throw forbidden('You can only count your own branch\'s cash');
    const date = today();
    if (await CashCount.findOne({ where: { accountId, date, status: 'PENDING' }, transaction })) throw conflict('A count for today is already waiting for approval', 'COUNT_PENDING');
    const expected = await expectedCash(accountId, date, transaction);
    const variance = counted - expected;
    // A count that agrees with the ledger has nothing to post, so it needs no approval.
    const count = await CashCount.create(
      { accountId, branchId: account.branchId, date, expected, counted, variance, notes: notes ?? null, status: variance ? 'PENDING' : 'APPROVED', countedBy: req.user.id, ...(variance ? {} : { approvedAt: new Date() }) },
      { transaction },
    );
    await audit(req, 'cash_count.create', 'CashCount', count.id, { expected, counted }, transaction);
    return count;
  });
}

async function lockCount(req, id, transaction) {
  const c = await findForUpdate(CashCount, { id }, { transaction });
  if (!c) throw notFound('Cash count');
  if (c.status !== 'PENDING') throw conflict(`This count is ${c.status.toLowerCase()}`, 'INVALID_STATUS');
  if (c.countedBy === req.user.id) throw forbidden('A cash count must be approved by someone other than the person who counted');
  if (own(req.user) && c.branchId !== req.user.branchId) throw forbidden('This count belongs to another branch');
  if (!['ADMIN', 'ACCOUNTANT', 'BRANCH_MANAGER'].includes(req.user.role)) throw forbidden('Cash counts are approved by a manager or the accountant');
  return c;
}

export async function approveCount(req, id) {
  return sequelize.transaction(async (transaction) => {
    const c = await lockCount(req, id, transaction);
    let journal = null;
    if (c.variance) {
      const cash = await GlAccount.findByPk(c.accountId, { transaction });
      const variance = await systemAccount('CASH_VARIANCE', transaction);
      const amount = Math.abs(c.variance);
      const lines = c.variance < 0 ? [{ account: variance, debit: amount }, { account: cash, credit: amount }] : [{ account: cash, debit: amount }, { account: variance, credit: amount }];
      journal = await postJournal(
        { date: c.date, branchId: c.branchId, sourceType: 'CASH_COUNT', sourceId: c.id, narration: `Cash count ${c.date}: ${c.variance < 0 ? 'shortage' : 'overage'}${c.notes ? ` — ${c.notes}` : ''}`, lines, userId: req.user.id, approvedBy: req.user.id },
        transaction,
      );
    }
    await c.update({ status: 'APPROVED', approvedBy: req.user.id, approvedAt: new Date(), journalId: journal?.id ?? null }, { transaction });
    await audit(req, 'cash_count.approve', 'CashCount', c.id, { variance: c.variance }, transaction);
    return c;
  });
}

export async function rejectCount(req, id) {
  return sequelize.transaction(async (transaction) => {
    const c = await lockCount(req, id, transaction);
    await c.update({ status: 'REJECTED', approvedBy: req.user.id, approvedAt: new Date() }, { transaction });
    await audit(req, 'cash_count.reject', 'CashCount', c.id, {}, transaction);
    return c;
  });
}

