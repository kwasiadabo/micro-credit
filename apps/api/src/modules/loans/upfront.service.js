/**
 * Processing fee and cash collateral, paid by every applicant before approval (whatever the product).
 *
 *   - Amounts are company-wide percentages of the principal (Settings.processingFeePct / collateralPct),
 *     worked out when the payment is taken, so an application captured before a rate change still pays
 *     the current rate.
 *   - The fee is income, booked on the loan account (FEE + FEE_PAYMENT). It is not refunded if the
 *     application is rejected.
 *   - The collateral sits in the customer's savings account and is locked (Loan.collateralHeld) while the
 *     loan is pending or open. The ledger refuses savings debits that would eat into it. It is released
 *     when the application is rejected or the loan is fully repaid; a manager can apply it to the loan.
 */
import { Op } from 'sequelize';
import { upfrontDue } from '@mc/shared';
import { badRequest, conflict, notFound } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { findForUpdate } from '../../lib/locking.js';
import { withTx } from '../../lib/tx.js';
import { nextNumber } from '../../lib/numbering.js';
import { today } from '../../lib/time.js';
import { assertBackdateAllowed, assertInScope } from '../../middleware/auth.js';
import { Account, Customer, Loan, Repayment } from '../../models/index.js';
import { getSettings } from '../calendar/calendar.service.js';
import { openAccount } from '../accounts/accounts.service.js';
import { collateralHeld, post } from '../accounts/ledger.service.js';
import { postCollateralMove, postUpfront } from '../accounting/postings.js';

const fmt = (m) => (m / 100).toLocaleString('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const rates = (settings) => ({ processingFeePct: String(settings.processingFeePct ?? 0), collateralPct: String(settings.collateralPct ?? 0) });

/** What this loan must pay before approval (the amounts actually paid once it has been paid). */
export function requirementFor(loan, settings) {
  if (loan.upfrontPaidDate) return { fee: loan.processingFee, collateral: loan.collateralAmount, total: loan.processingFee + loan.collateralAmount };
  return upfrontDue(loan.principal, rates(settings));
}

/** Collateral already used to pay this loan (repayments by method COLLATERAL that still stand). */
export async function collateralApplied(loanId, transaction) {
  return (await Repayment.sum('amount', { where: { loanId, method: 'COLLATERAL', reversed: false }, transaction })) || 0;
}

/** The "upfront" block returned with a loan. */
export async function upfrontInfo(loan, settings) {
  const due = requirementFor(loan, settings);
  return {
    required: due.total > 0,
    paid: !!loan.upfrontPaidDate,
    fee: due.fee,
    collateral: due.collateral,
    total: due.total,
    processingFeePct: Number(settings.processingFeePct ?? 0),
    collateralPct: Number(settings.collateralPct ?? 0),
    receiptNo: loan.upfrontReceiptNo,
    paidDate: loan.upfrontPaidDate,
    method: loan.upfrontMethod,
    reference: loan.upfrontReference,
    collateralHeld: loan.collateralHeld,
    collateralApplied: loan.upfrontPaidDate ? await collateralApplied(loan.id) : 0,
    collateralReleasedDate: loan.collateralReleasedDate,
  };
}

/** Approval gate, called from loan approval. */
export function assertUpfrontPaid(loan, settings) {
  if (loan.upfrontPaidDate) return;
  const due = requirementFor(loan, settings);
  if (due.total === 0) return;
  const parts = [due.fee && `processing fee of ${fmt(due.fee)}`, due.collateral && `collateral of ${fmt(due.collateral)}`].filter(Boolean).join(' and ');
  throw conflict(`The ${parts} must be paid before ${loan.loanNo} can be approved`, 'UPFRONT_UNPAID', { fee: due.fee, collateral: due.collateral });
}

async function savingsFor(customer, userId, date, transaction, { open }) {
  const existing = await Account.findOne({ where: { customerId: customer.id, type: 'SAVINGS', status: 'ACTIVE' }, transaction });
  if (existing) return findForUpdate(Account, { id: existing.id }, { transaction });
  if (!open) return null;
  return openAccount({ customer, type: 'SAVINGS', userId, openedDate: date }, transaction);
}

/**
 * Record the processing fee and collateral for a pending application, in one payment with one receipt.
 * method SAVINGS takes both from the customer's available savings: the fee is debited and the collateral
 * is locked where it already is. Any other method brings the cash in: the collateral is deposited into
 * savings (opened if the customer has none) and locked.
 */
export async function payUpfront(req, loanId, input, { transaction: outer } = {}) {
  return withTx(outer, async (transaction) => {
    const loan = await findForUpdate(Loan, { id: loanId }, { transaction });
    if (!loan) throw notFound('Loan');
    assertInScope(req.user, loan);
    if (loan.status !== 'PENDING') throw conflict(`The processing fee and collateral are paid while the application is pending (this loan is ${loan.status})`, 'INVALID_STATUS');
    if (loan.upfrontPaidDate) throw conflict(`Already paid on receipt ${loan.upfrontReceiptNo}`, 'ALREADY_PAID');
    const paymentDate = input.paymentDate ?? today();
    if (paymentDate > today()) throw badRequest('Payment date cannot be in the future');
    if (paymentDate < loan.applicationDate) throw badRequest('Payment date cannot be before the application date');
    assertBackdateAllowed(req.user, paymentDate, today(), 'A payment dated');

    const due = upfrontDue(loan.principal, rates(await getSettings(transaction)));
    if (due.total === 0) throw badRequest('No processing fee or collateral is required at the current rates');

    const customer = await Customer.findByPk(loan.customerId, { transaction });
    const receiptNo = await nextNumber('upfront', { prefix: 'UP', width: 7, transaction });
    const how = input.method.replace('_', ' ').toLowerCase();
    const base = { loanId: loan.id, txnDate: paymentDate, userId: req.user.id, reference: receiptNo };

    const savings = await savingsFor(customer, req.user.id, paymentDate, transaction, { open: due.collateral > 0 || input.method === 'SAVINGS' });
    if (input.method === 'SAVINGS') {
      if (!savings || savings.balance === 0) throw badRequest('Customer has no savings balance to pay from');
      const available = savings.balance - (await collateralHeld(customer.id, transaction));
      if (available < due.total) throw badRequest(`Savings available (${fmt(Math.max(0, available))}) do not cover the fee and collateral of ${fmt(due.total)}`);
      if (due.fee > 0) await post(savings, { ...base, type: 'FEE_PAYMENT', direction: 'DEBIT', amount: due.fee, narration: `Processing fee for ${loan.loanNo}` }, transaction);
    } else if (due.collateral > 0) {
      await post(savings, { ...base, type: 'COLLATERAL_DEPOSIT', direction: 'CREDIT', amount: due.collateral, narration: `Cash collateral for ${loan.loanNo} (${how})` }, transaction);
    }

    // The fee is booked on the loan's own account, opened now so the fee shows on the loan statement.
    let account = loan.accountId ? await findForUpdate(Account, { id: loan.accountId }, { transaction }) : null;
    if (due.fee > 0) {
      account ??= await openAccount({ customer, type: 'LOAN', userId: req.user.id, openedDate: paymentDate }, transaction);
      await post(account, { ...base, type: 'FEE', direction: 'DEBIT', amount: due.fee, narration: 'Processing fee' }, transaction);
      await post(account, { ...base, type: 'FEE_PAYMENT', direction: 'CREDIT', amount: due.fee, narration: `Processing fee paid (${how})` }, transaction);
    }

    await loan.update(
      {
        accountId: account?.id ?? loan.accountId,
        processingFee: due.fee,
        collateralAmount: due.collateral,
        collateralHeld: due.collateral,
        collateralReleasedDate: null,
        upfrontReceiptNo: receiptNo,
        upfrontPaidDate: paymentDate,
        upfrontMethod: input.method,
        upfrontReference: input.reference ?? null,
        upfrontReceivedBy: req.user.id,
      },
      { transaction },
    );
    await postUpfront(loan, { fee: due.fee, collateral: due.collateral, method: input.method, date: paymentDate, receiptNo, userId: req.user.id }, transaction);
    await audit(req, 'loan.upfront_paid', 'Loan', loan.id, { receiptNo, fee: due.fee, collateral: due.collateral, method: input.method }, transaction);
    return loan;
  });
}

/** Unlock whatever collateral is still held (rejection, full repayment, write-off). The cash stays in savings. */
export async function releaseCollateral(loan, date, transaction) {
  if (!loan.collateralHeld) return;
  const amount = loan.collateralHeld;
  await loan.update({ collateralHeld: 0, collateralReleasedDate: date }, { transaction });
  await postCollateralMove(loan, amount, { date, why: loan.status.toLowerCase().replace('_', ' ') }, transaction);
}

/**
 * A closed loan reopened (a repayment reversed): lock the collateral again, as much of the unapplied
 * amount as the savings balance still allows (the customer may have withdrawn it meanwhile).
 */
export async function relockCollateral(loan, transaction) {
  if (!loan.collateralAmount || loan.collateralHeld || !loan.collateralReleasedDate) return;
  const savings = await Account.findOne({ where: { customerId: loan.customerId, type: 'SAVINGS', status: 'ACTIVE' }, transaction });
  if (!savings) return;
  const free = savings.balance - (await collateralHeld(loan.customerId, transaction, { exceptLoanId: loan.id }));
  const amount = Math.max(0, Math.min(loan.collateralAmount - (await collateralApplied(loan.id, transaction)), free));
  if (amount > 0) {
    await loan.update({ collateralHeld: amount, collateralReleasedDate: null }, { transaction });
    await postCollateralMove(loan, -amount, { date: today(), why: 'loan reopened' }, transaction);
  }
}

/** Loans whose collateral is held, for a customer (savings screens). */
export async function heldFor(customerId) {
  return Loan.findAll({ where: { customerId, collateralHeld: { [Op.gt]: 0 } }, attributes: ['id', 'loanNo', 'status', 'collateralHeld'], order: [['id', 'ASC']] });
}
