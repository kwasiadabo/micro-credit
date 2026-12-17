/**
 * Mobile money (MTN MoMo) collections and payouts.
 *
 *   Collect   Staff ask the customer to pay from their phone (not before the loan's first due date); when MTN
 *             reports SUCCESSFUL the repayment is posted (method MOBILE_MONEY, reference = MTN's transaction id)
 *             exactly once.
 *   Pay out   An approved loan is sent to the customer's wallet; the loan is disbursed only when MTN reports
 *             the transfer SUCCESSFUL. A failed transfer leaves the loan approved.
 * Status is checked when staff press "check", when MTN calls back, and every minute by the worker.
 */
import crypto from 'node:crypto';
import { holdOverpayment } from '../repayments/overpayments.service.js';
import { msisdn } from '@mc/shared';
import { badRequest, conflict, notFound } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import logger from '../../lib/logger.js';
import { today } from '../../lib/time.js';
import { assertInScope } from '../../middleware/auth.js';
import { sequelize, Customer, Loan, MomoTransaction, User } from '../../models/index.js';
import { disburse, previewForLoan } from '../loans/loans.service.js';
import { assertFirstDueReached, postRepayment } from '../repayments/repayments.service.js';
import { momoCurrency, momoEnabled, requestToPay, status, transfer } from './momo.client.js';

function ready() {
  if (!momoEnabled()) throw badRequest('Mobile money is not set up (MOMO_MODE is off)');
}

async function loanFor(req, loanId) {
  const loan = await Loan.findByPk(loanId, { include: [{ model: Customer, as: 'customer' }] });
  if (!loan) throw notFound('Loan');
  assertInScope(req.user, loan);
  return loan;
}

export async function startCollection(req, loanId, { amount, phone }) {
  ready();
  const loan = await loanFor(req, loanId);
  if (loan.status !== 'ACTIVE') throw conflict('Payments can only be requested on an active loan', 'INVALID_STATUS');
  if (amount > loan.totalOutstanding) throw badRequest(`Amount exceeds the outstanding balance of ${(loan.totalOutstanding / 100).toFixed(2)}`);
  // Checked before the customer is asked to pay: once MTN confirms, the money is in and is always posted.
  await assertFirstDueReached(loan.id);
  const number = msisdn(phone ?? loan.customer.phone);
  if (!number) throw badRequest('Enter the customer\'s MTN mobile money number');
  const referenceId = crypto.randomUUID();
  const tx = await MomoTransaction.create({ kind: 'COLLECTION', referenceId, externalId: loan.loanNo, loanId: loan.id, customerId: loan.customerId, phone: number, amount, currency: momoCurrency(), status: 'PENDING', initiatedBy: req.user.id });
  try {
    await requestToPay(referenceId, { amount, phone: number, externalId: loan.loanNo, payerMessage: `Loan ${loan.loanNo} repayment`, payeeNote: `${loan.customer.firstName} ${loan.customer.lastName}` });
  } catch (err) {
    await tx.update({ status: 'FAILED', reason: String(err.message).slice(0, 255) });
    throw badRequest(`MTN MoMo did not accept the request: ${err.message}`);
  }
  await audit(req, 'momo.collect', 'Loan', loan.id, { referenceId, amount });
  return tx;
}

export async function startPayout(req, loanId, { phone, disbursementDate, firstRepaymentDate }) {
  ready();
  const loan = await loanFor(req, loanId);
  if (loan.status !== 'APPROVED') throw conflict('Only an approved loan can be paid out', 'INVALID_STATUS');
  if (loan.groupLoanId || loan.topUpOfLoanId) throw badRequest('Group and top-up loans are paid out from their own screens');
  if (await MomoTransaction.findOne({ where: { loanId: loan.id, kind: 'DISBURSEMENT', status: 'PENDING' } })) throw conflict('A mobile money payout for this loan is already in progress', 'PAYOUT_PENDING');
  const number = msisdn(phone ?? loan.customer.phone);
  if (!number) throw badRequest('Enter the customer\'s MTN mobile money number');
  const preview = await previewForLoan(req, loan.id, { disbursementDate: disbursementDate ?? today(), firstRepaymentDate });
  const referenceId = crypto.randomUUID();
  const tx = await MomoTransaction.create({ kind: 'DISBURSEMENT', referenceId, externalId: loan.loanNo, loanId: loan.id, customerId: loan.customerId, phone: number, amount: preview.netDisbursement, currency: momoCurrency(), status: 'PENDING', initiatedBy: req.user.id, payload: { disbursementDate: disbursementDate ?? today(), firstRepaymentDate: firstRepaymentDate ?? null } });
  try {
    await transfer(referenceId, { amount: preview.netDisbursement, phone: number, externalId: loan.loanNo, payerMessage: `Loan ${loan.loanNo}`, payeeNote: `Loan ${loan.loanNo} proceeds` });
  } catch (err) {
    await tx.update({ status: 'FAILED', reason: String(err.message).slice(0, 255) });
    throw badRequest(`MTN MoMo did not accept the payout: ${err.message}`);
  }
  await audit(req, 'momo.payout', 'Loan', loan.id, { referenceId, amount: preview.netDisbursement });
  return tx;
}

/** Check one pending transaction with MTN and complete it in the books if it succeeded. */
export async function checkTransaction(referenceId) {
  const tx = await MomoTransaction.findOne({ where: { referenceId } });
  if (!tx) throw notFound('Mobile money transaction');
  if (tx.status !== 'PENDING') return tx;
  const s = await status(tx.kind, tx.referenceId, tx.phone);
  await tx.update({ lastCheckedAt: new Date() });
  if (s.status === 'PENDING') return tx;
  if (s.status === 'FAILED') {
    await tx.update({ status: 'FAILED', reason: s.reason ?? 'Failed', completedAt: new Date() });
    return tx;
  }
  // SUCCESSFUL: post it in the books once, as the member of staff who started it.
  const user = await User.findByPk(tx.initiatedBy);
  const req = { user: user.get({ plain: true }), ip: 'mtn-momo' };
  await sequelize.transaction(async (transaction) => {
    const locked = await MomoTransaction.findOne({ where: { id: tx.id }, transaction, lock: transaction.LOCK.UPDATE });
    if (locked.status !== 'PENDING') return;
    if (tx.kind === 'COLLECTION') {
      const loan = await Loan.findByPk(tx.loanId, { transaction });
      const reference = s.financialTransactionId ?? tx.referenceId;
      // Anything beyond the balance (or all of it, if the loan was closed meanwhile) is held for the customer.
      const r = loan.status === 'ACTIVE' && loan.totalOutstanding > 0
        ? await postRepayment(req, tx.loanId, { amount: tx.amount, method: 'MOBILE_MONEY', reference, notes: `MTN MoMo ${tx.phone}`, clientRef: `momo:${tx.referenceId}`, holdExcess: true }, { transaction })
        : null;
      if (!r) await holdOverpayment(req, { loan, amount: tx.amount, method: 'MOBILE_MONEY', reference, source: 'MOMO', notes: `MTN MoMo ${tx.phone}: loan ${loan.loanNo} was ${loan.status.toLowerCase()}` }, transaction);
      await locked.update({ status: 'SUCCESSFUL', financialTransactionId: s.financialTransactionId, repaymentId: r?.id ?? null, completedAt: new Date() }, { transaction });
    } else {
      await disburse(req, tx.loanId, { method: 'MOBILE_MONEY', reference: s.financialTransactionId ?? tx.referenceId, disbursementDate: tx.payload?.disbursementDate, firstRepaymentDate: tx.payload?.firstRepaymentDate }, { transaction });
      await locked.update({ status: 'SUCCESSFUL', financialTransactionId: s.financialTransactionId, completedAt: new Date() }, { transaction });
    }
  });
  return tx.reload();
}

/** Worker: check everything still pending (newest first); give up after two days. */
export async function pollPending() {
  if (!momoEnabled()) return { checked: 0 };
  const pending = await MomoTransaction.findAll({ where: { status: 'PENDING' }, order: [['id', 'DESC']], limit: 100 });
  let checked = 0;
  for (const tx of pending) {
    if (Date.now() - tx.createdAt.getTime() > 2 * 86_400_000) {
      await tx.update({ status: 'FAILED', reason: 'No answer from MTN within two days' });
      continue;
    }
    try {
      await checkTransaction(tx.referenceId);
      checked += 1;
    } catch (err) {
      logger.warn({ err, referenceId: tx.referenceId }, 'MoMo status check failed');
    }
  }
  return { checked };
}

