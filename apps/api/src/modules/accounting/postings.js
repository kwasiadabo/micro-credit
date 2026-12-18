/**
 * Posting rules: the journal each operational event makes in the general ledger. Called inside the
 * event's own database transaction, so the books and the loan/savings records can never disagree.
 * Every function is a no-op until the books are opened (see gl.service.js).
 *
 *   Disbursement        Dr Loan portfolio (principal)   Cr Cash/bank (net paid)  Cr Charges income (fees deducted)
 *                       Fees paid separately at disbursement: Dr Cash  Cr Charges income
 *   Repayment           Dr Cash/bank/savings/collateral  Cr Loan portfolio, Interest, Charges, Penalty income
 *   Repayment reversal  the mirror of the repayment as it stood
 *   Reallocation        when a reversal re-applies the remaining repayments, the change in their split
 *   Fee & collateral    Dr Cash/bank (or Savings)  Cr Registration fee income, Cr Software support fees payable, Cr Cash collateral held
 *   Collateral release  Dr Cash collateral held  Cr Customer savings (and back again when re-locked)
 *   Write-off           Dr Allowance for loan losses  Cr Loan portfolio (principal outstanding)
 *   Savings deposit     Dr Cash  Cr Customer savings (withdrawal: the reverse)
 *   Cheque cancelled    Dr Bank  Cr Disbursements payable; replacement cheque: the reverse from its bank
 */
import { cashAccount, paymentAccount, postJournal, systemAccount } from './gl.service.js';

const COMPONENT_ACCOUNT = { PRINCIPAL: 'LOAN_PORTFOLIO', INTEREST: 'INTEREST_INCOME', CHARGES: 'CHARGES_INCOME', PENALTY: 'PENALTY_INCOME' };
const split = (r) => ({ PRINCIPAL: r.principalPaid, INTEREST: r.interestPaid, CHARGES: r.chargesPaid, PENALTY: r.penaltyPaid });

async function componentLines(parts, side, t) {
  const lines = [];
  for (const [component, amount] of Object.entries(parts)) {
    if (amount) lines.push({ account: await systemAccount(COMPONENT_ACCOUNT[component], t), [side]: amount });
  }
  return lines;
}

export async function postDisbursement(loan, schedule, { method, bankAccountId, date, userId, cheques = [], settlement = 0 }, t) {
  const lines = [{ account: await systemAccount('LOAN_PORTFOLIO', t), debit: loan.principal }];
  // Paid by cheque: one credit per cheque, against the bank account it is drawn on.
  if (cheques.length) {
    for (const c of cheques) lines.push({ account: await paymentAccount(method, { branchId: loan.branchId, bankAccountId: c.bankAccountId }, t), credit: c.amount, memo: `Cheque ${c.number}` });
  } else {
    lines.push({ account: await paymentAccount(method, { branchId: loan.branchId, bankAccountId }, t), credit: schedule.netDisbursement - settlement });
  }
  // Top-up: part of the proceeds settled the old loan (its repayment journal debited the clearing account).
  if (settlement) lines.push({ account: await systemAccount('TOPUP_CLEARING', t), credit: settlement, memo: 'Old loan settled' });
  const charges = await systemAccount('CHARGES_INCOME', t);
  for (const line of schedule.charges.lines.filter((l) => l.timing === 'UPFRONT_DEDUCTED' && l.total > 0)) lines.push({ account: charges, credit: line.total, memo: line.name });
  const paid = schedule.charges.lines.filter((l) => l.timing === 'UPFRONT_PAID' && l.total > 0);
  if (paid.length) {
    const cash = await cashAccount(loan.branchId, t);
    for (const line of paid) lines.push({ account: cash, debit: line.total, memo: line.name }, { account: charges, credit: line.total, memo: line.name });
  }
  return postJournal({ date, branchId: loan.branchId, sourceType: 'DISBURSEMENT', sourceId: loan.id, narration: `Loan ${loan.loanNo} disbursed (${method.replace('_', ' ').toLowerCase()})`, lines, userId }, t);
}

/** `collateralTo`: where a collateral-funded payment returns to on reversal (held again, or free savings). */
async function moneyAccount(loan, method, t, { collateralTo } = {}) {
  if (method === 'COLLATERAL' && collateralTo === 'SAVINGS') return systemAccount('SAVINGS', t);
  return paymentAccount(method, { branchId: loan.branchId }, t);
}

export async function postRepaymentJournal(loan, repayment, { userId }, t) {
  const lines = [{ account: await moneyAccount(loan, repayment.method, t), debit: repayment.amount }, ...(await componentLines(split(repayment), 'credit', t))];
  return postJournal({ date: repayment.paymentDate, branchId: loan.branchId, sourceType: 'REPAYMENT', sourceId: repayment.id, narration: `Repayment ${repayment.receiptNo} on ${loan.loanNo}`, reference: repayment.receiptNo, lines, userId }, t);
}

/** `before`: the repayment's split as it stood (and was booked) just before the reversal. */
export async function postRepaymentReversal(loan, repayment, before, { date, userId, collateralTo }, t) {
  const lines = [{ account: await moneyAccount(loan, repayment.method, t, { collateralTo }), credit: repayment.amount }, ...(await componentLines(before, 'debit', t))];
  return postJournal({ date, branchId: loan.branchId, sourceType: 'REPAYMENT_REVERSAL', sourceId: repayment.id, narration: `Reversal of ${repayment.receiptNo} on ${loan.loanNo}`, reference: repayment.receiptNo, lines, userId }, t);
}

/** After a reversal the remaining repayments are re-applied; book how their split changed (nets to zero). */
export async function postReallocation(loan, diff, { date, userId }, t) {
  const more = Object.fromEntries(Object.entries(diff).map(([k, v]) => [k, Math.max(v, 0)]));
  const less = Object.fromEntries(Object.entries(diff).map(([k, v]) => [k, Math.max(-v, 0)]));
  const lines = [...(await componentLines(less, 'debit', t)), ...(await componentLines(more, 'credit', t))];
  return postJournal({ date, branchId: loan.branchId, sourceType: 'REALLOCATION', sourceId: loan.id, narration: `Re-allocation of ${loan.loanNo} repayments after a reversal`, lines, userId }, t);
}

/** Registration fee (income), software support fee (owed to the vendor) and cash collateral (held). */
export async function postUpfront(loan, { fee, supportFee = 0, collateral, method, date, receiptNo, userId }, t) {
  const lines = [
    { account: await paymentAccount(method, { branchId: loan.branchId }, t), debit: fee + supportFee + collateral },
    { account: await systemAccount('PROCESSING_FEE_INCOME', t), credit: fee },
    { account: await systemAccount('SOFTWARE_FEES_PAYABLE', t), credit: supportFee },
    { account: await systemAccount('COLLATERAL_HELD', t), credit: collateral },
  ];
  return postJournal({ date, branchId: loan.branchId, sourceType: 'UPFRONT', sourceId: loan.id, narration: `Registration fee and collateral for ${loan.loanNo} (${receiptNo})`, reference: receiptNo, lines, userId }, t);
}

/** Collateral unlocked (amount > 0) or locked again (amount < 0): moves between held and free savings. */
export async function postCollateralMove(loan, amount, { date, userId, why }, t) {
  if (!amount) return null;
  const held = await systemAccount('COLLATERAL_HELD', t);
  const savings = await systemAccount('SAVINGS', t);
  const lines = amount > 0 ? [{ account: held, debit: amount }, { account: savings, credit: amount }] : [{ account: savings, debit: -amount }, { account: held, credit: -amount }];
  return postJournal({ date, branchId: loan.branchId, sourceType: 'COLLATERAL', sourceId: loan.id, narration: `${amount > 0 ? 'Collateral released' : 'Collateral locked again'} – ${loan.loanNo}${why ? ` (${why})` : ''}`, lines, userId }, t);
}

export async function postWriteOff(loan, principal, { date, userId, reason }, t) {
  const lines = [{ account: await systemAccount('LOAN_LOSS_ALLOWANCE', t), debit: principal }, { account: await systemAccount('LOAN_PORTFOLIO', t), credit: principal }];
  return postJournal({ date, branchId: loan.branchId, sourceType: 'WRITE_OFF', sourceId: loan.id, narration: `Write-off of ${loan.loanNo}: ${reason}`, lines, userId }, t);
}

export async function postSavings(account, { kind, amount, date, userId, reference }, t) {
  const cash = await cashAccount(account.branchId, t);
  const savings = await systemAccount(account.type === 'SUSU' ? 'SUSU_DEPOSITS' : 'SAVINGS', t);
  const lines = kind === 'deposit' ? [{ account: cash, debit: amount }, { account: savings, credit: amount }] : [{ account: savings, debit: amount }, { account: cash, credit: amount }];
  return postJournal({ date, branchId: account.branchId, sourceType: 'SAVINGS', sourceId: account.id, narration: `Collateral ${kind} – ${account.accountNo}`, reference, lines, userId }, t);
}

/** A cancelled cheque puts the money back in the bank and leaves the loan payable to the customer. */
export async function postChequeCancelled(loan, cheque, { date, userId }, t) {
  const lines = [{ account: await paymentAccount('CHEQUE', { bankAccountId: cheque.bankAccountId }, t), debit: cheque.amount }, { account: await systemAccount('DISBURSEMENT_PAYABLE', t), credit: cheque.amount }];
  return postJournal({ date, branchId: loan.branchId, sourceType: 'CHEQUE', sourceId: cheque.id, narration: `Cheque ${cheque.chequeNumber} cancelled – ${loan.loanNo}`, lines, userId }, t);
}

export async function postChequeReplacement(loan, cheque, { date, userId }, t) {
  const lines = [{ account: await systemAccount('DISBURSEMENT_PAYABLE', t), debit: cheque.amount }, { account: await paymentAccount('CHEQUE', { bankAccountId: cheque.bankAccountId }, t), credit: cheque.amount }];
  return postJournal({ date, branchId: loan.branchId, sourceType: 'CHEQUE', sourceId: cheque.id, narration: `Replacement cheque ${cheque.chequeNumber} – ${loan.loanNo}`, lines, userId }, t);
}

export { split as repaymentSplit };
