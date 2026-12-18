/**
 * Payroll: a monthly run computes every active employee's payslip (PAYE, SSNIT tiers, other deductions).
 * Approval (by someone other than the preparer) books the payroll; paying it books the net salaries.
 *
 *   Approve   Dr Salaries (gross) + Employer SSNIT     Cr PAYE payable, SSNIT payable (tier 1), Tier 2 payable,
 *                                                       Payroll deductions payable, Net salaries payable
 *   Pay       Dr Net salaries payable                  Cr cash / bank
 *   PAYE, SSNIT and tier 2 are paid over with payment vouchers against their payable accounts.
 *   A loan officer's collection shortage taken from pay (when agreed) is credited to Cash shortages and overages
 *   instead of Payroll deductions payable, and clears the shortage.
 */
import { Op } from 'sequelize';
import { computePayslip } from '@mc/shared';
import { badRequest, conflict, forbidden, notFound } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { findForUpdate } from '../../lib/locking.js';
import { today } from '../../lib/time.js';
import { sequelize, Employee, GlAccount, PayrollRun, Payslip } from '../../models/index.js';
import { postJournal, systemAccount } from '../accounting/gl.service.js';
import { financeSettings } from './settings.js';
import { commissionFor } from '../performance/performance.service.js';
import { releaseShortages, settleShortagesFromPayroll, shortageDeduction, shortagesForPay, shortageWithheld } from '../collections/shortages.service.js';

const periodEnd = (period) => new Date(Date.UTC(Number(period.slice(0, 4)), Number(period.slice(5, 7)), 0)).toISOString().slice(0, 10);

export async function createRun(req, { period }) {
  return sequelize.transaction(async (transaction) => {
    if (period > today().slice(0, 7)) throw badRequest('You can only run payroll for this month or earlier');
    if (await PayrollRun.findOne({ where: { period }, transaction })) throw conflict(`There is already a payroll for ${period}`, 'DUPLICATE_PERIOD');
    const end = periodEnd(period);
    const start = `${period}-01`;
    const commission = await commissionFor(period, transaction); // approved officer commission for the month
    const staff = await Employee.findAll({
      where: { active: true, [Op.and]: [{ [Op.or]: [{ startDate: null }, { startDate: { [Op.lte]: end } }] }, { [Op.or]: [{ endDate: null }, { endDate: { [Op.gte]: start } }] }] },
      order: [['staffNo', 'ASC']],
      transaction,
    });
    // Staff are captured in the employee register first; only those whose pay has been set are on the payroll.
    const employees = staff.filter((e) => e.basicSalary > 0 || (e.allowances ?? []).length || (e.userId && commission.get(e.userId)));
    if (!employees.length) throw badRequest(staff.length ? 'No active employee has pay set yet: set each one\'s salary under Payroll → Pay' : 'No active employees for this month');
    const { payroll } = await financeSettings(transaction);
    const run = await PayrollRun.create({ period, status: 'DRAFT', rates: payroll, createdBy: req.user?.id ?? null }, { transaction }); // null = prepared by the schedule
    const owed = await shortagesForPay(employees.map((e) => e.userId).filter(Boolean), transaction); // collection shortages agreed to come from pay
    const slips = [];
    for (const e of employees) {
      const allowances = [...(e.allowances ?? []), ...(e.userId && commission.get(e.userId) ? [{ name: 'Commission', amount: commission.get(e.userId), taxable: true }] : [])];
      let deductions = e.deductions ?? [];
      let p = computePayslip({ basicSalary: e.basicSalary, allowances, deductions, ssnitExempt: e.ssnitExempt }, payroll);
      // Never more than leaves the net pay at zero; the rest waits for the next payroll.
      const shortage = e.userId && owed.get(e.userId) ? await shortageDeduction(owed.get(e.userId), p.net, run.id, transaction) : null;
      if (shortage) {
        deductions = [...deductions, shortage];
        p = computePayslip({ basicSalary: e.basicSalary, allowances, deductions, ssnitExempt: e.ssnitExempt }, payroll);
      }
      slips.push({ runId: run.id, employeeId: e.id, branchId: e.branchId, allowances, deductions, ...p });
    }
    await Payslip.bulkCreate(slips, { transaction });
    const sum = (k) => slips.reduce((a, s) => a + s[k], 0);
    await run.update({ totalGross: sum('gross'), totalSsnitEmployee: sum('ssnitEmployee'), totalSsnitEmployer: sum('ssnitEmployer'), totalPaye: sum('paye'), totalDeductions: sum('otherDeductions'), totalNet: sum('net') }, { transaction });
    await audit(req, 'payroll.create', 'PayrollRun', run.id, { period, employees: slips.length }, transaction);
    return run;
  });
}

export async function deleteRun(req, id) {
  return sequelize.transaction(async (transaction) => {
    const run = await findForUpdate(PayrollRun, { id }, { transaction });
    if (!run) throw notFound('Payroll');
    if (run.status !== 'DRAFT') throw conflict('Only a draft payroll can be discarded', 'INVALID_STATUS');
    await releaseShortages(run.id, transaction);
    await Payslip.destroy({ where: { runId: run.id }, transaction });
    await run.destroy({ transaction });
    await audit(req, 'payroll.discard', 'PayrollRun', id, { period: run.period }, transaction);
  });
}

export async function approveRun(req, id) {
  return sequelize.transaction(async (transaction) => {
    const run = await findForUpdate(PayrollRun, { id }, { transaction });
    if (!run) throw notFound('Payroll');
    if (run.status !== 'DRAFT') throw conflict(`This payroll is ${run.status.toLowerCase()}`, 'INVALID_STATUS');
    if (run.createdBy === req.user.id) throw forbidden('A payroll must be approved by someone other than the person who prepared it');
    const slips = await Payslip.findAll({ where: { runId: run.id }, transaction });
    const keys = ['SALARIES', 'SSNIT_EXPENSE', 'PAYE_PAYABLE', 'SSNIT_PAYABLE', 'TIER2_PAYABLE', 'PAYROLL_DEDUCTIONS', 'SALARIES_PAYABLE', 'CASH_VARIANCE'];
    const acc = Object.fromEntries(await Promise.all(keys.map(async (k) => [k, await systemAccount(k, transaction)])));
    const byBranch = new Map();
    for (const s of slips) {
      const b = byBranch.get(s.branchId) ?? byBranch.set(s.branchId, { gross: 0, employer: 0, paye: 0, tier1: 0, tier2: 0, other: 0, shortage: 0, net: 0 }).get(s.branchId);
      const shortage = shortageWithheld(s);
      b.gross += s.gross; b.employer += s.ssnitEmployer; b.paye += s.paye; b.tier1 += s.tier1; b.tier2 += s.tier2; b.other += s.otherDeductions - shortage; b.shortage += shortage; b.net += s.net;
    }
    const lines = [];
    for (const [branchId, b] of byBranch) {
      lines.push(
        { account: acc.SALARIES, branchId, debit: b.gross },
        { account: acc.SSNIT_EXPENSE, branchId, debit: b.employer },
        { account: acc.PAYE_PAYABLE, branchId, credit: b.paye },
        { account: acc.SSNIT_PAYABLE, branchId, credit: b.tier1 },
        { account: acc.TIER2_PAYABLE, branchId, credit: b.tier2 },
        { account: acc.PAYROLL_DEDUCTIONS, branchId, credit: b.other },
        { account: acc.CASH_VARIANCE, branchId, credit: b.shortage },
        { account: acc.SALARIES_PAYABLE, branchId, credit: b.net },
      );
    }
    const date = periodEnd(run.period) > today() ? today() : periodEnd(run.period);
    const journal = await postJournal({ date, sourceType: 'PAYROLL', sourceId: run.id, narration: `Payroll for ${run.period}`, lines, userId: run.createdBy, approvedBy: req.user.id }, transaction);
    await run.update({ status: 'APPROVED', approvedBy: req.user.id, approvedAt: new Date(), journalId: journal?.id ?? null }, { transaction });
    await settleShortagesFromPayroll(run, slips, req.user.id, transaction);
    await audit(req, 'payroll.approve', 'PayrollRun', run.id, { period: run.period, net: run.totalNet }, transaction);
    return run;
  });
}

export async function payRun(req, id, { cashAccountId, date, reference }) {
  return sequelize.transaction(async (transaction) => {
    const run = await findForUpdate(PayrollRun, { id }, { transaction });
    if (!run) throw notFound('Payroll');
    if (run.status !== 'APPROVED') throw conflict('Approve the payroll before paying it', 'INVALID_STATUS');
    const cash = await GlAccount.findByPk(cashAccountId, { transaction });
    if (!cash || !cash.isCash) throw badRequest('Choose the bank or cash account the salaries are paid from');
    const d = date ?? today();
    if (d > today()) throw badRequest('The payment date cannot be in the future');
    const slips = await Payslip.findAll({ where: { runId: run.id }, transaction });
    const payable = await systemAccount('SALARIES_PAYABLE', transaction);
    const byBranch = new Map();
    for (const s of slips) byBranch.set(s.branchId, (byBranch.get(s.branchId) ?? 0) + s.net);
    const lines = [];
    for (const [branchId, net] of byBranch) lines.push({ account: payable, branchId, debit: net }, { account: cash, branchId, credit: net });
    const journal = await postJournal({ date: d, sourceType: 'PAYROLL_PAYMENT', sourceId: run.id, narration: `Net salaries for ${run.period}`, reference: reference ?? null, lines, userId: req.user.id, approvedBy: req.user.id }, transaction);
    await run.update({ status: 'PAID', paidDate: d, paidBy: req.user.id, paymentJournalId: journal.id }, { transaction });
    await audit(req, 'payroll.pay', 'PayrollRun', run.id, { net: run.totalNet }, transaction);
    return run;
  });
}

// --- Monthly schedule and alerts ---------------------------------------------------------------------
const ghs = (m) => `GH¢${(m / 100).toLocaleString('en-GH', { minimumFractionDigits: 2 })}`;
const monthName = (p) => new Date(`${p}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const prevPeriod = (iso) => { const d = new Date(`${iso.slice(0, 7)}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - 1); return d.toISOString().slice(0, 7); };

/** Text the people who run payroll (once per message: `key`). */
async function alertPayrollStaff(key, body) {
  const { roleCodesWith } = await import('../../lib/roles.js');
  const { queueSms } = await import('../sms/sms.service.js');
  const { User } = await import('../../models/index.js');
  const staff = await User.findAll({ where: { role: await roleCodesWith('payroll.manage'), active: true, phone: { [Op.ne]: null } } });
  for (const u of staff) await queueSms({ customer: { id: null, firstName: u.name, phone: u.phone, smsOptOut: false }, event: 'PAYROLL', body, dedupeKey: `payroll:${key}:${u.id}` });
  return staff.length;
}

/** What the month's payroll needs next, for the dashboard banner and the alerts. */
export async function payrollStatus(asOf = today()) {
  const { payroll } = await financeSettings();
  const period = asOf.slice(0, 7);
  const day = Number(asOf.slice(8, 10));
  const run = await PayrollRun.findOne({ where: { period } });
  const last = await PayrollRun.findOne({ where: { period: prevPeriod(asOf) } });
  const out = { period, settings: { autoPrepare: payroll.autoPrepare, prepareDay: payroll.prepareDay, payDay: payroll.payDay }, run: run && { id: run.id, status: run.status, totalNet: run.totalNet, preparedBySchedule: !run.createdBy }, actions: [] };
  if (!run && day >= payroll.prepareDay) out.actions.push({ kind: 'PREPARE', text: `Payroll for ${monthName(period)} has not been prepared` });
  if (run?.status === 'DRAFT') out.actions.push({ kind: 'APPROVE', text: `Payroll for ${monthName(period)} (${ghs(run.totalNet)} net) is ready for approval`, late: day >= payroll.payDay });
  if (run?.status === 'APPROVED') out.actions.push({ kind: 'PAY', text: `Payroll for ${monthName(period)} is approved: record the payment of ${ghs(run.totalNet)}`, late: day >= payroll.payDay });
  if (last && ['APPROVED', 'PAID'].includes(last.status) && day >= payroll.remindStatutoryDay && day <= 15) {
    out.actions.push({ kind: 'STATUTORY', text: `PAYE (${ghs(last.totalPaye)}) for ${monthName(last.period)} is due to GRA by the 15th, and SSNIT by the 14th` });
  }
  return out;
}

/**
 * Daily (07:00, worker): on the prepare day the system prepares the month's payroll from the employee records
 * (approved commission included). Someone with payroll responsibility then approves it — which posts the salary
 * costs and the amounts owed — and records the payment. They are texted when it is ready, on pay day if it is
 * still waiting, and before PAYE and SSNIT fall due.
 */
export async function payrollDaily(asOf = today()) {
  const { payroll } = await financeSettings();
  const period = asOf.slice(0, 7);
  const day = Number(asOf.slice(8, 10));
  let run = await PayrollRun.findOne({ where: { period } });
  if (payroll.autoPrepare && !run && day >= payroll.prepareDay) {
    try {
      run = await createRun({ user: null, ip: 'scheduler' }, { period });
      await alertPayrollStaff(`prepared:${period}`, `Payroll for ${monthName(period)} has been prepared: ${ghs(run.totalNet)} net pay. Please check and approve it under Finance > Payroll.`);
    } catch (err) {
      await alertPayrollStaff(`failed:${period}`, `Payroll for ${monthName(period)} could not be prepared automatically: ${err.message}`);
      return { prepared: false, error: err.message };
    }
  }
  if (run && run.status !== 'PAID' && day >= payroll.payDay) {
    await alertPayrollStaff(`late:${period}:${run.status}`, `Reminder: payroll for ${monthName(period)} is ${run.status === 'DRAFT' ? 'still waiting for approval' : 'approved but not yet paid'}. Pay day was the ${payroll.payDay}th.`);
  }
  const last = await PayrollRun.findOne({ where: { period: prevPeriod(asOf) } });
  if (last && ['APPROVED', 'PAID'].includes(last.status) && day === payroll.remindStatutoryDay) {
    await alertPayrollStaff(`statutory:${last.period}`, `Reminder: PAYE of ${ghs(last.totalPaye)} for ${monthName(last.period)} is due to GRA by the 15th, and SSNIT tier 1 by the 14th.`);
  }
  return { prepared: !!run, status: run?.status ?? null };
}
