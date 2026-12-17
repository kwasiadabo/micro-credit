/**
 * Credit assessment at application: affordability (debt-to-income) and a credit score from the customer's
 * own repayment history, the latest credit bureau check, identity checks and savings.
 */
import { Op } from 'sequelize';
import { addDays, affordability, creditScore, daysBetween, monthlyEquivalent } from '@mc/shared';
import { today } from '../../lib/time.js';
import { conflict } from '../../lib/errors.js';
import { Account, CreditCheck, Loan, LoanSchedule } from '../../models/index.js';
import { complianceSettings } from '../compliance/settings.js';

/** Repayment record on the customer's earlier loans (instalments already due). */
export async function repaymentHistory(customerId, excludeLoanId, transaction) {
  const loans = await Loan.findAll({
    where: { customerId, status: ['ACTIVE', 'CLOSED', 'WRITTEN_OFF', 'RESTRUCTURED'], ...(excludeLoanId && { id: { [Op.ne]: excludeLoanId } }) },
    attributes: ['id', 'status'],
    transaction,
  });
  if (!loans.length) return null;
  const asOf = today();
  const rows = await LoanSchedule.findAll({ where: { loanId: loans.map((l) => l.id), dueDate: { [Op.lt]: asOf } }, attributes: ['dueDate', 'status', 'paidDate'], transaction });
  let paidLate = 0;
  let worstDpd = 0;
  for (const r of rows) {
    const settled = r.status === 'PAID' ? r.paidDate ?? r.dueDate : asOf;
    const late = Math.max(0, daysBetween(r.dueDate, settled));
    if (late > 0) paidLate += 1;
    worstDpd = Math.max(worstDpd, late);
  }
  return { loans: loans.length, instalments: rows.length, paidLate, worstDpd, writtenOff: loans.some((l) => l.status === 'WRITTEN_OFF') };
}

/** Monthly repayments the customer already makes to us on other active loans. */
async function ourRepayments(customerId, excludeIds, transaction) {
  const loans = await Loan.findAll({ where: { customerId, status: 'ACTIVE', id: { [Op.notIn]: excludeIds.filter(Boolean).length ? excludeIds.filter(Boolean) : [0] } }, attributes: ['id', 'frequency', 'totalRepayable', 'instalments'], transaction });
  return loans.reduce((t, l) => t + monthlyEquivalent(Math.round(l.totalRepayable / l.instalments), l.frequency), 0);
}

export async function latestCreditCheck(customerId, transaction, withinDays = 90) {
  return CreditCheck.findOne({ where: { customerId, checkedDate: { [Op.gte]: addDays(today(), -withinDays) } }, order: [['checkedDate', 'DESC'], ['id', 'DESC']], transaction });
}

/**
 * Assess an application. `input`: { monthlyIncome?, monthlyExpenses?, otherDebts? } (minor units a month);
 * missing values come from the customer record and the latest bureau check.
 * `firstInstalment` and `frequency` describe the new loan; `principal` sizes the savings factor.
 */
export async function assess({ customer, principal, frequency, firstInstalment, input = {}, loanId, topUpOfLoanId }, transaction) {
  const settings = await complianceSettings(transaction);
  const check = await latestCreditCheck(customer.id, transaction);
  const income = input.monthlyIncome ?? customer.monthlyIncome ?? null;
  const expenses = input.monthlyExpenses ?? customer.monthlyExpenses ?? 0;
  const external = input.otherDebts ?? check?.monthlyRepayments ?? 0;
  const internal = await ourRepayments(customer.id, [loanId, topUpOfLoanId], transaction);
  const aff = affordability({ income, expenses, otherDebts: external + internal, instalmentMonthly: monthlyEquivalent(firstInstalment, frequency) }, settings.maxDtiPct);
  aff.otherLenders = external;
  aff.declaredOtherDebts = input.otherDebts ?? null; // as given on the application (else from the bureau check)
  aff.ourOtherLoans = internal;
  const savings = await Account.findOne({ where: { customerId: customer.id, type: 'SAVINGS', status: 'ACTIVE' }, attributes: ['balance'], transaction });
  const history = await repaymentHistory(customer.id, loanId, transaction);
  const score = creditScore({
    history,
    dtiPct: aff.known ? aff.dtiPct : null,
    bureau: check?.result ?? null,
    idVerified: !!customer.idVerifiedAt,
    kycVerified: customer.kycStatus === 'VERIFIED',
    savingsRatio: principal ? (savings?.balance ?? 0) / principal : 0,
  }, settings.scorecard);
  return { affordability: aff, score, creditCheck: check ? { id: check.id, bureau: check.bureau, result: check.result, checkedDate: check.checkedDate } : null };
}

const cedi = (m) => `GH₵${(m / 100).toLocaleString('en-GH', { minimumFractionDigits: 2 })}`;
const GRADES = ['A', 'B', 'C', 'D'];

/**
 * What the customer owes us in loan principal: what is left on active loans, plus loans approved or applied for.
 * `excludeIds`: the loan being decided, and a loan a top-up will settle.
 */
export async function customerExposure(customerId, excludeIds = [], transaction) {
  const ids = excludeIds.filter(Boolean);
  const loans = await Loan.findAll({
    where: { customerId, status: ['ACTIVE', 'APPROVED', 'PENDING'], ...(ids.length && { id: { [Op.notIn]: ids } }) },
    attributes: ['status', 'principal', 'principalOutstanding'],
    transaction,
  });
  return loans.reduce((t, l) => t + (l.status === 'ACTIVE' ? l.principalOutstanding ?? 0 : l.principal), 0);
}

/** Single-borrower limit (Compliance settings → maxExposure): refuse when this loan takes the customer over it. */
export async function assertWithinExposure({ customerId, principal, loanId, topUpOfLoanId }, transaction, settings) {
  const { maxExposure } = settings ?? (await complianceSettings(transaction));
  if (maxExposure == null) return;
  const existing = await customerExposure(customerId, [loanId, topUpOfLoanId], transaction);
  if (existing + principal > maxExposure) {
    throw conflict(`This loan would take what the customer owes to ${cedi(existing + principal)} (${cedi(existing)} already, plus ${cedi(principal)}). One customer may owe at most ${cedi(maxExposure)} (Compliance settings).`, 'EXPOSURE_LIMIT');
  }
}

/**
 * Rules checked when a loan is approved: credit check for larger loans, the debt-to-income limit, the
 * single-borrower limit, the scorecard's lowest grade, and the loan officer's recommendation.
 */
export async function assertApprovable(loan, notes, transaction) {
  const settings = await complianceSettings(transaction);
  const reasoned = !!(notes && notes.trim().length >= 10);
  await assertWithinExposure({ customerId: loan.customerId, principal: loan.principal, loanId: loan.id, topUpOfLoanId: loan.topUpOfLoanId }, transaction, settings);
  if (settings.recommendationBeforeApproval && !loan.groupLoanId && !loan.recommendation) {
    throw conflict('The loan officer has not given a recommendation on this application yet.', 'RECOMMENDATION_REQUIRED');
  }
  if (loan.recommendation === 'NOT_RECOMMENDED' && !reasoned) {
    throw conflict('The loan officer did not recommend this loan. To approve it anyway, give the reason in the notes.', 'NOT_RECOMMENDED');
  }
  const minGrade = settings.scorecard?.minGrade;
  const grade = loan.scoreDetails?.grade;
  if (minGrade && grade && GRADES.indexOf(grade) > GRADES.indexOf(minGrade) && !reasoned) {
    throw conflict(`The credit score is grade ${grade}, below the lowest grade approved without a reason (${minGrade}). To approve anyway, give the reason in the notes.`, 'BELOW_MIN_GRADE');
  }
  if (settings.creditCheckFrom != null && loan.principal >= settings.creditCheckFrom) {
    const check = await latestCreditCheck(loan.customerId, transaction);
    if (!check) {
      throw conflict(`Loans of GH₵${(settings.creditCheckFrom / 100).toLocaleString('en-GH', { minimumFractionDigits: 2 })} or more need a credit bureau check from the last 90 days. Record it on the customer first.`, 'CREDIT_CHECK_REQUIRED');
    }
  }
  const aff = loan.affordability;
  if (aff?.known && !aff.withinLimit && !reasoned) {
    throw conflict(`Repayments would take ${aff.dtiPct}% of the customer's income (limit ${aff.maxDtiPct}%)${aff.disposable < 0 ? ' and exceed what is left after expenses' : ''}. To approve anyway, give the reason in the notes.`, 'OVER_AFFORDABILITY_LIMIT');
  }
}

