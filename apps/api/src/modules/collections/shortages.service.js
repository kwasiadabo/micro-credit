/**
 * Shortage register: when a loan officer's daily account comes out short (in total, or in cash alone), the shortfall
 * is money the officer owes.
 * It stays open until it is paid back (cash, MoMo, bank, or from the officer's pay when that was agreed) or written
 * off with a reason.
 *
 * The shortage itself is booked by the branch cash count (Dr Cash shortages and overages, Cr cash). Money paid
 * back reverses that expense:   Dr cash / MoMo / bank (or, through payroll, the salary withheld)   Cr Cash shortages
 * and overages. A write-off posts nothing: the expense simply stays.
 */
import { Op } from 'sequelize';
import { companyWide, portfolioOnly, sum } from '@mc/shared';
import { badRequest, conflict, forbidden, notFound } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { findForUpdate } from '../../lib/locking.js';
import { pageOpts } from '../../lib/pagination.js';
import { today } from '../../lib/time.js';
import { sequelize, Branch, CollectionAccount, OfficerShortage, ShortageRecovery, User } from '../../models/index.js';
import { paymentAccount, postJournal, systemAccount } from '../accounting/gl.service.js';

export const RECOVERY_METHODS = ['CASH', 'MOBILE_MONEY', 'BANK_TRANSFER'];
const ghs = (m) => `GH₵${(m / 100).toLocaleString('en-GH', { minimumFractionDigits: 2 })}`;

/** Owed now. */
export const outstanding = (s) => Math.max(0, s.amount - s.recovered - s.waived);

/** Status from the amounts (a shortage in a draft payroll stays IN_PAYROLL until the payroll is approved or discarded). */
function statusOf(s) {
  if (s.amount === 0) return 'CANCELLED';
  if (outstanding(s) > 0) return s.payrollRunId ? 'IN_PAYROLL' : 'OPEN';
  return s.recovered === 0 ? 'WAIVED' : 'CLEARED';
}

function branchScope(user) {
  if (portfolioOnly(user)) throw forbidden('Shortages are handled by a manager or the accountant');
  return companyWide(user) ? null : user.branchId ?? -1;
}

/**
 * What a daily account puts on the registers. Short: the total shortfall, or the cash shortfall alone if larger
 * (cash missing can't be made up by more mobile money or bank shown). Over: whatever makes over − short equal the
 * account's difference. Cash 80 short with mobile money 80 over → 80 short and 80 over; fixing the receipt that was
 * keyed with the wrong method and taking the account again clears both.
 */
export function registerAmounts(account) {
  const cash = (account.lines ?? []).find((l) => l.method === 'CASH');
  const cashShort = cash ? Math.max(0, cash.recorded - cash.declared) : 0;
  const short = Math.max(0, -account.difference, cashShort);
  return { short, over: short + account.difference };
}

/** Called when a daily account is taken or corrected: keep the shortage in step with it. */
export async function syncShortage(account, transaction) {
  const owed = registerAmounts(account).short;
  const s = await findForUpdate(OfficerShortage, { accountId: account.id }, { transaction });
  if (!s) {
    if (owed > 0) await OfficerShortage.create({ officerId: account.officerId, branchId: account.branchId, accountId: account.id, date: account.date, amount: owed, status: 'OPEN' }, { transaction });
    return;
  }
  if (s.amount === owed) return;
  if (s.payrollRunId) throw conflict('This shortage is being taken from a draft payroll. Discard that payroll (or wait until it is approved) before correcting the account.', 'SHORTAGE_IN_PAYROLL');
  const settled = s.recovered + s.waived;
  if (owed < settled) throw conflict(`${ghs(settled)} of this shortage has already been paid back or written off, so the account cannot be corrected to a smaller shortage.`, 'SHORTAGE_SETTLED');
  const next = { amount: owed, recovered: s.recovered, waived: s.waived, payrollRunId: null };
  const status = statusOf(next);
  await s.update({ amount: owed, status, closedAt: status === 'OPEN' ? null : s.closedAt ?? new Date() }, { transaction });
}

const include = [
  { model: User, as: 'officer', attributes: ['id', 'name'] },
  { model: Branch, as: 'branch', attributes: ['id', 'name'] },
  { model: CollectionAccount, as: 'account', attributes: ['id', 'date', 'recorded', 'declared', 'notes'] },
];

/** The register, newest first, with each officer's total owed. */
export async function listShortages(user, q = {}) {
  const branch = branchScope(user) ?? q.branchId ?? null;
  const open = ['OPEN', 'IN_PAYROLL'];
  const where = {
    ...(branch && { branchId: branch }),
    ...(q.officerId && { officerId: q.officerId }),
    ...(q.status === 'OWED' ? { status: open } : q.status ? { status: q.status } : { status: { [Op.ne]: 'CANCELLED' } }),
    ...((q.from || q.to) && { date: { ...(q.from && { [Op.gte]: q.from }), ...(q.to && { [Op.lte]: q.to }) } }),
  };
  const { rows, count } = await OfficerShortage.findAndCountAll({ where, include, order: [['date', 'DESC'], ['id', 'DESC']], ...pageOpts(q) });
  // Per officer, over everything in reach (not just this page).
  const all = await OfficerShortage.findAll({ where: { ...(branch && { branchId: branch }), ...(q.officerId && { officerId: q.officerId }), status: { [Op.ne]: 'CANCELLED' } }, include: [include[0], include[1]] });
  const byOfficer = new Map();
  for (const s of all) {
    const o = byOfficer.get(s.officerId) ?? byOfficer.set(s.officerId, { officerId: s.officerId, officer: s.officer?.name ?? null, branch: s.branch?.name ?? null, count: 0, short: 0, recovered: 0, waived: 0, owed: 0, open: 0, lastDate: null }).get(s.officerId);
    o.count += 1; o.short += s.amount; o.recovered += s.recovered; o.waived += s.waived; o.owed += outstanding(s);
    if (open.includes(s.status)) o.open += 1;
    if (!o.lastDate || s.date > o.lastDate) o.lastDate = s.date;
  }
  const officers = [...byOfficer.values()].sort((a, b) => b.owed - a.owed || b.short - a.short);
  return { rows: rows.map((s) => ({ ...s.toJSON(), owed: outstanding(s) })), count, officers, totals: { owed: sum(officers.map((o) => o.owed)), short: sum(officers.map((o) => o.short)), recovered: sum(officers.map((o) => o.recovered)), waived: sum(officers.map((o) => o.waived)) } };
}

async function loadShortage(user, id, transaction) {
  const branch = branchScope(user);
  const s = await findForUpdate(OfficerShortage, { id }, { transaction });
  if (!s) throw notFound('Shortage');
  if (branch && s.branchId !== branch) throw forbidden('This shortage belongs to another branch');
  if (s.officerId === user.id) throw forbidden('Someone else must deal with your own shortage');
  return s;
}

export async function shortageDetail(user, id) {
  const branch = branchScope(user);
  const s = await OfficerShortage.findByPk(id, { include: [...include, { model: ShortageRecovery, as: 'recoveries', include: [{ model: User, as: 'recorder', attributes: ['id', 'name'] }] }], order: [[{ model: ShortageRecovery, as: 'recoveries' }, 'id', 'ASC']] });
  if (!s || (branch && s.branchId !== branch)) throw notFound('Shortage');
  return { ...s.toJSON(), owed: outstanding(s) };
}

/** The officer paid some or all of it back. */
export async function recordRecovery(req, id, { amount, method, date = today(), reference, bankAccountId, notes }) {
  if (date > today()) throw badRequest('The date cannot be in the future');
  await sequelize.transaction(async (transaction) => {
    const s = await loadShortage(req.user, id, transaction);
    if (s.status !== 'OPEN') throw conflict(s.status === 'IN_PAYROLL' ? 'This shortage is being taken from a draft payroll' : `This shortage is ${s.status.toLowerCase()}`, 'INVALID_STATUS');
    if (amount > outstanding(s)) throw badRequest(`Only ${ghs(outstanding(s))} is owed`);
    const recovery = await ShortageRecovery.create({ shortageId: s.id, date, amount, method, reference: reference ?? null, bankAccountId: bankAccountId ?? null, notes: notes ?? null, recordedBy: req.user.id }, { transaction });
    const officer = await User.findByPk(s.officerId, { attributes: ['name'], transaction });
    const journal = await postJournal({
      date,
      branchId: s.branchId,
      sourceType: 'SHORTAGE',
      sourceId: s.id,
      narration: `Shortage of ${s.date} paid back by ${officer?.name ?? 'loan officer'}`,
      lines: [
        { account: await paymentAccount(method, { branchId: s.branchId, bankAccountId }, transaction), debit: amount },
        { account: await systemAccount('CASH_VARIANCE', transaction), credit: amount },
      ],
      userId: req.user.id,
    }, transaction);
    if (journal) await recovery.update({ journalId: journal.id }, { transaction });
    const next = { amount: s.amount, recovered: s.recovered + amount, waived: s.waived };
    const status = statusOf(next);
    await s.update({ recovered: next.recovered, status, closedAt: status === 'OPEN' ? null : new Date() }, { transaction });
    await audit(req, 'shortage.recover', 'OfficerShortage', s.id, { officer: officer?.name, date: s.date, amount, method, owed: outstanding(next) }, transaction);
  });
  return shortageDetail(req.user, id);
}

/** Write off what is still owed (needs a reason). Nothing is posted: the loss stays in Cash shortages and overages. */
export async function waiveShortage(req, id, { reason }) {
  if (!reason) throw badRequest('Give the reason for writing it off');
  await sequelize.transaction(async (transaction) => {
    const s = await loadShortage(req.user, id, transaction);
    if (s.status !== 'OPEN') throw conflict(s.status === 'IN_PAYROLL' ? 'This shortage is being taken from a draft payroll' : `This shortage is ${s.status.toLowerCase()}`, 'INVALID_STATUS');
    const amount = outstanding(s);
    await ShortageRecovery.create({ shortageId: s.id, date: today(), amount, method: 'WAIVER', notes: reason, recordedBy: req.user.id }, { transaction });
    const next = { amount: s.amount, recovered: s.recovered, waived: s.waived + amount };
    await s.update({ waived: next.waived, status: statusOf(next), closedAt: new Date() }, { transaction });
    await audit(req, 'shortage.waive', 'OfficerShortage', s.id, { date: s.date, amount, reason }, transaction);
  });
  return shortageDetail(req.user, id);
}

/** Take (or stop taking) what is owed from the officer's next payroll; tick only with the officer's written agreement. */
export async function setFromPay(req, id, { fromPay }) {
  await sequelize.transaction(async (transaction) => {
    const s = await loadShortage(req.user, id, transaction);
    if (s.status !== 'OPEN') throw conflict(s.status === 'IN_PAYROLL' ? 'This shortage is already in a draft payroll; discard the payroll to change it' : `This shortage is ${s.status.toLowerCase()}`, 'INVALID_STATUS');
    await s.update({ fromPay }, { transaction });
    await audit(req, 'shortage.from_pay', 'OfficerShortage', s.id, { date: s.date, fromPay }, transaction);
  });
  return shortageDetail(req.user, id);
}

// --- Payroll ---------------------------------------------------------------------------------------------------
/** Open shortages to take from pay, by user id, oldest first. */
export async function shortagesForPay(userIds, transaction) {
  const out = new Map();
  if (!userIds.length) return out;
  const rows = await OfficerShortage.findAll({ where: { officerId: userIds, status: 'OPEN', fromPay: true }, order: [['date', 'ASC'], ['id', 'ASC']], transaction });
  for (const s of rows) (out.get(s.officerId) ?? out.set(s.officerId, []).get(s.officerId)).push(s);
  return out;
}

/** A payslip deduction for up to `room` of these shortages; marks them as in the payroll. */
export async function shortageDeduction(shortages, room, runId, transaction) {
  const items = [];
  let left = room;
  for (const s of shortages) {
    if (left <= 0) break;
    const amount = Math.min(outstanding(s), left);
    if (amount <= 0) continue;
    items.push({ id: s.id, amount });
    left -= amount;
    await s.update({ payrollRunId: runId, status: 'IN_PAYROLL' }, { transaction });
  }
  if (!items.length) return null;
  return { name: 'Collection shortage', amount: sum(items.map((i) => i.amount)), kind: 'SHORTAGE', shortages: items };
}

/** A draft payroll was discarded: its shortages are open again. */
export async function releaseShortages(runId, transaction) {
  await OfficerShortage.update({ payrollRunId: null, status: 'OPEN' }, { where: { payrollRunId: runId }, transaction });
}

/** The payroll was approved: what it withheld pays the shortages back. */
export async function settleShortagesFromPayroll(run, slips, userId, transaction) {
  for (const slip of slips) {
    for (const d of slip.deductions ?? []) {
      if (d.kind !== 'SHORTAGE') continue;
      for (const item of d.shortages ?? []) {
        const s = await findForUpdate(OfficerShortage, { id: item.id }, { transaction });
        if (!s) continue;
        await ShortageRecovery.create({ shortageId: s.id, date: today(), amount: item.amount, method: 'PAYROLL', payrollRunId: run.id, journalId: run.journalId ?? null, reference: `Payroll ${run.period}`, recordedBy: userId }, { transaction });
        const next = { amount: s.amount, recovered: s.recovered + item.amount, waived: s.waived, payrollRunId: null };
        const status = statusOf(next);
        await s.update({ recovered: next.recovered, payrollRunId: null, status, closedAt: status === 'OPEN' ? null : new Date() }, { transaction });
      }
    }
  }
  // Anything still marked (e.g. a payslip edited by hand) goes back to open.
  await releaseShortages(run.id, transaction);
}

/** Withheld for shortages on these payslips, by branch. */
export function shortageWithheld(slip) {
  return sum((slip.deductions ?? []).filter((d) => d.kind === 'SHORTAGE').map((d) => d.amount));
}
