/**
 * Daily accounts: at the end of the day each loan officer accounts for the money they collected. A manager, the
 * accountant or an administrator enters what is handed over by method, and it is checked against what was recorded.
 *
 * Recorded = loan repayments, recoveries and susu/savings deposits dated that day and entered by the officer (not
 * reversed). Repayments of the officer's customers entered by office staff are listed apart: the person taking the
 * account ticks those the officer collected. Nothing is posted to the ledger: receipts already put the money in the
 * branch's accounts, and the cash count deals with a shortage that is never made good.
 */
import { Op, fn, col } from 'sequelize';
import { addDays, companyWide, displayDate, portfolioOnly, sum } from '@mc/shared';
import { AppError, badRequest, conflict, forbidden, notFound } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { findForUpdate } from '../../lib/locking.js';
import { pageOpts } from '../../lib/pagination.js';
import { portfolioRoleCodes } from '../../lib/roles.js';
import { today } from '../../lib/time.js';
import { opsSettings } from '../ops/settings.js';
import { syncShortage } from './shortages.service.js';
import { syncOverage } from './overages.service.js';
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
    await syncShortage(account, transaction); // a short account is money the officer owes
    await syncOverage(account, transaction); // more handed over than recorded: to be accounted for, refunded or kept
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

// --- Days not accounted for --------------------------------------------------------------------------------------
/**
 * Days on which loan officers took money themselves (repayments by cash, MoMo, bank or cheque, and susu/savings
 * deposits) but nobody has taken their account. [{ officerId, officer, branchId, branch, date, receipts, recorded }],
 * oldest first. Defaults to the last 31 days up to yesterday.
 */
export async function unaccountedDays({ branchId = null, officerIds = null, from, to } = {}, transaction) {
  const end = to ?? addDays(today(), -1);
  const start = from ?? addDays(end, -30);
  if (start > end) return [];
  const officers = await User.findAll({
    where: { role: await portfolioRoleCodes(), ...(branchId && { branchId }), ...(officerIds && { id: officerIds }) },
    attributes: ['id', 'name', 'branchId', 'phone'],
    include: [{ model: Branch, as: 'branch', attributes: ['id', 'name'] }],
    transaction,
  });
  if (!officers.length) return [];
  const ids = officers.map((o) => o.id);
  const days = new Map(); // `${officerId}|${date}` -> { receipts, recorded }
  const add = (officerId, date, count, amount) => {
    const k = `${officerId}|${String(date).slice(0, 10)}`;
    const d = days.get(k) ?? days.set(k, { receipts: 0, recorded: 0 }).get(k);
    d.receipts += Number(count); d.recorded += Number(amount);
  };
  const repayments = await Repayment.findAll({
    where: { receivedBy: ids, paymentDate: { [Op.between]: [start, end] }, reversed: false, method: ACCOUNT_METHODS },
    attributes: ['receivedBy', 'paymentDate', [fn('COUNT', col('id')), 'count'], [fn('SUM', col('amount')), 'amount']],
    group: ['receivedBy', 'paymentDate'],
    raw: true,
    transaction,
  });
  for (const r of repayments) add(r.receivedBy, r.paymentDate, r.count, r.amount);
  const deposits = await AccountTransaction.findAll({
    where: { postedBy: ids, txnDate: { [Op.between]: [start, end] }, type: 'DEPOSIT' },
    attributes: ['postedBy', 'txnDate', [fn('COUNT', col('id')), 'count'], [fn('SUM', col('amount')), 'amount']],
    group: ['postedBy', 'txnDate'],
    raw: true,
    transaction,
  });
  for (const d of deposits) add(d.postedBy, d.txnDate, d.count, d.amount);
  if (!days.size) return [];
  const taken = await CollectionAccount.findAll({ where: { officerId: ids, date: { [Op.between]: [start, end] } }, attributes: ['officerId', 'date'], raw: true, transaction });
  for (const a of taken) days.delete(`${a.officerId}|${String(a.date).slice(0, 10)}`);
  const byId = new Map(officers.map((o) => [o.id, o]));
  return [...days.entries()]
    .map(([k, d]) => {
      const [officerId, date] = k.split('|');
      const o = byId.get(Number(officerId));
      return { officerId: o.id, officer: o.name, branchId: o.branchId, branch: o.branch?.name ?? null, phone: o.phone ?? null, date, ...d };
    })
    .sort((a, b) => a.date.localeCompare(b.date) || a.officer.localeCompare(b.officer));
}

/** Missed days in reach of someone who takes daily accounts (the dashboard warning and the Missed days tab). */
export async function missedAccounts(user, { branchId, officerId } = {}) {
  const branch = branchOf(user) ?? branchId ?? null;
  const rows = (await unaccountedDays({ branchId: branch, officerIds: officerId ? [officerId] : null })).map(({ phone, ...r }) => r);
  const { collections } = await opsSettings();
  return {
    rows,
    officers: new Set(rows.map((r) => r.officerId)).size,
    total: sum(rows.map((r) => r.recorded)),
    oldest: rows[0]?.date ?? null,
    block: collections.blockAfterDays != null ? { afterDays: collections.blockAfterDays, since: collections.blockSince } : null,
  };
}

/** The oldest day this loan officer must account for before taking more money, or null. */
export async function blockingDay(user, transaction) {
  const { collections: c } = await opsSettings(transaction);
  if (c.blockAfterDays == null || !c.blockSince) return null;
  if (!(await portfolioRoleCodes()).includes(user.role)) return null;
  const to = addDays(today(), -c.blockAfterDays - 1); // a day may stay open for blockAfterDays days
  const floor = addDays(today(), -90);
  const from = c.blockSince > floor ? c.blockSince : floor;
  const [first] = await unaccountedDays({ officerIds: [user.id], from, to }, transaction);
  return first?.date ?? null;
}

/** Operations settings → collections.blockAfterDays: a loan officer with an old day not accounted for may not collect. */
export async function assertMayCollect(user, transaction) {
  const day = await blockingDay(user, transaction);
  if (day) throw new AppError(403, 'ACCOUNT_OVERDUE', `Your collections of ${displayDate(day)} have not been accounted for. Hand them over to your branch manager (Daily accounts) before taking more payments.`);
}

// --- Evening text to the people who take daily accounts ----------------------------------------------------------
const ghsText = (m) => `GH¢${(m / 100).toLocaleString('en-GH', { minimumFractionDigits: 2 })}`;
let eveningDone = null; // the date the evening text went out (the SMS dedupe key stops a repeat after a restart)

/**
 * After Operations settings → collections.eveningAt (Ghana time): text each branch's managers (holders of the
 * Daily accounts permission in the branch, else head office) the loan officers who have not accounted for today,
 * and any earlier days still open. Run from the worker's minute job; does nothing until it is time, once a day.
 */
export async function eveningAccountsAlert(now = new Date()) {
  const { roleCodesWith, roleOf } = await import('../../lib/roles.js');
  const { queueSms } = await import('../sms/sms.service.js');
  const env = (await import('../../config/env.js')).default;
  const date = today();
  if (eveningDone === date) return null;
  const { collections: c, sms } = await opsSettings();
  if (!c.eveningAlert || !sms.enabled) return null;
  const time = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: env.TZ_BUSINESS }).format(now);
  if (time < (c.eveningAt ?? '18:00')) return null;
  eveningDone = date;
  const open = await unaccountedDays({ from: addDays(date, -30), to: date });
  if (!open.length) return { branches: 0, texts: 0 };
  const takers = await User.findAll({ where: { role: await roleCodesWith('collections.account'), active: true, phone: { [Op.ne]: null } }, attributes: ['id', 'name', 'phone', 'role', 'branchId'] });
  const headOffice = takers.filter((u) => roleOf(u.role).scope === 'COMPANY');
  const byBranch = new Map();
  for (const r of open) (byBranch.get(r.branchId) ?? byBranch.set(r.branchId, []).get(r.branchId)).push(r);
  let texts = 0;
  for (const [branchId, rows] of byBranch) {
    const local = takers.filter((u) => roleOf(u.role).scope === 'BRANCH' && u.branchId === branchId);
    const to = local.length ? local : headOffice;
    const todays = rows.filter((r) => r.date === date);
    const older = rows.filter((r) => r.date < date);
    const parts = [];
    if (todays.length) parts.push(`Not yet accounted today: ${todays.map((r) => `${r.officer} ${ghsText(r.recorded)}`).join(', ')}.`);
    if (older.length) {
      const officers = [...new Set(older.map((r) => r.officer))];
      parts.push(`Earlier days still open: ${older.length} (${officers.slice(0, 4).join(', ')}${officers.length > 4 ? ' and others' : ''}).`);
    }
    const body = `Daily accounts${rows[0].branch ? `, ${rows[0].branch}` : ''}: ${parts.join(' ')} Take them in SikaDesk, Daily accounts.`.slice(0, 480);
    for (const u of to) {
      const m = await queueSms({ customer: { id: null, firstName: u.name, phone: u.phone, smsOptOut: false }, event: 'ACCOUNTS', body, dedupeKey: `accounts-evening:${date}:${branchId ?? 0}:${u.id}` });
      if (m) texts += 1;
    }
  }
  return { branches: byBranch.size, texts };
}

/** Tests: let the evening text run again. */
export const resetEveningAlert = () => { eveningDone = null; };
