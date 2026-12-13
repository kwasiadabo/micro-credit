/**
 * Today's collections (or another day's): everything received from customers so far, against what was due, for the
 * people who take the officers' daily accounts. Put together from the daily accounts, the collection sheet and the
 * day's payments, so every figure agrees with those screens.
 */
import { Op } from 'sequelize';
import { sum } from '@mc/shared';
import env from '../../config/env.js';
import { portfolioRoleCodes } from '../../lib/roles.js';
import { today } from '../../lib/time.js';
import { Account, AccountTransaction, Branch, Customer, Loan, Repayment, User } from '../../models/index.js';
import { ACCOUNT_METHODS, branchOf, byMethod, dayAccounts, depositItem, repaymentItem, total } from './accounts.service.js';
import { collectionSheet } from './collections.service.js';

const customer = { model: Customer, as: 'customer', attributes: ['id', 'firstName', 'lastName', 'officerId'] };
const branchModel = { model: Branch, as: 'branch', attributes: ['id', 'name'] };
const STILL_SHOWN = 10;

/**
 * Every payment dated `date` in the branch (null = all), newest first, whoever entered it. With an officer: what
 * they entered, and what their own customers paid (at the office, say).
 */
async function paymentsOf(date, branch, officerId) {
  const inBranch = branch ? { where: { branchId: branch } } : {};
  const repayments = await Repayment.findAll({
    where: { paymentDate: date, reversed: false, method: ACCOUNT_METHODS },
    include: [{ model: Loan, as: 'loan', attributes: ['id', 'loanNo', 'officerId', 'branchId'], required: true, ...inBranch, include: [customer, branchModel] }, { model: User, as: 'receiver', attributes: ['id', 'name', 'role'] }],
  });
  const deposits = await AccountTransaction.findAll({
    where: { txnDate: date, type: 'DEPOSIT' },
    include: [{ model: Account, as: 'account', attributes: ['id', 'accountNo', 'type', 'branchId'], required: true, ...inBranch, include: [customer, branchModel] }, { model: User, as: 'poster', attributes: ['id', 'name', 'role'] }],
  });
  const officerRoles = await portfolioRoleCodes();
  const who = (u, b) => ({ recordedById: u?.id ?? null, byOfficer: officerRoles.includes(u?.role), branchId: b?.id ?? null, branch: b?.name ?? null });
  const theirs = (enteredBy, customersOfficer) => !officerId || enteredBy === officerId || customersOfficer === officerId;
  return [
    ...repayments.filter((r) => theirs(r.receivedBy, r.loan.officerId)).map((r) => ({ ...repaymentItem(r), customerId: r.loan.customer?.id, ...who(r.receiver, r.loan.branch) })),
    ...deposits.filter((d) => theirs(d.postedBy, d.account.customer?.officerId)).map((d) => ({ ...depositItem(d), customerId: d.account.customer?.id, ...who(d.poster, d.account.branch) })),
  ].sort((a, b) => b.recordedAt - a.recordedAt);
}

const dayOf = new Intl.DateTimeFormat('en-CA', { timeZone: env.TZ_BUSINESS, year: 'numeric', month: '2-digit', day: '2-digit' });
const hourOf = new Intl.DateTimeFormat('en-GB', { timeZone: env.TZ_BUSINESS, hour: '2-digit', hourCycle: 'h23' });

/** Amount received in each hour, from the first to the last hour with a payment (at least 08:00 to 17:00). */
function byHour(payments, date) {
  const hours = new Map();
  let otherDay = 0; // dated this day but entered on another
  for (const p of payments) {
    if (dayOf.format(p.recordedAt) !== date) { otherDay += p.amount; continue; }
    const h = Number(hourOf.format(p.recordedAt));
    const x = hours.get(h) ?? { amount: 0, payments: 0 };
    hours.set(h, { amount: x.amount + p.amount, payments: x.payments + 1 });
  }
  const from = Math.min(8, ...hours.keys());
  const to = Math.max(17, ...hours.keys());
  return { otherDay, hours: Array.from({ length: to - from + 1 }, (_, i) => ({ hour: from + i, amount: 0, payments: 0, ...hours.get(from + i) })) };
}

/** Due that day (with arrears brought forward) and what came in against it, for some rows of the collection sheet. */
function against(rows) {
  const due = sum(rows.map((r) => r.toCollect));
  const paid = sum(rows.map((r) => Math.min(r.collected, r.toCollect)));
  const owing = rows.filter((r) => r.toCollect > 0);
  const people = (list) => new Set(list.map((r) => r.customerId)).size;
  return { due, dueToday: sum(rows.map((r) => r.dueToday)), arrears: sum(rows.map((r) => r.arrears)), paidOfDue: paid, remaining: due - paid, rate: due ? Math.round((paid / due) * 10000) / 100 : null, customersDue: people(owing), customersPaid: people(owing.filter((r) => r.collected > 0)) };
}

export async function todaysCollections(user, { date = today(), branchId, officerId } = {}) {
  const branch = branchOf(user) ?? branchId ?? null;
  const payments = await paymentsOf(date, branch, officerId);
  const accounts = await dayAccounts(user, { date, branchId, officerId });
  const sheet = await collectionSheet(user, { date, branchId, officerId });

  const officers = accounts.rows
    .map((o) => ({ ...o, ...against(sheet.rows.filter((r) => r.officerId === o.officerId)), lastAt: payments.find((p) => p.recordedById === o.officerId)?.recordedAt ?? null }))
    .sort((a, b) => b.recorded - a.recorded || b.due - a.due || a.officer.localeCompare(b.officer));

  // Not handed over yet: officers who haven't accounted, and what came in after an account was taken.
  const pending = officers
    .filter((o) => o.status === 'WAITING' || o.status === 'CHANGED')
    .map((o) => o.recorded - (o.declared ?? 0))
    .filter((left) => left > 0);

  const branches = new Map();
  const branchRow = (name) => branches.get(name) ?? branches.set(name, { branch: name, payments: [], rows: [] }).get(name);
  for (const p of payments) branchRow(p.branch ?? '—').payments.push(p);
  for (const r of sheet.rows) branchRow(r.branch ?? '—').rows.push(r);

  const loans = payments.filter((p) => p.repaymentId);
  return {
    date,
    totals: {
      collected: total(payments),
      payments: payments.length,
      customers: new Set(payments.map((p) => p.customerId)).size,
      methods: byMethod(payments),
      loans: total(loans),
      susu: total(payments.filter((p) => p.kind === 'SUSU')),
      savings: total(payments.filter((p) => p.kind === 'SAVINGS')),
      byOfficers: total(payments.filter((p) => p.byOfficer)),
      byOffice: total(payments.filter((p) => !p.byOfficer)),
      waiting: pending.length,
      waitingAmount: sum(pending),
      ...against(sheet.rows),
    },
    ...byHour(payments, date),
    officers,
    branches: [...branches.values()].map((b) => ({ branch: b.branch, collected: total(b.payments), payments: b.payments.length, ...against(b.rows) })).sort((a, b) => b.collected - a.collected || a.branch.localeCompare(b.branch)),
    payments,
    unpaid: sheet.rows.filter((r) => r.remaining > 0).sort((a, b) => b.remaining - a.remaining).slice(0, STILL_SHOWN)
      .map(({ loanId, loanNo, customerId, customer: name, phone, officer, dueToday, arrears, daysPastDue, remaining }) => ({ loanId, loanNo, customerId, customer: name, phone, officer, dueToday, arrears, daysPastDue, remaining })),
    unpaidCount: sheet.rows.filter((r) => r.remaining > 0).length,
  };
}
