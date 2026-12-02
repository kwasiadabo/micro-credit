import { buildSchedule, costOfCredit, toIso, upfrontDue } from '@mc/shared';
import { today } from '../../lib/time.js';
import { getSettings, loadCalendar } from '../calendar/calendar.service.js';
import { opsSettings } from '../ops/settings.js';
import { engineTerms } from './loans.service.js';
import { rates, requirementFor } from './upfront.service.js';

/**
 * Cost-of-credit disclosure for a loan (key facts statement, offer letter, agreement).
 * Before disbursement the schedule is worked out as if paid out today; afterwards it is rebuilt on the
 * actual dates, so the figures match what the customer signed for.
 */
export async function loanDisclosure(loan, transaction) {
  const [settings, calendar, ops] = await Promise.all([getSettings(transaction), loadCalendar(transaction), opsSettings(transaction)]);
  const disbursed = !!loan.disbursementDate;
  const disbursementDate = toIso(loan.disbursementDate ?? today());
  const schedule = buildSchedule(
    engineTerms(loan, { disbursementDate, firstRepaymentDate: disbursed ? loan.firstRepaymentDate : loan.requestedFirstRepaymentDate }, calendar),
    calendar,
  );
  const due = requirementFor(loan, settings);
  const processingFee = due.fee; // registration + software support fee: both cost the customer
  const cost = costOfCredit(schedule, { disbursementDate, processingFee, frequency: loan.frequency });
  return { schedule, cost, disbursementDate, estimated: !disbursed, processingFee, registrationFee: due.registrationFee, supportFee: due.supportFee, collateral: due.collateral, rebatePct: ops.settlement.rebatePct, settings };
}

/** Disclosure figures for an application form preview (no loan yet). */
export async function draftDisclosure(schedule, { principal, frequency, disbursementDate, collateralPct }) {
  const settings = await getSettings();
  const { fee } = upfrontDue(principal, rates({ terms: { collateralPct } }, settings));
  return costOfCredit(schedule, { disbursementDate: toIso(disbursementDate ?? today()), processingFee: fee, frequency });
}
