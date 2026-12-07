/**
 * Registration fee, software support fee and cash collateral, paid by every applicant before approval.
 *
 *   - Registration fee: the fixed amount in the company settings when the payment is taken. Income; not
 *     refunded if the application is rejected. (Stored in Loan.processingFee, its name before v14.)
 *   - Software support fee: GH¢10 (SOFTWARE_SUPPORT_FEE) on every loan, owed to the software vendor and paid
 *     over monthly (modules/vendor). Booked as a payable, not income.
 *   - Cash collateral: the product's percentage (frozen on the loan at application), only when the company
 *     settings enforce collateral.
 *   - Fees are booked on the loan account (FEE + FEE_PAYMENT).
 *   - The collateral sits in the customer's savings account and is locked (Loan.collateralHeld) while the
 *     loan is pending or open. The ledger refuses savings debits that would eat into it. It is released
 *     when the application is rejected or the loan is fully repaid; a manager can apply it to the loan.
 */
import { Op } from 'sequelize';
import { MIN_SOFTWARE_SUPPORT_FEE, upfrontDue } from '@mc/shared';
import { badRequest, conflict, notFound } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { findForUpdate } from '../../lib/locking.js';
import { withTx } from '../../lib/tx.js';
import { nextNumber } from '../../lib/numbering.js';
import { today } from '../../lib/time.js';
import { assertBackdateAllowed, assertInScope } from '../../middleware/auth.js';
import { Account, Customer, Loan, Repayment } from '../../models/index.js';
import { getSettings } from '../calendar/calendar.service.js';
import env from '../../config/env.js';
import { openAccount } from '../accounts/accounts.service.js';
import { collateralHeld, post } from '../accounts/ledger.service.js';
import { postCollateralMove, postUpfront } from '../accounting/postings.js';

const fmt = (m) => (m / 100).toLocaleString('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Software support fee per loan: the company setting, else the server default (SOFTWARE_SUPPORT_FEE, GH¢). */
export const supportFeeMinor = (settings) => (settings?.softwareSupportFee != null ? Math.max(settings.softwareSupportFee, MIN_SOFTWARE_SUPPORT_FEE) : Math.round(env.SOFTWARE_SUPPORT_FEE * 100));
/** The loan's collateral % is frozen at application; loans applied for before v14 use the old company rate. */
const collateralPctOf = (loan, settings) => String(loan.terms?.collateralPct ?? settings.collateralPct ?? 0);
export const rates = (loan, settings) => ({ registrationFee: settings.registrationFee ?? 0, supportFee: supportFeeMinor(settings), collateralPct: collateralPctOf(loan, settings), enforceCollateral: !!settings.enforceCollateral });

/** What this loan must pay before approval (the amounts actually paid once it has been paid). */
export function requirementFor(loan, settings) {
  if (loan.upfrontPaidDate) {
    const fee = loan.processingFee + (loan.supportFee ?? 0);
    return { registrationFee: loan.processingFee, supportFee: loan.supportFee ?? 0, fee, collateral: loan.collateralAmount, total: fee + loan.collateralAmount };
  }
  return upfrontDue(loan.principal, rates(loan, settings));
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
    registrationFee: due.registrationFee,
    supportFee: due.supportFee,
    collateral: due.collateral,
    total: due.total,
    collateralPct: Number(collateralPctOf(loan, settings)),
    collateralEnforced: !!settings.enforceCollateral,
    receiptNo: loan.upfrontReceiptNo,
    paidDate: loan.upfrontPaidDate,
    paidAt: loan.upfrontPaidAt ?? null,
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
  const parts = [due.fee && `registration and support fee of ${fmt(due.fee)}`, due.collateral && `collateral of ${fmt(due.collateral)}`].filter(Boolean).join(' and ');
  throw conflict(`The ${parts} must be paid before ${loan.loanNo} can be approved`, 'UPFRONT_UNPAID', { fee: due.fee, collateral: due.collateral });
}

async function savingsFor(customer, userId, date, transaction, { open }) {
  const existing = await Account.findOne({ where: { customerId: customer.id, type: 'SAVINGS', status: 'ACTIVE' }, transaction });
  if (existing) return findForUpdate(Account, { id: existing.id }, { transaction });
  if (!open) return null;
  return openAccount({ customer, type: 'SAVINGS', userId, openedDate: date }, transaction);
}

/**
 * Record the registration fee and collateral for a pending application, in one payment with one receipt.
 * method SAVINGS takes both from the customer's available savings: the fee is debited and the collateral
 * is locked where it already is. Any other method brings the cash in: the collateral is deposited into
 * savings (opened if the customer has none) and locked.
 */
export async function payUpfront(req, loanId, input, { transaction: outer } = {}) {
  return withTx(outer, async (transaction) => {
    const loan = await findForUpdate(Loan, { id: loanId }, { transaction });
    if (!loan) throw notFound('Loan');
    assertInScope(req.user, loan);
    if (loan.status !== 'PENDING') throw conflict(`The registration fee and collateral are paid while the application is pending (this loan is ${loan.status})`, 'INVALID_STATUS');
    if (loan.upfrontPaidDate) throw conflict(`Already paid on receipt ${loan.upfrontReceiptNo}`, 'ALREADY_PAID');
    const paymentDate = input.paymentDate ?? today();
    if (paymentDate > today()) throw badRequest('Payment date cannot be in the future');
    if (paymentDate < loan.applicationDate) throw badRequest('Payment date cannot be before the application date');
    assertBackdateAllowed(req.user, paymentDate, today(), 'A payment dated');

    const due = upfrontDue(loan.principal, rates(loan, await getSettings(transaction)));
    if (due.total === 0) throw badRequest('No registration fee or collateral is required at the current settings');

    const customer = await Customer.findByPk(loan.customerId, { transaction });
    const receiptNo = await nextNumber('upfront', { prefix: 'UP', width: 7, transaction });
    const how = input.method.replace('_', ' ').toLowerCase();
    const base = { loanId: loan.id, txnDate: paymentDate, userId: req.user.id, reference: receiptNo };

    const savings = await savingsFor(customer, req.user.id, paymentDate, transaction, { open: due.collateral > 0 || input.method === 'SAVINGS' });
    if (input.method === 'SAVINGS') {
      if (!savings || savings.balance === 0) throw badRequest('Customer has no savings balance to pay from');
      const available = savings.balance - (await collateralHeld(customer.id, transaction));
      if (available < due.total) throw badRequest(`Savings available (${fmt(Math.max(0, available))}) do not cover the fee and collateral of ${fmt(due.total)}`);
      if (due.fee > 0) await post(savings, { ...base, type: 'FEE_PAYMENT', direction: 'DEBIT', amount: due.fee, narration: `Registration and support fee for ${loan.loanNo}` }, transaction);
    } else if (due.collateral > 0) {
      await post(savings, { ...base, type: 'COLLATERAL_DEPOSIT', direction: 'CREDIT', amount: due.collateral, narration: `Cash collateral for ${loan.loanNo} (${how})` }, transaction);
    }

    // The fee is booked on the loan's own account, opened now so the fee shows on the loan statement.
    let account = loan.accountId ? await findForUpdate(Account, { id: loan.accountId }, { transaction }) : null;
    if (due.fee > 0) {
      account ??= await openAccount({ customer, type: 'LOAN', userId: req.user.id, openedDate: paymentDate }, transaction);
      for (const [amount, label] of [[due.registrationFee, 'Registration fee'], [due.supportFee, 'Software support fee']]) {
        if (!amount) continue;
        await post(account, { ...base, type: 'FEE', direction: 'DEBIT', amount, narration: label }, transaction);
        await post(account, { ...base, type: 'FEE_PAYMENT', direction: 'CREDIT', amount, narration: `${label} paid (${how})` }, transaction);
      }
    }

    await loan.update(
      {
        accountId: account?.id ?? loan.accountId,
        processingFee: due.registrationFee,
        supportFee: due.supportFee,
        collateralAmount: due.collateral,
        collateralHeld: due.collateral,
        collateralReleasedDate: null,
        upfrontReceiptNo: receiptNo,
        upfrontPaidDate: paymentDate,
        upfrontPaidAt: new Date(),
        upfrontMethod: input.method,
        upfrontReference: input.reference ?? null,
        upfrontReceivedBy: req.user.id,
      },
      { transaction },
    );
    await postUpfront(loan, { fee: due.registrationFee, supportFee: due.supportFee, collateral: due.collateral, method: input.method, date: paymentDate, receiptNo, userId: req.user.id }, transaction);
    await audit(req, 'loan.upfront_paid', 'Loan', loan.id, { receiptNo, registrationFee: due.registrationFee, supportFee: due.supportFee, collateral: due.collateral, method: input.method }, transaction);
    return loan;
  });
}

/**
 * Cash collateral taken after the application stage: on an approved or running loan (e.g. one paid out or
 * brought over without it). method SAVINGS locks money already in the customer's free savings; any other
 * method brings the cash in, deposits it into savings and locks it. Adds to whatever is already held.
 */
export async function addCashCollateral(req, loanId, input, { transaction: outer } = {}) {
  return withTx(outer, async (transaction) => {
    const loan = await findForUpdate(Loan, { id: loanId }, { transaction });
    if (!loan) throw notFound('Loan');
    assertInScope(req.user, loan);
    if (loan.status === 'PENDING') throw conflict('On an application, record the collateral with the registration fee (Record fee & collateral)', 'INVALID_STATUS');
    if (!['APPROVED', 'ACTIVE'].includes(loan.status)) throw conflict(`Collateral can't be added to a ${loan.status.toLowerCase().replace('_', ' ')} loan`, 'INVALID_STATUS');
    const date = input.paymentDate ?? today();
    if (date > today()) throw badRequest('Payment date cannot be in the future');
    assertBackdateAllowed(req.user, date, today(), 'A payment dated');
    const amount = input.amount;

    const customer = await Customer.findByPk(loan.customerId, { transaction });
    const receiptNo = await nextNumber('upfront', { prefix: 'UP', width: 7, transaction });
    const savings = await savingsFor(customer, req.user.id, date, transaction, { open: input.method !== 'SAVINGS' });
    if (input.method === 'SAVINGS') {
      const free = savings ? savings.balance - (await collateralHeld(customer.id, transaction)) : 0;
      if (free < amount) throw badRequest(`Savings available (${fmt(Math.max(0, free))}) do not cover collateral of ${fmt(amount)}`);
      await postCollateralMove(loan, -amount, { date, userId: req.user.id, why: `collateral from savings, ${receiptNo}` }, transaction);
    } else {
      const how = input.method.replace('_', ' ').toLowerCase();
      await post(savings, { loanId: loan.id, txnDate: date, userId: req.user.id, reference: receiptNo, type: 'COLLATERAL_DEPOSIT', direction: 'CREDIT', amount, narration: `Cash collateral for ${loan.loanNo} (${how})` }, transaction);
      await postUpfront(loan, { fee: 0, supportFee: 0, collateral: amount, method: input.method, date, receiptNo, userId: req.user.id }, transaction);
    }
    // The first collateral on a loan carries the receipt shown with the loan; later ones add to it.
    const first = !loan.upfrontPaidDate;
    await loan.update({
      collateralAmount: (loan.collateralAmount ?? 0) + amount,
      collateralHeld: (loan.collateralHeld ?? 0) + amount,
      collateralReleasedDate: null,
      ...(!first && { collateralAdded: (loan.collateralAdded ?? 0) + amount }),
      ...(first && { processingFee: 0, supportFee: 0, upfrontReceiptNo: receiptNo, upfrontPaidDate: date, upfrontPaidAt: new Date(), upfrontMethod: input.method, upfrontReference: input.reference ?? null, upfrontReceivedBy: req.user.id }),
    }, { transaction });
    await audit(req, 'loan.collateral_added', 'Loan', loan.id, { receiptNo, amount, method: input.method, reference: input.reference ?? null, paymentDate: date, heldNow: loan.collateralHeld }, transaction);
    return { loan, receiptNo };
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
