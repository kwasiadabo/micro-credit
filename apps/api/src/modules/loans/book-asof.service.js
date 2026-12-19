/**
 * The loan book as it stood at the end of a past day: which loans were running, and each one's position then.
 *
 * Today's schedule is the starting point; the payments made after the day are taken back off it, instalment by
 * instalment and component by component, and the arrears rules are applied as of that day. Penalties are the one
 * thing that cannot be wound back (they are charged as a running total), so `arrearsExPenalty` leaves unpaid
 * penalties out of the arrears for the day.
 */
import { Op } from 'sequelize';
import { isDefaulter, loanPosition } from '@mc/shared';
import { today } from '../../lib/time.js';
import { Loan, LoanSchedule, Repayment, RepaymentAllocation } from '../../models/index.js';
import { toEngine } from './loans.service.js';

/** Queries `ids` a thousand at a time (a long list is more than SQL Server takes in one go). */
export async function inBatches(ids, find) {
  const out = [];
  for (let i = 0; i < ids.length; i += 1000) out.push(...(await find(ids.slice(i, i + 1000))));
  return out;
}

/** Loans running at the end of `asOf`: paid out by then and not yet closed, restructured or written off. */
export const runningOn = (asOf) => ({
  disbursementDate: { [Op.lte]: asOf },
  [Op.or]: [{ status: 'ACTIVE' }, { status: ['CLOSED', 'RESTRUCTURED'], closedDate: { [Op.gt]: asOf } }, { status: 'WRITTEN_OFF', writtenOffDate: { [Op.gt]: asOf } }],
});

/**
 * Each loan running at the end of `asOf` (matching `where`), as { loan, pos, defaulted }.
 * pos is shared loanPosition() for that day. Options: include and attributes for the Loan query.
 */
export async function bookAsOf(asOf, where = {}, { include, attributes } = {}) {
  const loans = await Loan.findAll({ where: { ...where, ...runningOn(asOf) }, include, attributes, order: [['disbursementDate', 'ASC'], ['id', 'ASC']] });
  const ids = loans.map((l) => l.id);
  const schedules = await inBatches(ids, (loanId) => LoanSchedule.findAll({ where: { loanId } }));
  const later = await inBatches(ids, (loanId) => Repayment.findAll({ attributes: ['id'], where: { loanId, reversed: false, isRecovery: false, paymentDate: { [Op.gt]: asOf } }, raw: true }));
  const allocations = await inBatches(later.map((r) => r.id), (repaymentId) => RepaymentAllocation.findAll({ where: { repaymentId } }));
  const paidLater = new Map();
  for (const a of allocations) {
    const p = paidLater.get(a.scheduleId) ?? paidLater.set(a.scheduleId, {}).get(a.scheduleId);
    const k = `${a.component.toLowerCase()}Paid`;
    p[k] = (p[k] ?? 0) + a.amount;
  }
  const byLoan = new Map();
  for (const s of schedules) {
    const row = toEngine(s);
    for (const [k, v] of Object.entries(paidLater.get(s.id) ?? {})) row[k] -= v;
    (byLoan.get(s.loanId) ?? byLoan.set(s.loanId, []).get(s.loanId)).push(row);
  }
  return loans.map((loan) => {
    const pos = loanPosition(byLoan.get(loan.id) ?? [], asOf);
    return { loan, pos, arrearsExPenalty: pos.arrears.total - pos.arrears.penalty, defaulted: isDefaulter(pos.daysPastDue, loan.terms?.defaultDpdThreshold ?? 30) };
  });
}

/**
 * Applications waiting at the end of `asOf`: pending (applied, not yet approved, turned down or paid out) and
 * awaiting disbursement (approved, not yet paid out). Today's figures come from the loans' status.
 */
export async function pipelineOn(asOf, where = {}) {
  if (asOf >= today()) {
    return { pending: await Loan.count({ where: { ...where, status: 'PENDING' } }), approved: await Loan.count({ where: { ...where, status: 'APPROVED' } }) };
  }
  const endOfDay = new Date(`${asOf}T23:59:59.999Z`); // Accra keeps GMT all year
  const notYet = (field) => ({ [Op.or]: [{ [field]: null }, { [field]: { [Op.gt]: endOfDay } }] });
  const notPaidOut = { [Op.or]: [{ disbursementDate: null }, { disbursementDate: { [Op.gt]: asOf } }] };
  return {
    pending: await Loan.count({ where: { ...where, applicationDate: { [Op.lte]: asOf }, [Op.and]: [notYet('approvedAt'), notYet('rejectedAt'), notPaidOut] } }),
    approved: await Loan.count({ where: { ...where, approvedAt: { [Op.lte]: endOfDay }, [Op.and]: [notYet('rejectedAt'), notPaidOut] } }),
  };
}
