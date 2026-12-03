/**
 * Staff performance and officer commission.
 *
 * Performance (per loan officer, for a period): portfolio and PAR>30 now, loans disbursed, money collected
 * and the income in it, what fell due, collection rate, new customers, follow-up actions and promises.
 *
 * Commission (monthly): rate % × income collected (interest, charges and penalties) on the officer's loans
 * in the month, × a factor from their PAR>30: full up to `par30FullUpTo`, none from `par30ZeroFrom`, a straight
 * line in between. PAR is taken when the run is prepared. Approved by someone other than the preparer; an
 * approved run is added to that month's payroll as a taxable "Commission" allowance.
 */
import { Op } from 'sequelize';
import { commissionFactor, percentOf, companyWide, portfolioOnly } from '@mc/shared';
import { badRequest, conflict, forbidden, notFound } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { today } from '../../lib/time.js';
import { CollectionAction, CommissionRun, Customer, Loan, LoanSchedule, Repayment, User } from '../../models/index.js';
import { portfolioRoleCodes } from '../../lib/roles.js';
import { opsSettings } from '../ops/settings.js';

const range = (from, to) => ({ [Op.gte]: from, [Op.lte]: to });
const pct = (a, b) => (b ? Math.round((a / b) * 10000) / 100 : 0);

export async function officerPerformance(user, { from, to, branchId }) {
  const company = companyWide(user);
  const officers = await User.findAll({
    where: { role: await portfolioRoleCodes(), ...(portfolioOnly(user) ? { id: user.id } : !company ? { branchId: user.branchId } : branchId ? { branchId } : {}) },
    attributes: ['id', 'name', 'branchId', 'active'],
    order: [['name', 'ASC']],
  });
  const rows = [];
  for (const o of officers) {
    const active = await Loan.findAll({ where: { officerId: o.id, status: 'ACTIVE' }, attributes: ['id', 'principalOutstanding', 'daysPastDue'] });
    const portfolio = active.reduce((a, l) => a + l.principalOutstanding, 0);
    const par30 = active.filter((l) => l.daysPastDue > 30).reduce((a, l) => a + l.principalOutstanding, 0);
    const disbursed = await Loan.findAll({ where: { officerId: o.id, disbursementDate: range(from, to), migratedAt: null, disbursementMethod: { [Op.ne]: 'RESTRUCTURE' } }, attributes: ['principal'] });
    const reps = await Repayment.findAll({ where: { paymentDate: range(from, to), reversed: false, isRecovery: false, method: { [Op.ne]: 'TOP_UP' } }, include: [{ model: Loan, as: 'loan', where: { officerId: o.id }, attributes: [] }], attributes: ['amount', 'interestPaid', 'chargesPaid', 'penaltyPaid'] });
    const collected = reps.reduce((a, r) => a + r.amount, 0);
    const income = reps.reduce((a, r) => a + r.interestPaid + r.chargesPaid + r.penaltyPaid, 0);
    const due = await LoanSchedule.findAll({ where: { dueDate: range(from, to) }, include: [{ model: Loan, as: 'loan', where: { officerId: o.id, status: { [Op.in]: ['ACTIVE', 'CLOSED'] } }, attributes: [] }], attributes: ['principalDue', 'interestDue', 'chargesDue'] });
    const expected = due.reduce((a, r) => a + r.principalDue + r.interestDue + r.chargesDue, 0);
    const newCustomers = await Customer.count({ where: { officerId: o.id, createdAt: { [Op.gte]: new Date(`${from}T00:00:00Z`), [Op.lt]: new Date(`${to}T23:59:59Z`) } } });
    const actions = await CollectionAction.findAll({ where: { createdBy: o.id, createdAt: { [Op.gte]: new Date(`${from}T00:00:00Z`), [Op.lte]: new Date(`${to}T23:59:59Z`) } }, attributes: ['promiseStatus'] });
    rows.push({
      officerId: o.id, officer: o.name, active: o.active, loans: active.length, portfolio, par30, par30Pct: pct(par30, portfolio),
      disbursedCount: disbursed.length, disbursedAmount: disbursed.reduce((a, l) => a + l.principal, 0),
      collected, income, expected, collectionRate: pct(collected, expected), newCustomers,
      followUps: actions.length, promisesKept: actions.filter((a) => a.promiseStatus === 'KEPT').length, promisesBroken: actions.filter((a) => a.promiseStatus === 'BROKEN').length,
    });
  }
  return rows;
}

const monthRange = (period) => {
  const [y, m] = period.split('-').map(Number);
  return { from: `${period}-01`, to: new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10) };
};

export async function createCommissionRun(req, { period }) {
  if (period > today().slice(0, 7)) throw badRequest('Commission can be prepared for this month or earlier');
  if (await CommissionRun.findOne({ where: { period } })) throw conflict(`Commission for ${period} has already been prepared`, 'DUPLICATE_PERIOD');
  const rules = (await opsSettings()).commission;
  const perf = await officerPerformance({ scope: 'COMPANY' }, monthRange(period));
  const lines = perf.filter((p) => p.active || p.income).map((p) => {
    const factor = commissionFactor(p.par30Pct, rules);
    const amount = Math.round(percentOf(p.income, String(rules.ratePct)) * factor);
    return { officerId: p.officerId, officer: p.officer, collected: p.collected, income: p.income, par30Pct: p.par30Pct, ratePct: rules.ratePct, factor, amount };
  });
  const run = await CommissionRun.create({ period, status: 'DRAFT', lines, total: lines.reduce((a, l) => a + l.amount, 0), rules, createdBy: req.user.id });
  await audit(req, 'commission.create', 'CommissionRun', run.id, { period, total: run.total });
  return run;
}

export async function approveCommissionRun(req, id) {
  const run = await CommissionRun.findByPk(id);
  if (!run) throw notFound('Commission');
  if (run.status !== 'DRAFT') throw conflict('This commission is already approved', 'INVALID_STATUS');
  if (run.createdBy === req.user.id) throw forbidden('Commission must be approved by someone other than the person who prepared it');
  await run.update({ status: 'APPROVED', approvedBy: req.user.id, approvedAt: new Date() });
  await audit(req, 'commission.approve', 'CommissionRun', run.id, { total: run.total });
  return run;
}

/** Approved commission for a payroll month, by user id (for officers set up as employees). */
export async function commissionFor(period, transaction) {
  const run = await CommissionRun.findOne({ where: { period, status: 'APPROVED' }, transaction });
  return new Map((run?.lines ?? []).filter((l) => l.amount > 0).map((l) => [l.officerId, l.amount]));
}
