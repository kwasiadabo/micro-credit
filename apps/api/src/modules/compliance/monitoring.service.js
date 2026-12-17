/**
 * Transaction monitoring (Anti-Money Laundering Act; BoG framework 4.9). Rules run at end of day (and on demand)
 * over recent activity and raise alerts for compliance to review: clear (with reasons) or escalate to a suspicious
 * transaction report. Thresholds are in Compliance settings → monitoring.
 *
 *   STRUCTURING         several cash payments in by one customer within `windowDays`, each under the cash
 *                       transaction threshold, together reaching it (splitting to avoid the report)
 *   LARGE_REPAYMENT     one repayment of at least `largeRepaymentPct`% of the loan's principal (and at least
 *                       `largeRepaymentFrom`), received in the window
 *   EARLY_PAYOFF        a loan paid off within the first `earlyPayoffPct`% of its term
 *   FREQUENT_REVERSALS  a staff member who reversed `reversalsPerStaff` or more repayments in 30 days
 *   SHARED_PHONE        one phone number on `sharedPhone` or more active customers (linked or duplicate profiles)
 *   SHARED_ADDRESS      one address on `sharedAddress` or more active customers
 */
import { Op } from 'sequelize';
import { MONITORING_RULE_LABELS, addDays } from '@mc/shared';
import { audit } from '../../lib/audit.js';
import { badRequest, notFound } from '../../lib/errors.js';
import { today } from '../../lib/time.js';
import { scopeWhere } from '../../middleware/auth.js';
import { Account, AccountTransaction, Branch, Customer, Loan, MonitoringAlert, Repayment, User } from '../../models/index.js';
import { phoneForms } from '../customers/duplicates.js';
import { raiseSuspicion } from './compliance.service.js';
import { complianceSettings } from './settings.js';

const name = (c) => [c.firstName, c.lastName].filter(Boolean).join(' ');
const ghs = (v) => `GH¢${(v / 100).toLocaleString('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const daysBetween = (a, b) => Math.round((new Date(b) - new Date(a)) / 86_400_000);

/** Raise an alert unless the same finding (`key`) was raised before. Returns 1 when raised. */
async function raise(alert) {
  if (await MonitoringAlert.findOne({ where: { key: alert.key }, attributes: ['id'] })) return 0;
  await MonitoringAlert.create({ ...alert, details: alert.details.slice(0, 1000) });
  return 1;
}

async function structuring(asOf, m, ctrThreshold) {
  const from = addDays(asOf, -(m.windowDays - 1));
  const range = { [Op.between]: [from, asOf] };
  const byCustomer = new Map();
  const add = (customer, branchId, amount, date, ref) => {
    if (!customer || amount >= ctrThreshold) return; // one payment at the threshold is reported anyway
    const x = byCustomer.get(customer.id) ?? { customer, branchId, total: 0, items: [] };
    x.total += amount;
    x.items.push({ date, ref, amount });
    byCustomer.set(customer.id, x);
  };
  const reps = await Repayment.findAll({ where: { method: 'CASH', reversed: false, paymentDate: range }, attributes: ['receiptNo', 'amount', 'paymentDate'], include: [{ model: Loan, as: 'loan', attributes: ['id', 'branchId'], include: [{ model: Customer, as: 'customer', attributes: ['id', 'firstName', 'lastName', 'customerNo'] }] }] });
  for (const r of reps) add(r.loan.customer, r.loan.branchId, r.amount, r.paymentDate, r.receiptNo);
  const deps = await AccountTransaction.findAll({ where: { type: 'DEPOSIT', txnDate: range }, attributes: ['id', 'amount', 'txnDate'], include: [{ model: Account, as: 'account', attributes: ['accountNo', 'branchId'], include: [{ model: Customer, as: 'customer', attributes: ['id', 'firstName', 'lastName', 'customerNo'] }] }] });
  for (const d of deps) add(d.account.customer, d.account.branchId, d.amount, d.txnDate, d.account.accountNo);
  let n = 0;
  for (const x of byCustomer.values()) {
    if (x.items.length < 2 || x.total < ctrThreshold) continue;
    const last = x.items.map((i) => i.date).sort().at(-1);
    n += await raise({
      rule: 'STRUCTURING', key: `STRUCTURING:${x.customer.id}:${last}`, customerId: x.customer.id, branchId: x.branchId, alertDate: asOf, amount: x.total,
      details: `${name(x.customer)} paid in ${ghs(x.total)} cash in ${x.items.length} payments between ${from} and ${asOf}, each under the ${ghs(ctrThreshold)} reporting threshold.`,
      related: x.items,
    });
  }
  return n;
}

async function largeRepayments(asOf, m) {
  const from = addDays(asOf, -(m.windowDays - 1));
  const reps = await Repayment.findAll({
    where: { reversed: false, paymentDate: { [Op.between]: [from, asOf] }, amount: { [Op.gte]: m.largeRepaymentFrom } },
    attributes: ['id', 'receiptNo', 'amount', 'paymentDate', 'method'],
    include: [{ model: Loan, as: 'loan', attributes: ['id', 'loanNo', 'principal', 'branchId', 'customerId'], include: [{ model: Customer, as: 'customer', attributes: ['id', 'firstName', 'lastName'] }] }],
  });
  let n = 0;
  for (const r of reps) {
    if (r.amount * 100 < r.loan.principal * m.largeRepaymentPct) continue;
    n += await raise({
      rule: 'LARGE_REPAYMENT', key: `LARGE_REPAYMENT:${r.id}`, customerId: r.loan.customerId, loanId: r.loan.id, branchId: r.loan.branchId, alertDate: asOf, amount: r.amount,
      details: `${name(r.loan.customer)} paid ${ghs(r.amount)} (${r.method.toLowerCase().replace('_', ' ')}) on ${r.paymentDate}, receipt ${r.receiptNo}: ${Math.round((r.amount / r.loan.principal) * 100)}% of the ${ghs(r.loan.principal)} lent on ${r.loan.loanNo}. Ask where the money came from.`,
      related: [{ receiptNo: r.receiptNo, loanNo: r.loan.loanNo }],
    });
  }
  return n;
}

async function earlyPayoffs(asOf, m) {
  const from = addDays(asOf, -(m.windowDays - 1));
  const loans = await Loan.findAll({
    where: { status: 'CLOSED', closedDate: { [Op.between]: [from, asOf] }, disbursementDate: { [Op.ne]: null } },
    attributes: ['id', 'loanNo', 'principal', 'disbursementDate', 'maturityDate', 'closedDate', 'branchId', 'customerId', 'topUpOfLoanId'],
    include: [{ model: Customer, as: 'customer', attributes: ['id', 'firstName', 'lastName'] }],
  });
  let n = 0;
  for (const l of loans) {
    const term = daysBetween(l.disbursementDate, l.maturityDate);
    const used = daysBetween(l.disbursementDate, l.closedDate);
    if (!(term > 0) || used * 100 > term * m.earlyPayoffPct) continue;
    const topUp = await Loan.count({ where: { topUpOfLoanId: l.id } });
    if (topUp) continue; // settled by a top-up loan: not new money
    n += await raise({
      rule: 'EARLY_PAYOFF', key: `EARLY_PAYOFF:${l.id}`, customerId: l.customerId, loanId: l.id, branchId: l.branchId, alertDate: asOf, amount: l.principal,
      details: `${name(l.customer)} paid off ${l.loanNo} (${ghs(l.principal)}) on ${l.closedDate}, ${used} days into a ${term}-day loan. Ask where the money came from.`,
    });
  }
  return n;
}

async function frequentReversals(asOf, m) {
  const since = new Date(`${addDays(asOf, -29)}T00:00:00Z`);
  const rows = await Repayment.findAll({ where: { reversed: true, reversedAt: { [Op.gte]: since }, reversedBy: { [Op.ne]: null } }, attributes: ['reversedBy', 'receiptNo', 'amount'], include: [{ model: Loan, as: 'loan', attributes: ['branchId'] }] });
  const by = new Map();
  for (const r of rows) by.set(r.reversedBy, [...(by.get(r.reversedBy) ?? []), r]);
  let n = 0;
  for (const [staffId, list] of by) {
    if (list.length < m.reversalsPerStaff) continue;
    const u = await User.findByPk(staffId, { attributes: ['id', 'name', 'branchId'] });
    n += await raise({
      rule: 'FREQUENT_REVERSALS', key: `FREQUENT_REVERSALS:${staffId}:${asOf.slice(0, 7)}`, staffId, branchId: u?.branchId ?? list[0].loan?.branchId ?? null, alertDate: asOf,
      amount: list.reduce((a, r) => a + r.amount, 0),
      details: `${u?.name ?? 'A staff member'} reversed ${list.length} repayments in the last 30 days (${ghs(list.reduce((a, r) => a + r.amount, 0))}). Check the reasons.`,
      related: list.map((r) => ({ receiptNo: r.receiptNo, amount: r.amount })),
    });
  }
  return n;
}

async function sharedContacts(asOf, m) {
  const customers = await Customer.findAll({ where: { status: 'ACTIVE' }, attributes: ['id', 'customerNo', 'firstName', 'lastName', 'phone', 'altPhone', 'address', 'city', 'branchId'] });
  const phones = new Map();
  const addresses = new Map();
  for (const c of customers) {
    for (const p of new Set([c.phone, c.altPhone].filter(Boolean).map((x) => phoneForms(x).find((f) => /^0\d{9}$/.test(f)) ?? phoneForms(x)[0]).filter(Boolean))) phones.set(p, [...(phones.get(p) ?? []), c]);
    const a = [c.address, c.city].filter(Boolean).join(', ').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    if (a.length >= 8) addresses.set(a, [...(addresses.get(a) ?? []), c]);
  }
  const n = { SHARED_PHONE: 0, SHARED_ADDRESS: 0 };
  const raiseGroup = async (rule, value, list, label) => {
    const ids = [...new Set(list.map((c) => c.id))].sort((x, y) => x - y);
    n[rule] += await raise({
      rule, key: `${rule}:${value}:${ids.join(',')}`.slice(0, 150), customerId: ids[0], branchId: list[0].branchId, alertDate: asOf,
      details: `${ids.length} active customers share ${label} ${value}: ${list.map((c) => `${name(c)} (${c.customerNo})`).join(', ')}. Check they are different people and not one person borrowing under several names.`,
      related: list.map((c) => ({ id: c.id, customerNo: c.customerNo })),
    });
  };
  for (const [p, list] of phones) if (new Set(list.map((c) => c.id)).size >= m.sharedPhone) await raiseGroup('SHARED_PHONE', p, list, 'the phone');
  for (const [a, list] of addresses) if (list.length >= m.sharedAddress) await raiseGroup('SHARED_ADDRESS', a, list, 'the address');
  return n;
}

/** Run every rule for `asOf`. Returns how many new alerts each rule raised. */
export async function runMonitoring({ asOf = today() } = {}) {
  const s = await complianceSettings();
  const m = s.monitoring;
  const raised = {
    STRUCTURING: await structuring(asOf, m, s.ctrThreshold),
    LARGE_REPAYMENT: await largeRepayments(asOf, m),
    EARLY_PAYOFF: await earlyPayoffs(asOf, m),
    FREQUENT_REVERSALS: await frequentReversals(asOf, m),
    ...(await sharedContacts(asOf, m)),
  };
  return { asOf, raised, total: Object.values(raised).reduce((a, b) => a + b, 0) };
}

export async function listAlerts(req, { status, rule }) {
  const where = { ...scopeWhere(req.user, { officerField: null }) };
  if (status) where.status = status;
  if (rule) where.rule = rule;
  const rows = await MonitoringAlert.findAll({
    where,
    include: [
      { model: Customer, as: 'customer', attributes: ['id', 'customerNo', 'firstName', 'lastName'] },
      { model: Loan, as: 'loan', attributes: ['id', 'loanNo'] },
      { model: User, as: 'staff', attributes: ['id', 'name'] },
      { model: User, as: 'reviewer', attributes: ['id', 'name'] },
      { model: Branch, as: 'branch', attributes: ['id', 'name'] },
    ],
    order: [['id', 'DESC']],
    limit: 1000,
  });
  return rows.map((a) => ({ ...a.get({ plain: true }), ruleLabel: MONITORING_RULE_LABELS[a.rule] }));
}

/** Compliance decision: CLEARED (explained) or ESCALATED (a suspicious transaction report is opened). */
export async function reviewAlert(req, id, { decision, notes }) {
  const a = await MonitoringAlert.findByPk(id);
  if (!a) throw notFound('Alert');
  if (a.status !== 'OPEN') throw badRequest('This alert has already been reviewed');
  let report = null;
  if (decision === 'ESCALATED') {
    if (!a.customerId) throw badRequest('Escalate a staff alert through your internal procedures; clear it here with what was done');
    report = await raiseSuspicion(req, { customerId: a.customerId, loanId: a.loanId, grounds: `${MONITORING_RULE_LABELS[a.rule]}: ${a.details} Review: ${notes}`.slice(0, 2000), amount: a.amount });
  }
  await a.update({ status: decision, reviewedBy: req.user.id, reviewedAt: new Date(), reviewNotes: notes, suspiciousReportId: report?.id ?? null });
  await audit(req, 'monitoring.review', 'MonitoringAlert', a.id, { decision, notes, suspiciousReportId: report?.id });
  return { ...a.get({ plain: true }), reportNo: report?.reportNo ?? null };
}
