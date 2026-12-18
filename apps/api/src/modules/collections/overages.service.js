/**
 * Overage register: more handed over than recorded. Almost always a payment that was never entered, so the customer's
 * loan still shows it unpaid. It stays open until:
 *   - the payment is posted and the account taken again (the overage falls away: CLEARED),
 *   - the money is refunded to whoever paid it (Dr Cash shortages and overages, Cr cash / MoMo / bank: REFUNDED), or
 *   - it is kept as income, with a reason, approved by a second person (nothing posted: the cash count already took
 *     it to Cash shortages and overages: KEPT).
 * An overage never offsets a shortage.
 */
import { Op } from 'sequelize';
import { companyWide, portfolioOnly, sum } from '@mc/shared';
import { badRequest, conflict, forbidden, notFound } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { findForUpdate } from '../../lib/locking.js';
import { pageOpts } from '../../lib/pagination.js';
import { today } from '../../lib/time.js';
import { sequelize, Branch, CollectionAccount, OfficerOverage, User } from '../../models/index.js';
import { paymentAccount, postJournal, systemAccount } from '../accounting/gl.service.js';
import { registerAmounts } from './shortages.service.js';

export const REFUND_METHODS = ['CASH', 'MOBILE_MONEY', 'BANK_TRANSFER'];
const OPEN = ['OPEN', 'KEEP_PENDING'];
const ghs = (m) => `GH₵${(m / 100).toLocaleString('en-GH', { minimumFractionDigits: 2 })}`;

/** Still to be resolved. */
export const unresolved = (o) => Math.max(0, o.amount - o.refunded - o.kept);

function statusOf(o) {
  if (o.amount === 0) return o.refunded || o.kept ? 'CLEARED' : 'CANCELLED';
  if (unresolved(o) > 0) return o.status === 'KEEP_PENDING' ? 'KEEP_PENDING' : 'OPEN';
  return o.kept ? 'KEPT' : 'REFUNDED';
}

function branchScope(user) {
  if (portfolioOnly(user)) throw forbidden('Overages are handled by a manager or the accountant');
  return companyWide(user) ? null : user.branchId ?? -1;
}

/** Called when a daily account is taken or corrected: keep the overage in step with it. */
export async function syncOverage(account, transaction) {
  const { over } = registerAmounts(account);
  const o = await findForUpdate(OfficerOverage, { accountId: account.id }, { transaction });
  if (!o) {
    if (over > 0) await OfficerOverage.create({ officerId: account.officerId, branchId: account.branchId, accountId: account.id, date: account.date, amount: over, status: 'OPEN', history: [] }, { transaction });
    return;
  }
  if (o.amount === over) return;
  if (o.status === 'KEEP_PENDING') throw conflict('A request to keep this overage as income is waiting for approval. Approve or reject it before correcting the account.', 'OVERAGE_KEEP_PENDING');
  const settled = o.refunded + o.kept;
  if (over < settled) throw conflict(`${ghs(settled)} of this overage has already been refunded or kept, so the account cannot be corrected to a smaller overage.`, 'OVERAGE_SETTLED');
  // Fell to what was already settled (or to nothing): the rest was accounted for, e.g. the missing payment was posted.
  const status = over === settled ? (settled ? (o.kept ? 'KEPT' : 'REFUNDED') : 'CLEARED') : 'OPEN';
  await o.update({ amount: over, status, closedAt: status === 'OPEN' ? null : o.closedAt ?? new Date() }, { transaction });
}

const include = [
  { model: User, as: 'officer', attributes: ['id', 'name'] },
  { model: Branch, as: 'branch', attributes: ['id', 'name'] },
  { model: CollectionAccount, as: 'account', attributes: ['id', 'date', 'recorded', 'declared', 'notes', 'lines'] },
  { model: User, as: 'keepRequester', attributes: ['id', 'name'] },
];

/** The register, newest first, with each officer's totals. */
export async function listOverages(user, q = {}) {
  const branch = branchScope(user) ?? q.branchId ?? null;
  const scope = { ...(branch && { branchId: branch }), ...(q.officerId && { officerId: q.officerId }) };
  const where = {
    ...scope,
    ...(q.status === 'UNRESOLVED' ? { status: OPEN } : q.status ? { status: q.status } : { status: { [Op.ne]: 'CANCELLED' } }),
    ...((q.from || q.to) && { date: { ...(q.from && { [Op.gte]: q.from }), ...(q.to && { [Op.lte]: q.to }) } }),
  };
  const { rows, count } = await OfficerOverage.findAndCountAll({ where, include, order: [['date', 'DESC'], ['id', 'DESC']], ...pageOpts(q) });
  const all = await OfficerOverage.findAll({ where: { ...scope, status: { [Op.ne]: 'CANCELLED' } }, include: [include[0], include[1]] });
  const byOfficer = new Map();
  for (const o of all) {
    const r = byOfficer.get(o.officerId) ?? byOfficer.set(o.officerId, { officerId: o.officerId, officer: o.officer?.name ?? null, branch: o.branch?.name ?? null, count: 0, over: 0, refunded: 0, kept: 0, unresolved: 0, open: 0, lastDate: null }).get(o.officerId);
    r.count += 1; r.over += o.amount; r.refunded += o.refunded; r.kept += o.kept; r.unresolved += unresolved(o);
    if (OPEN.includes(o.status)) r.open += 1;
    if (!r.lastDate || o.date > r.lastDate) r.lastDate = o.date;
  }
  const officers = [...byOfficer.values()].sort((a, b) => b.unresolved - a.unresolved || b.count - a.count);
  return {
    rows: rows.map((o) => ({ ...o.toJSON(), unresolved: unresolved(o) })),
    count,
    officers,
    pendingKeep: all.filter((o) => o.status === 'KEEP_PENDING').length,
    totals: { unresolved: sum(officers.map((o) => o.unresolved)), over: sum(officers.map((o) => o.over)), refunded: sum(officers.map((o) => o.refunded)), kept: sum(officers.map((o) => o.kept)) },
  };
}

export async function overageDetail(user, id) {
  const branch = branchScope(user);
  const o = await OfficerOverage.findByPk(id, { include });
  if (!o || (branch && o.branchId !== branch)) throw notFound('Overage');
  return { ...o.toJSON(), unresolved: unresolved(o) };
}

async function load(user, id, transaction) {
  const branch = branchScope(user);
  const o = await findForUpdate(OfficerOverage, { id }, { transaction });
  if (!o) throw notFound('Overage');
  if (branch && o.branchId !== branch) throw forbidden('This overage belongs to another branch');
  if (o.officerId === user.id) throw forbidden('Someone else must deal with your own overage');
  return o;
}

const entry = (req, values) => ({ ...values, by: req.user.id, byName: req.user.name ?? null, at: new Date().toISOString() });

/** Paid back to whoever handed it over (a customer who paid twice, the officer's own money). */
export async function refundOverage(req, id, { amount, method, date = today(), reference, bankAccountId, notes }) {
  if (date > today()) throw badRequest('The date cannot be in the future');
  await sequelize.transaction(async (transaction) => {
    const o = await load(req.user, id, transaction);
    if (o.status !== 'OPEN') throw conflict(o.status === 'KEEP_PENDING' ? 'A request to keep it as income is waiting; approve or reject it first' : `This overage is ${o.status.toLowerCase().replace('_', ' ')}`, 'INVALID_STATUS');
    if (amount > unresolved(o)) throw badRequest(`Only ${ghs(unresolved(o))} is unresolved`);
    const officer = await User.findByPk(o.officerId, { attributes: ['name'], transaction });
    const journal = await postJournal({
      date,
      branchId: o.branchId,
      sourceType: 'OVERAGE',
      sourceId: o.id,
      narration: `Overage of ${o.date} (${officer?.name ?? 'loan officer'}) refunded${reference ? `: ${reference}` : ''}`,
      lines: [
        { account: await systemAccount('CASH_VARIANCE', transaction), debit: amount },
        { account: await paymentAccount(method, { branchId: o.branchId, bankAccountId }, transaction), credit: amount },
      ],
      userId: req.user.id,
    }, transaction);
    const next = { amount: o.amount, refunded: o.refunded + amount, kept: o.kept, status: o.status };
    const status = statusOf(next);
    await o.update({ refunded: next.refunded, status, closedAt: status === 'OPEN' ? null : new Date(), history: [...(o.history ?? []), entry(req, { type: 'REFUND', amount, method, date, reference: reference ?? null, notes: notes ?? null, journalId: journal?.id ?? null })] }, { transaction });
    await audit(req, 'overage.refund', 'OfficerOverage', o.id, { officer: officer?.name, date: o.date, amount, method }, transaction);
  });
  return overageDetail(req.user, id);
}

/** Ask to keep what is unresolved as income; someone else approves. */
export async function requestKeep(req, id, { reason }) {
  if (!reason) throw badRequest('Give the reason for keeping it');
  await sequelize.transaction(async (transaction) => {
    const o = await load(req.user, id, transaction);
    if (o.status !== 'OPEN') throw conflict(`This overage is ${o.status.toLowerCase().replace('_', ' ')}`, 'INVALID_STATUS');
    await o.update({ status: 'KEEP_PENDING', keepReason: reason, keepRequestedBy: req.user.id, history: [...(o.history ?? []), entry(req, { type: 'KEEP_REQUEST', amount: unresolved(o), notes: reason })] }, { transaction });
    await audit(req, 'overage.keep_request', 'OfficerOverage', o.id, { date: o.date, amount: unresolved(o), reason }, transaction);
  });
  return overageDetail(req.user, id);
}

/** Approve (keep as income) or reject the request. */
export async function decideKeep(req, id, { approve, notes }) {
  await sequelize.transaction(async (transaction) => {
    const o = await load(req.user, id, transaction);
    if (o.status !== 'KEEP_PENDING') throw conflict('There is no request to keep this overage', 'INVALID_STATUS');
    if (o.keepRequestedBy === req.user.id) throw forbidden('Someone other than the person who asked must approve keeping it');
    if (approve) {
      const amount = unresolved(o);
      await o.update({ kept: o.kept + amount, status: 'KEPT', closedAt: new Date(), history: [...(o.history ?? []), entry(req, { type: 'KEEP', amount, notes: notes ?? null })] }, { transaction });
      await audit(req, 'overage.keep', 'OfficerOverage', o.id, { date: o.date, amount, reason: o.keepReason }, transaction);
    } else {
      await o.update({ status: 'OPEN', keepReason: null, keepRequestedBy: null, history: [...(o.history ?? []), entry(req, { type: 'REJECT', notes: notes ?? null })] }, { transaction });
      await audit(req, 'overage.keep_reject', 'OfficerOverage', o.id, { date: o.date, notes: notes ?? null }, transaction);
    }
  });
  return overageDetail(req.user, id);
}
