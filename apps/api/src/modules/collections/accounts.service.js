/**
 * Daily accounts: at the end of the day each loan officer accounts for the money they collected. A manager, the
 * accountant or an administrator enters what is handed over by method, and it is checked against what was recorded.
 *
 * Recorded = loan repayments, recoveries and susu/savings deposits dated that day and entered by the officer (not
 * reversed). Repayments of the officer's customers entered by office staff are listed apart: the person taking the
 * account ticks those the officer collected. Nothing is posted to the ledger: receipts already put the money in the
 * branch's accounts, and the cash count deals with a shortage that is never made good.
 */
import { Op } from 'sequelize';
import { companyWide, portfolioOnly, sum } from '@mc/shared';
import { badRequest, conflict, forbidden, notFound } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { findForUpdate } from '../../lib/locking.js';
import { pageOpts } from '../../lib/pagination.js';
import { portfolioRoleCodes } from '../../lib/roles.js';
import { today } from '../../lib/time.js';
import { sequelize, Account, AccountTransaction, Branch, CollectionAccount, Customer, Loan, Repayment, User } from '../../models/index.js';

/** Money an officer can hand over or show proof of. Savings, collateral and top-ups move inside the company. */
export const ACCOUNT_METHODS = ['CASH', 'MOBILE_MONEY', 'BANK_TRANSFER', 'CHEQUE'];

const customerName = (c) => [c?.firstName, c?.lastName].filter(Boolean).join(' ');
export const total = (items) => sum(items.map((i) => i.amount));
export const byMethod = (items) => Object.fromEntries(ACCOUNT_METHODS.map((m) => [m, total(items.filter((i) => i.method === m))]));

/** Branch a user is held to (null = every branch). Someone who only sees their own customers can't check others. */
export function branchOf(user) {
  if (portfolioOnly(user)) throw forbidden('Daily accounts are taken by a manager or the accountant');
  return companyWide(user) ? null : user.branchId ?? -1;
}

export const repaymentItem = (r) => ({
  key: `R${r.id}`,
  repaymentId: r.id,
  kind: r.isRecovery ? 'RECOVERY' : 'REPAYMENT',
  receiptNo: r.receiptNo,
  customer: customerName(r.loan.customer),
  loanId: r.loanId,
  loanNo: r.loan.loanNo,
  method: r.method,
  reference: r.reference,
  amount: r.amount,
  recordedBy: r.receiver?.name ?? null,
  recordedAt: r.createdAt,
});

/** A susu contribution or savings deposit: always taken in cash. */
export const depositItem = (d) => ({
  key: `D${d.id}`,
  kind: d.account.type === 'SUSU' ? 'SUSU' : 'SAVINGS',
  receiptNo: d.account.accountNo,
  customer: customerName(d.account.customer),
  method: 'CASH',
  reference: null,
  amount: d.amount,
  recordedBy: d.poster?.name ?? null,
  recordedAt: d.createdAt,
});

/** What the records say for these officers on `date`: Map officerId -> { own, others }. */
async function recordedFor(officerIds, date, transaction) {
  const out = new Map(officerIds.map((id) => [id, { own: [], others: [] }]));
  if (!officerIds.length) return out;
  const fieldStaff = (await User.findAll({ where: { role: await portfolioRoleCodes() }, attributes: ['id'], raw: true, transaction })).map((u) => u.id);
  const include = (loanWhere) => [
    { model: Loan, as: 'loan', attributes: ['id', 'loanNo', 'officerId'], required: true, ...(loanWhere && { where: loanWhere }), include: [{ model: Customer, as: 'customer', attributes: ['id', 'firstName', 'lastName'] }] },
    { model: User, as: 'receiver', attributes: ['id', 'name'] },
  ];
  const base = { paymentDate: date, reversed: false, method: ACCOUNT_METHODS };
  const own = await Repayment.findAll({ where: { ...base, receivedBy: officerIds }, include: include(), order: [['id', 'ASC']], transaction });
  for (const r of own) out.get(r.receivedBy).own.push(repaymentItem(r));
  // Entered by office staff; what another officer entered is in that officer's own account.
  const others = await Repayment.findAll({ where: { ...base, receivedBy: { [Op.notIn]: [...new Set([...fieldStaff, ...officerIds])] } }, include: include({ officerId: officerIds }), order: [['id', 'ASC']], transaction });
  for (const r of others) out.get(r.loan.officerId).others.push(repaymentItem(r));
  const deposits = await AccountTransaction.findAll({
    where: { txnDate: date, type: 'DEPOSIT', postedBy: officerIds },
    include: [{ model: Account, as: 'account', attributes: ['id', 'accountNo', 'type'], required: true, include: [{ model: Customer, as: 'customer', attributes: ['id', 'firstName', 'lastName'] }] }, { model: User, as: 'poster', attributes: ['id', 'name'] }],
    order: [['id', 'ASC']],
    transaction,
  });
  for (const d of deposits) out.get(d.postedBy).own.push(depositItem(d));
  return out;
}

const takerInclude = { model: User, as: 'taker', attributes: ['id', 'name'] };
const included = (rec, account) => rec.others.filter((o) => (account?.includedIds ?? []).includes(o.repaymentId));
/** Receipts were added, reversed or changed after the account was taken. */
const changedSince = (rec, account) => {
  const now = byMethod([...rec.own, ...included(rec, account)]);
  return account.lines.some((l) => l.recorded !== now[l.method]);
};

/** Every loan officer in reach for a day: recorded, accounted for, and who has yet to account. */
export async function dayAccounts(user, { date = today(), branchId, officerId } = {}) {
  const branch = branchOf(user) ?? branchId ?? null;
  const accounts = await CollectionAccount.findAll({ where: { date, ...(branch && { branchId: branch }), ...(officerId && { officerId }) }, include: [takerInclude] });
  const byOfficer = new Map(accounts.map((a) => [a.officerId, a]));
  const officers = await User.findAll({
    where: { [Op.or]: [{ role: await portfolioRoleCodes(), ...(branch && { branchId: branch }), ...(officerId && { id: officerId }) }, { id: [...byOfficer.keys()] }] },
    attributes: ['id', 'name', 'active', 'branchId'],
    include: [{ model: Branch, as: 'branch', attributes: ['id', 'name'] }],
    order: [['name', 'ASC']],
  });
  const records = await recordedFor(officers.map((o) => o.id), date);
  const rows = [];
  for (const o of officers) {
    const rec = records.get(o.id);
    const account = byOfficer.get(o.id) ?? null;
    if (!o.active && !account && !rec.own.length) continue;
    const items = [...rec.own, ...included(rec, account)];
    rows.push({
      officerId: o.id,
      officer: o.name,
      branch: o.branch?.name ?? null,
      receipts: items.length,
      recorded: total(items),
      methods: byMethod(items),
      loans: total(items.filter((i) => i.repaymentId)),
      savings: total(items.filter((i) => !i.repaymentId)), // susu and savings deposits
      byOthers: total(rec.others) - total(included(rec, account)),
      declared: account?.declared ?? null,
      difference: account ? account.declared - total(items) : null,
      status: account ? (changedSince(rec, account) ? 'CHANGED' : account.status) : items.length ? 'WAITING' : 'NONE',
      notes: account?.notes ?? null,
      takenBy: account?.taker?.name ?? null,
      takenAt: account?.updatedAt ?? null,
    });
  }
  const taken = rows.filter((r) => r.declared != null);
  return {
    date,
    rows,
    totals: {
      recorded: sum(rows.map((r) => r.recorded)),
      methods: Object.fromEntries(ACCOUNT_METHODS.map((m) => [m, sum(rows.map((r) => r.methods[m]))])),
      declared: sum(taken.map((r) => r.declared)),
      difference: sum(taken.map((r) => r.difference)),
      waiting: rows.filter((r) => r.status === 'WAITING').length,
      waitingAmount: sum(rows.filter((r) => r.status === 'WAITING').map((r) => r.recorded)),
      taken: taken.length,
    },
  };
}

async function loadOfficer(user, officerId, transaction) {
  const branch = branchOf(user);
  const officer = await User.findByPk(officerId, { attributes: ['id', 'name', 'role', 'branchId'], include: [{ model: Branch, as: 'branch', attributes: ['id', 'name'] }], transaction });
  if (!officer || !(await portfolioRoleCodes()).includes(officer.role)) throw notFound('Loan officer');
  if (branch && officer.branchId !== branch) throw forbidden('This loan officer belongs to another branch');
  return officer;
}

/** One officer's day: the receipts to check against, and the account if it has been taken. */
export async function accountDetail(user, officerId, date = today()) {
  const officer = await loadOfficer(user, officerId);
  const rec = (await recordedFor([officer.id], date)).get(officer.id);
  const account = await CollectionAccount.findOne({ where: { officerId: officer.id, date }, include: [takerInclude] });
  return { date, officer: { id: officer.id, name: officer.name, branch: officer.branch?.name ?? null }, receipts: rec.own, others: rec.others, account, changed: account ? changedSince(rec, account) : false };
}

/** Take (or correct) an officer's account for a day. */
export async function takeAccount(req, officerId, { date, declared, include = [], recordedSeen, notes }) {
  if (Number(officerId) === req.user.id) throw forbidden('Someone else must take your account');
  await sequelize.transaction(async (transaction) => {
    const officer = await loadOfficer(req.user, officerId, transaction);
    const before = await findForUpdate(CollectionAccount, { officerId: officer.id, date }, { transaction });
    const was = before && { recorded: before.recorded, declared: before.declared, status: before.status, notes: before.notes, takenBy: before.takenBy };
    const rec = (await recordedFor([officer.id], date, transaction)).get(officer.id);
    const chosen = rec.others.filter((o) => include.includes(o.repaymentId));
    const items = [...rec.own, ...chosen];
    const recorded = total(items);
    if (chosen.length !== new Set(include).size || recorded !== recordedSeen) throw conflict('The receipts for this day have changed since you opened it. Check the new figures and save again.', 'RECORDS_CHANGED');
    const recordedBy = byMethod(items);
    const lines = ACCOUNT_METHODS.map((method) => ({ method, recorded: recordedBy[method], declared: declared[method] }));
    const handed = sum(lines.map((l) => l.declared));
    const difference = handed - recorded;
    const status = lines.every((l) => l.declared === l.recorded) ? 'AGREED' : difference < 0 ? 'SHORT' : difference > 0 ? 'OVER' : 'METHOD';
    if (status !== 'AGREED' && !notes) throw badRequest('Explain the difference in the notes');
    const values = { branchId: officer.branchId, lines, includedIds: chosen.map((o) => o.repaymentId), receiptCount: items.length, recorded, declared: handed, difference, status, notes: notes ?? null, takenBy: req.user.id };
    const account = before ? await before.update(values, { transaction }) : await CollectionAccount.create({ officerId: officer.id, date, ...values }, { transaction });
    await audit(req, before ? 'collection_account.change' : 'collection_account.take', 'CollectionAccount', account.id, { officer: officer.name, date, recorded, declared: handed, difference, status, notes: notes ?? null, ...(was && { was }) }, transaction);
  });
  return accountDetail(req.user, officerId, date);
}

/** Accounts taken, newest first. */
export async function accountHistory(user, q) {
  const branch = branchOf(user) ?? q.branchId ?? null;
  const where = {
    ...(branch && { branchId: branch }),
    ...(q.officerId && { officerId: q.officerId }),
    ...((q.from || q.to) && { date: { ...(q.from && { [Op.gte]: q.from }), ...(q.to && { [Op.lte]: q.to }) } }),
    ...(q.differences && { status: { [Op.ne]: 'AGREED' } }),
  };
  return CollectionAccount.findAndCountAll({ where, include: [takerInclude, { model: User, as: 'officer', attributes: ['id', 'name'] }, { model: Branch, as: 'branch', attributes: ['id', 'name'] }], order: [['date', 'DESC'], ['id', 'DESC']], ...pageOpts(q) });
}
