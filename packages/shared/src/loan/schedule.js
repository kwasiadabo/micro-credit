import { sum } from '../money.js';
import { defaultFirstDueDate, generateDueDates, graceEndDate, toIso } from './calendar.js';
import { computeCharges } from './charges.js';
import { getInterestMethod } from './interest.js';

/**
 * Build a repayment schedule.
 *
 * terms = {
 *   principal (minor), ratePct, rateBasis, interestMethod = 'FLAT', frequency, instalments,
 *   disbursementDate (ISO), firstRepaymentDate? (ISO — optional override), graceDays = 0 (grace length),
 *   graceUnit = 'DAYS' | 'WEEKS' | 'MONTHS', daysInYear = 365,
 *   charges = [ …product charge definitions ]
 * }
 *
 * Returns { rows, totals, firstDueDate, maturityDate, netDisbursement, charges }.
 */
export function buildSchedule(terms, calendar) {
  const {
    principal,
    frequency,
    instalments,
    disbursementDate,
    firstRepaymentDate,
    graceDays = 0,
    graceUnit = 'DAYS',
    interestMethod = 'FLAT',
    charges = [],
  } = terms;

  if (!Number.isSafeInteger(principal) || principal <= 0) throw new RangeError('Principal must be a positive amount');
  const start = toIso(disbursementDate);
  // Repayments start after the (interest-free) grace period: first instalment one period after it ends.
  const graceEnd = graceEndDate(start, graceDays, graceUnit);
  const anchor = firstRepaymentDate ? toIso(firstRepaymentDate) : defaultFirstDueDate(graceEnd, frequency, calendar);
  if (anchor <= start) throw new RangeError('First repayment date must be after the disbursement date');

  const { totalInterest, principalParts, interestParts } = getInterestMethod(interestMethod).split(terms);
  const charge = computeCharges({ principal, charges, principalParts, interestParts });
  const dates = generateDueDates(anchor, frequency, instalments, calendar);

  let balance = principal;
  const rows = dates.map((dueDate, i) => {
    balance -= principalParts[i];
    const principalDue = principalParts[i];
    const interestDue = interestParts[i];
    const chargesDue = charge.perInstalment[i];
    return {
      instalmentNo: i + 1,
      dueDate,
      principalDue,
      interestDue,
      chargesDue,
      totalDue: principalDue + interestDue + chargesDue,
      principalBalance: balance,
    };
  });

  const totals = {
    principal,
    interest: totalInterest,
    instalmentCharges: sum(rows.map((r) => r.chargesDue)),
    upfrontCharges: charge.upfrontDeducted + charge.upfrontPaid,
    repayable: sum(rows.map((r) => r.totalDue)),
  };
  totals.costOfCredit = totals.interest + totals.instalmentCharges + totals.upfrontCharges;

  return {
    rows,
    totals,
    graceEndDate: graceEnd,
    firstDueDate: dates[0],
    maturityDate: dates[dates.length - 1],
    netDisbursement: principal - charge.upfrontDeducted,
    charges: charge,
  };
}
