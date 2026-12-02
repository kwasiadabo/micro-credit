/**
 * Payroll: a monthly run computes every active employee's payslip (PAYE, SSNIT tiers, other deductions).
 * Approval (by someone other than the preparer) books the payroll; paying it books the net salaries.
 *
 *   Approve   Dr Salaries (gross) + Employer SSNIT     Cr PAYE payable, SSNIT payable (tier 1), Tier 2 payable,
 *                                                       Payroll deductions payable, Net salaries payable
 *   Pay       Dr Net salaries payable                  Cr cash / bank
 *   PAYE, SSNIT and tier 2 are paid over with payment vouchers against their payable accounts.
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

const periodEnd = (period) => new Date(Date.UTC(Number(period.slice(0, 4)), Number(period.slice(5, 7)), 0)).toISOString().slice(0, 10);

export async function createRun(req, { period }) {
  return sequelize.transaction(async (transaction) => {
    if (period > today().slice(0, 7)) throw badRequest('You can only run payroll for this month or earlier');
    if (await PayrollRun.findOne({ where: { period }, transaction })) throw conflict(`There is already a payroll for ${period}`, 'DUPLICATE_PERIOD');
    const end = periodEnd(period);
    const start = `${period}-01`;
    const employees = await Employee.findAll({
      where: { active: true, [Op.and]: [{ [Op.or]: [{ startDate: null }, { startDate: { [Op.lte]: end } }] }, { [Op.or]: [{ endDate: null }, { endDate: { [Op.gte]: start } }] }] },
      order: [['staffNo', 'ASC']],
      transaction,
    });
    if (!employees.length) throw badRequest('No active employees for this month');
    const { payroll } = await financeSettings(transaction);
    const run = await PayrollRun.create({ period, status: 'DRAFT', rates: payroll, createdBy: req.user.id }, { transaction });
    const commission = await commissionFor(period, transaction); // approved officer commission for the month
    const slips = employees.map((e) => {
      const allowances = [...(e.allowances ?? []), ...(e.userId && commission.get(e.userId) ? [{ name: 'Commission', amount: commission.get(e.userId), taxable: true }] : [])];
      const p = computePayslip({ basicSalary: e.basicSalary, allowances, deductions: e.deductions ?? [], ssnitExempt: e.ssnitExempt }, payroll);
      return { runId: run.id, employeeId: e.id, branchId: e.branchId, allowances, deductions: e.deductions ?? [], ...p };
    });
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
    const keys = ['SALARIES', 'SSNIT_EXPENSE', 'PAYE_PAYABLE', 'SSNIT_PAYABLE', 'TIER2_PAYABLE', 'PAYROLL_DEDUCTIONS', 'SALARIES_PAYABLE'];
    const acc = Object.fromEntries(await Promise.all(keys.map(async (k) => [k, await systemAccount(k, transaction)])));
    const byBranch = new Map();
    for (const s of slips) {
      const b = byBranch.get(s.branchId) ?? byBranch.set(s.branchId, { gross: 0, employer: 0, paye: 0, tier1: 0, tier2: 0, other: 0, net: 0 }).get(s.branchId);
      b.gross += s.gross; b.employer += s.ssnitEmployer; b.paye += s.paye; b.tier1 += s.tier1; b.tier2 += s.tier2; b.other += s.otherDeductions; b.net += s.net;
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
        { account: acc.SALARIES_PAYABLE, branchId, credit: b.net },
      );
    }
    const date = periodEnd(run.period) > today() ? today() : periodEnd(run.period);
    const journal = await postJournal({ date, sourceType: 'PAYROLL', sourceId: run.id, narration: `Payroll for ${run.period}`, lines, userId: run.createdBy, approvedBy: req.user.id }, transaction);
    await run.update({ status: 'APPROVED', approvedBy: req.user.id, approvedAt: new Date(), journalId: journal.id }, { transaction });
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
