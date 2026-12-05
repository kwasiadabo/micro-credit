/**
 * Imported loans whose interest rate came in as a fraction (0.26 instead of 26): find them and correct each one
 * with Correct loan (rate × 100), so the schedule, payments and loan account follow. Penalties stay as imported.
 *
 *   basis PAID  the import gave "amount repaid so far": what had been repaid stays; the balance owed goes up.
 *   basis OWED  the import gave "balance still owed": that balance stays; the extra interest counts as repaid
 *               before the import.
 */
import { Op } from 'sequelize';
import { buildSchedule, sum } from '@mc/shared';
import { audit } from '../../lib/audit.js';
import { companyWide } from '@mc/shared';
import { Branch, Customer, Loan } from '../../models/index.js';
import { loadCalendar } from '../calendar/calendar.service.js';
import { engineTerms } from '../loans/loans.service.js';
import { correctLoan } from '../loans/correct.service.js';

const times100 = (r) => String(Math.round(Number(r) * 100 * 1e6) / 1e6);

/** Imported, running loans with a rate below `below` %, with what fixing them would give. */
export async function rateFixCandidates(req, { branchId, below = 1 }) {
  const where = { migratedAt: { [Op.ne]: null }, status: 'ACTIVE', ratePct: { [Op.lt]: below } };
  if (branchId) where.branchId = branchId;
  if (!companyWide(req.user)) where.branchId = req.user.branchId ?? -1;
  const loans = await Loan.findAll({
    where,
    include: [{ model: Customer, as: 'customer', attributes: ['id', 'customerNo', 'firstName', 'lastName'] }, { model: Branch, as: 'branch', attributes: ['id', 'name'] }],
    order: [['loanNo', 'ASC']],
  });
  const calendar = await loadCalendar();
  const rows = loans.map((l) => {
    const newRate = times100(l.ratePct);
    const plain = l.get({ plain: true });
    const s = buildSchedule(engineTerms({ ...plain, ratePct: newRate }, { disbursementDate: l.disbursementDate, firstRepaymentDate: l.requestedFirstRepaymentDate && l.requestedFirstRepaymentDate > l.disbursementDate ? l.requestedFirstRepaymentDate : null }, calendar), calendar);
    const extra = s.totals.repayable - l.totalRepayable;
    return {
      id: l.id, loanNo: l.loanNo, externalRef: l.externalRef, customer: `${l.customer.firstName} ${l.customer.lastName}`, customerNo: l.customer.customerNo, branch: l.branch?.name,
      rateBasis: l.rateBasis, rate: Number(l.ratePct), newRate: Number(newRate), principal: l.principal,
      repayable: l.totalRepayable, newRepayable: s.totals.repayable, interest: l.totalInterest, newInterest: s.totals.interest,
      balance: l.totalOutstanding,
      balanceIfPaidKept: l.totalOutstanding + extra, // basis PAID
      balanceIfOwedKept: l.totalOutstanding, // basis OWED
      paidBeforeImport: l.terms?.migration?.amountPaid ?? 0,
    };
  });
  return { rows, totals: { loans: rows.length, extraInterest: sum(rows.map((r) => r.newRepayable - r.repayable)) } };
}

/** Correct the chosen loans one by one; each succeeds or fails on its own. */
export async function applyRateFix(req, { loanIds, basis, reason }) {
  const results = [];
  for (const id of loanIds) {
    const l = await Loan.findByPk(id, { attributes: ['id', 'loanNo', 'ratePct', 'migratedAt', 'status'] });
    if (!l || !l.migratedAt || l.status !== 'ACTIVE' || Number(l.ratePct) >= 1) {
      results.push({ id, loanNo: l?.loanNo, ok: false, error: 'Not an imported running loan with a rate below 1%' });
      continue;
    }
    try {
      const r = await correctLoan(req, l.id, { ratePct: times100(l.ratePct), migrationBasis: basis, reason: `Imported rate ${Number(l.ratePct)}% was a fraction; corrected to ${times100(l.ratePct)}%. ${reason}` });
      results.push({ id, loanNo: l.loanNo, ok: true, rate: r.after.ratePct, repayable: r.after.repayable });
    } catch (err) {
      results.push({ id, loanNo: l.loanNo, ok: false, error: err.message });
    }
  }
  await audit(req, 'migration.rate_fix', 'Loan', null, { basis, reason, fixed: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).map((r) => ({ loanNo: r.loanNo, error: r.error })) });
  return { results, fixed: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length };
}
