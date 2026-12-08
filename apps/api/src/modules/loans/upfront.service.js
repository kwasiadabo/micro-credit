/**
 * Registration fee, software support fee and cash collateral, paid by every applicant before approval.
 *
 *   - Registration fee: the fixed amount in the company settings when the payment is taken. Income; not
 *     refunded if the application is rejected. (Stored in Loan.processingFee, its name before v14.)
 *   - Software support fee: GH¢10 (SOFTWARE_SUPPORT_FEE) on every loan, owed to the software vendor and paid
 *     over monthly (modules/vendor). Booked as a payable, not income.
 *   - Cash collateral: the product's percentage (frozen on the loan at application); 0% = none required.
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
import { Account, AccountTransaction, AuditLog, Customer, Journal, Loan, Repayment, User } from '../../models/index.js';
import { getSettings } from '../calendar/calendar.service.js';
import env from '../../config/env.js';
import { openAccount } from '../accounts/accounts.service.js';
import { collateralHeld, post } from '../accounts/ledger.service.js';
import { postCollateralMove, postUpfront } from '../accounting/postings.js';
import { reverseJournal } from '../accounting/gl.service.js';

const fmt = (m) => (m / 100).toLocaleString('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Software support fee per loan: the company setting, else the server default (SOFTWARE_SUPPORT_FEE, GH¢). */
export const supportFeeMinor = (settings) => (settings?.softwareSupportFee != null ? Math.max(settings.softwareSupportFee, MIN_SOFTWARE_SUPPORT_FEE) : Math.round(env.SOFTWARE_SUPPORT_FEE * 100));
/** The loan's collateral % is frozen at application; loans applied for before v14 use the old company rate. */
const collateralPctOf = (loan, settings) => String(loan.terms?.collateralPct ?? settings.collateralPct ?? 0);
export const rates = (loan, settings) => ({ registrationFee: settings.registrationFee ?? 0, supportFee: supportFeeMinor(settings), collateralPct: collateralPctOf(loan, settings) });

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

/**
 * Collateral the customer already has that can count towards this application's collateral, before any new
 * money is asked for: first what is held on the loan this one tops up (it moves over), then free savings
 * (often collateral released from an earlier loan). `topUp` is what is still to be paid in.
 */
export async function reusableCollateral(loan, needed, transaction) {
  let carry = 0;
  let from = null;
  if (loan.topUpOfLoanId) {
    const old = await Loan.findByPk(loan.topUpOfLoanId, { attributes: ['id', 'loanNo', 'status', 'collateralHeld'], transaction });
    if (old && ['ACTIVE', 'APPROVED'].includes(old.status) && old.collateralHeld > 0) {
      carry = Math.min(old.collateralHeld, needed);
      from = { id: old.id, loanNo: old.loanNo, held: old.collateralHeld };
    }
  }
  const savings = await Account.findOne({ where: { customerId: loan.customerId, type: 'SAVINGS', status: 'ACTIVE' }, attributes: ['id', 'balance'], transaction });
  const free = savings ? Math.max(0, savings.balance - (await collateralHeld(loan.customerId, transaction))) : 0;
  const fromSavings = Math.min(free, needed - carry);
  return { needed, carry, carriedFrom: from, savingsFree: free, fromSavings, usable: carry + fromSavings, topUp: needed - carry - fromSavings };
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
    collateralRequired: Number(collateralPctOf(loan, settings)) > 0,
    receiptNo: loan.upfrontReceiptNo,
    paidDate: loan.upfrontPaidDate,
    paidAt: loan.upfrontPaidAt ?? null,
    method: loan.upfrontMethod,
    reference: loan.upfrontReference,
    collateralHeld: loan.collateralHeld,
    collateralApplied: loan.upfrontPaidDate ? await collateralApplied(loan.id) : 0,
    collateralReleasedDate: loan.collateralReleasedDate,
    collateralFromSavings: loan.collateralFromSavings ?? 0,
    collateralCarried: loan.collateralCarried ?? 0,
    // Not paid yet: what the customer already has towards the collateral, and the top-up still needed.
    reuse: !loan.upfrontPaidDate && loan.status === 'PENDING' && due.collateral > 0 ? await reusableCollateral(loan, due.collateral) : null,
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

    // Collateral the customer already has (useHeld): moved over from the loan being topped up, then free savings.
    const reuse = input.useHeld && due.collateral > 0 ? await reusableCollateral(loan, due.collateral, transaction) : null;
    const carried = reuse?.carry ?? 0;
    if (carried) {
      // Held stays held: it is only re-pointed from the old loan to this one (no money moves).
      const old = await findForUpdate(Loan, { id: reuse.carriedFrom.id }, { transaction });
      await old.update({ collateralHeld: old.collateralHeld - carried }, { transaction });
      await audit(req, 'loan.collateral_moved', 'Loan', old.id, { to: loan.loanNo, amount: carried, receiptNo }, transaction);
    }
    const savings = await savingsFor(customer, req.user.id, paymentDate, transaction, { open: due.collateral > carried || input.method === 'SAVINGS' });
    let fromSavings = 0;
    let collateralIn = due.collateral - carried; // collateral paid in now by the method
    if (input.method === 'SAVINGS') {
      const owed = due.fee + collateralIn;
      if (owed > 0 && (!savings || savings.balance === 0)) throw badRequest('Customer has no savings balance to pay from');
      const available = owed > 0 ? savings.balance - (await collateralHeld(customer.id, transaction)) : 0;
      if (available < owed) throw badRequest(`Savings available (${fmt(Math.max(0, available))}) do not cover the fee and collateral of ${fmt(owed)}`);
      if (due.fee > 0) await post(savings, { ...base, type: 'FEE_PAYMENT', direction: 'DEBIT', amount: due.fee, narration: `Registration and support fee for ${loan.loanNo}` }, transaction);
      fromSavings = collateralIn;
    } else {
      if (reuse) {
        // Free savings are locked where they are; only the top-up comes in.
        fromSavings = Math.min(reuse.fromSavings, collateralIn);
        collateralIn -= fromSavings;
      }
      if (collateralIn > 0) await post(savings, { ...base, type: 'COLLATERAL_DEPOSIT', direction: 'CREDIT', amount: collateralIn, narration: `Cash collateral${fromSavings || carried ? ' top-up' : ''} for ${loan.loanNo} (${how})` }, transaction);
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
        collateralFromSavings: fromSavings,
        collateralCarried: carried,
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
    if (input.method === 'SAVINGS') {
      await postUpfront(loan, { fee: due.registrationFee, supportFee: due.supportFee, collateral: due.collateral - carried, method: input.method, date: paymentDate, receiptNo, userId: req.user.id }, transaction);
    } else {
      await postUpfront(loan, { fee: due.registrationFee, supportFee: due.supportFee, collateral: collateralIn, method: input.method, date: paymentDate, receiptNo, userId: req.user.id }, transaction);
      if (fromSavings) await postCollateralMove(loan, -fromSavings, { date: paymentDate, userId: req.user.id, why: `collateral from savings, ${receiptNo}` }, transaction);
    }
    await audit(req, 'loan.upfront_paid', 'Loan', loan.id, { receiptNo, registrationFee: due.registrationFee, supportFee: due.supportFee, collateral: due.collateral, method: input.method, ...(reuse && { fromSavings, carried, carriedFrom: reuse.carriedFrom?.loanNo ?? null, toppedUp: collateralIn }) }, transaction);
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

/**
 * Cash collateral payments added to a loan after the application stage (Add cash collateral), oldest first,
 * each with its reversal if it was reversed. Read from the audit trail, which records every one.
 */
export async function collateralPayments(loanId, transaction) {
  const rows = await AuditLog.findAll({
    where: { entityType: 'Loan', entityId: String(loanId), action: ['loan.collateral_added', 'loan.collateral_reversed'] },
    include: [{ model: User, as: 'user', attributes: ['id', 'name'], required: false }],
    order: [['id', 'ASC']],
    transaction,
  });
  const reversals = new Map(rows.filter((r) => r.action === 'loan.collateral_reversed').map((r) => [r.details?.receiptNo, r]));
  return rows
    .filter((r) => r.action === 'loan.collateral_added' && r.details?.receiptNo)
    .map((r) => {
      const d = r.details;
      const rev = reversals.get(d.receiptNo);
      return {
        receiptNo: d.receiptNo,
        amount: Number(d.amount),
        method: d.method,
        reference: d.reference ?? null,
        paymentDate: d.paymentDate ?? null,
        recordedAt: r.createdAt,
        recordedBy: r.user?.name ?? null,
        recordedById: r.userId,
        reversed: rev ? { at: rev.createdAt, by: rev.user?.name ?? null, reason: rev.details?.reason ?? null } : null,
      };
    });
}

/**
 * Undo a cash collateral payment added to an approved or running loan (recorded in error), as if it had never
 * been taken. Cash, mobile money, bank or cheque: the deposit leaves the customer's savings again and the
 * journal is reversed (the money is paid back, or was never received). From savings: the money is simply
 * unlocked. Only collateral still held can be reversed: any part already used to pay the loan must have that
 * repayment reversed first. The payment stays in the audit trail, marked reversed.
 */
export async function reverseCashCollateral(req, loanId, receiptNo, { reason }, { transaction: outer } = {}) {
  return withTx(outer, async (transaction) => {
    const loan = await findForUpdate(Loan, { id: loanId }, { transaction });
    if (!loan) throw notFound('Loan');
    assertInScope(req.user, loan);
    const all = await collateralPayments(loan.id, transaction);
    const pay = all.find((p) => p.receiptNo === receiptNo);
    if (!pay) throw notFound('Collateral payment');
    if (pay.reversed) throw conflict(`Collateral payment ${receiptNo} was already reversed`, 'ALREADY_REVERSED');
    if ((loan.collateralHeld ?? 0) < pay.amount) {
      throw conflict(
        `Only ${fmt(loan.collateralHeld ?? 0)} of collateral is still held on ${loan.loanNo}, less than the ${fmt(pay.amount)} of ${receiptNo}: ${loan.collateralReleasedDate ? 'it has been released' : 'part of it was used to pay the loan. Reverse that repayment first'}`,
        'COLLATERAL_NOT_HELD',
      );
    }
    const date = today();

    if (pay.method === 'SAVINGS') {
      // Nothing came in: the money was only locked. Unlock it (GL: back from held to free savings).
      const j = await Journal.findOne({ where: { sourceType: 'COLLATERAL', sourceId: String(loan.id), narration: { [Op.like]: `%${receiptNo}%` }, reversalOfId: null }, transaction });
      if (j) await reverseJournal(j, { date, userId: req.user.id, narration: `Collateral ${receiptNo} reversed – ${loan.loanNo}: ${reason}`.slice(0, 255) }, transaction);
    } else {
      const deposit = await AccountTransaction.findOne({ where: { loanId: loan.id, type: 'COLLATERAL_DEPOSIT', reference: receiptNo }, transaction });
      if (!deposit) throw conflict(`The savings deposit for ${receiptNo} was not found`, 'NOT_FOUND');
      const savings = await findForUpdate(Account, { id: deposit.accountId }, { transaction });
      // Unlock first, so the ledger lets this collateral leave savings.
      await loan.update({ collateralHeld: loan.collateralHeld - pay.amount }, { transaction });
      await post(savings, { loanId: loan.id, txnDate: date, userId: req.user.id, reference: receiptNo, type: 'REVERSAL', direction: 'DEBIT', amount: pay.amount, reversalOfId: deposit.id, fromCollateral: true, narration: `Collateral ${receiptNo} reversed: ${reason}`.slice(0, 255) }, transaction);
      const j = await Journal.findOne({ where: { sourceType: 'UPFRONT', sourceId: String(loan.id), reference: receiptNo, reversalOfId: null }, transaction });
      if (j) await reverseJournal(j, { date, userId: req.user.id, narration: `Collateral ${receiptNo} reversed – ${loan.loanNo}: ${reason}`.slice(0, 255) }, transaction);
    }

    // The loan's own receipt is its first collateral payment: if that one goes, the next still standing takes its place.
    const left = all.filter((p) => !p.reversed && p.receiptNo !== receiptNo);
    const wasFirst = loan.upfrontReceiptNo === receiptNo;
    const changes = {
      collateralAmount: Math.max(0, (loan.collateralAmount ?? 0) - pay.amount),
      collateralHeld: pay.method === 'SAVINGS' ? loan.collateralHeld - pay.amount : loan.collateralHeld,
    };
    if (wasFirst && left.length) {
      const [next, ...rest] = left;
      Object.assign(changes, {
        upfrontReceiptNo: next.receiptNo,
        upfrontPaidDate: next.paymentDate ?? date,
        upfrontPaidAt: next.recordedAt,
        upfrontMethod: next.method,
        upfrontReference: next.reference,
        upfrontReceivedBy: next.recordedById,
        collateralAdded: rest.reduce((t, p) => t + p.amount, 0),
      });
    } else if (wasFirst) {
      Object.assign(changes, { upfrontReceiptNo: null, upfrontPaidDate: null, upfrontPaidAt: null, upfrontMethod: null, upfrontReference: null, upfrontReceivedBy: null, collateralAdded: 0 });
    } else {
      changes.collateralAdded = Math.max(0, (loan.collateralAdded ?? 0) - pay.amount);
    }
    await loan.update(changes, { transaction });
    await audit(req, 'loan.collateral_reversed', 'Loan', loan.id, { receiptNo, amount: pay.amount, method: pay.method, paymentDate: pay.paymentDate, reason, heldNow: loan.collateralHeld }, transaction);
    return { loan, payment: pay };
  });
}

/** Unlock whatever collateral is still held (rejection, full repayment, write-off). The cash stays in savings. */
export async function releaseCollateral(loan, date, transaction) {
  if (!loan.collateralHeld) return;
  // A rejected top-up gives the collateral it took over back to the loan it was to top up, if that is still open.
  if (loan.status === 'REJECTED' && loan.collateralCarried && loan.topUpOfLoanId) {
    const old = await findForUpdate(Loan, { id: loan.topUpOfLoanId }, { transaction });
    if (old && ['ACTIVE', 'APPROVED'].includes(old.status)) {
      const back = Math.min(loan.collateralCarried, loan.collateralHeld);
      await old.update({ collateralHeld: old.collateralHeld + back, collateralReleasedDate: null }, { transaction });
      await loan.update({ collateralHeld: loan.collateralHeld - back }, { transaction });
      if (!loan.collateralHeld) { await loan.update({ collateralReleasedDate: date }, { transaction }); return; }
    }
  }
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
