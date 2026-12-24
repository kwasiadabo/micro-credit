/**
 * Overpayments: money received beyond what the customer owed. It is never lost or quietly kept: it is held in the
 * books as owed to the customer (2040 Customer overpayments) until it is refunded to them or moved to their savings.
 *
 *   received   Dr cash / MoMo / bank          Cr 2040 Customer overpayments
 *   refunded   Dr 2040 Customer overpayments  Cr cash / MoMo / bank
 *   to savings Dr 2040 Customer overpayments  Cr 2010 Customer savings (and a deposit on the savings account)
 *   reversed   Dr 2040 Customer overpayments  Cr cash / MoMo / bank (with the repayment it came with, entered in error)
 *
 * Whoever settles an overpayment must not be the person who recorded it.
 */
import { audit } from '../../lib/audit.js';
import { badRequest, conflict, forbidden, notFound } from '../../lib/errors.js';
import { findForUpdate } from '../../lib/locking.js';
import { nextNumber } from '../../lib/numbering.js';
import { today } from '../../lib/time.js';
import { withTx } from '../../lib/tx.js';
import { assertInScope, scopeWhere } from '../../middleware/auth.js';
import { Account, Branch, Customer, Loan, Overpayment, User } from '../../models/index.js';
import { paymentAccount, postJournal, systemAccount } from '../accounting/gl.service.js';
import { post } from '../accounts/ledger.service.js';

/** Hold money received beyond what was owed. `loan` or `customer` names whose it is. */
export async function holdOverpayment(req, { customer, loan, amount, method, bankAccountId, reference, source, repaymentId, notes, receivedDate }, transaction) {
  if (!(amount > 0)) return null;
  const c = customer ?? (await Customer.findByPk(loan.customerId, { transaction }));
  const branchId = loan?.branchId ?? c.branchId;
  const overpaymentNo = await nextNumber('overpayment', { prefix: 'OP', width: 6, transaction });
  const date = receivedDate ?? today();
  const o = await Overpayment.create({
    overpaymentNo, customerId: c.id, loanId: loan?.id ?? null, branchId, amount, receivedDate: date, method, bankAccountId: bankAccountId ?? null,
    reference: reference ?? null, source, repaymentId: repaymentId ?? null, notes: notes ?? null, status: 'HELD', createdBy: req.user?.id ?? null,
  }, { transaction });
  await postJournal({
    date, branchId, sourceType: 'OVERPAYMENT', sourceId: o.id, narration: `Overpayment ${overpaymentNo}${loan ? ` on ${loan.loanNo}` : ''}, held for the customer`, reference,
    lines: [{ account: await paymentAccount(method, { branchId, bankAccountId }, transaction), debit: amount }, { account: await systemAccount('OVERPAYMENTS', transaction), credit: amount }],
    userId: req.user?.id ?? null,
  }, transaction);
  await audit(req, 'overpayment.hold', 'Overpayment', o.id, { overpaymentNo, amount, method, source, loanId: loan?.id }, transaction);
  return o;
}

const include = [
  { model: Customer, as: 'customer', attributes: ['id', 'customerNo', 'firstName', 'lastName', 'phone'] },
  { model: Loan, as: 'loan', attributes: ['id', 'loanNo'] },
  { model: Branch, as: 'branch', attributes: ['id', 'name'] },
  { model: User, as: 'creator', attributes: ['id', 'name'] },
  { model: User, as: 'settler', attributes: ['id', 'name'] },
];

export async function listOverpayments(req, { status, customerId } = {}) {
  const rows = await Overpayment.findAll({
    where: { ...scopeWhere(req.user, { officerField: null }), ...(status && { status }), ...(customerId && { customerId }) },
    include,
    order: [['status', 'ASC'], ['receivedDate', 'DESC'], ['id', 'DESC']],
  });
  const held = rows.filter((r) => r.status === 'HELD');
  return { rows, held: held.length, heldAmount: held.reduce((t, r) => t + r.amount, 0) };
}

async function lockHeld(req, id, transaction) {
  const o = await findForUpdate(Overpayment, { id }, { transaction });
  if (!o) throw notFound('Overpayment');
  assertInScope(req.user, o, { officerField: null });
  if (o.status !== 'HELD') throw conflict(`Overpayment ${o.overpaymentNo} was already ${{ REFUNDED: 'refunded', TO_SAVINGS: 'moved to collateral', REVERSED: 'reversed with its payment' }[o.status]}`, 'ALREADY_SETTLED');
  if (o.createdBy && o.createdBy === req.user.id) throw forbidden('An overpayment is refunded or moved by someone other than the person who recorded it');
  return o;
}

/** Pay the money back to the customer. */
export async function refundOverpayment(req, id, { method, bankAccountId, reference, notes }) {
  if (['SAVINGS', 'COLLATERAL', 'TOP_UP'].includes(method)) throw badRequest('Refund in cash, by mobile money, bank transfer or cheque; or use Move to collateral');
  if (['BANK_TRANSFER', 'CHEQUE'].includes(method) && !bankAccountId) throw badRequest('Choose the company bank account the refund is paid from');
  return withTx(null, async (transaction) => {
    const o = await lockHeld(req, id, transaction);
    const date = today();
    await postJournal({
      date, branchId: o.branchId, sourceType: 'OVERPAYMENT', sourceId: o.id, narration: `Refund of overpayment ${o.overpaymentNo}`, reference,
      lines: [{ account: await systemAccount('OVERPAYMENTS', transaction), debit: o.amount }, { account: await paymentAccount(method, { branchId: o.branchId, bankAccountId }, transaction), credit: o.amount }],
      userId: req.user.id,
    }, transaction);
    await o.update({ status: 'REFUNDED', settledAt: new Date(), settledBy: req.user.id, settleMethod: method, settleBankAccountId: bankAccountId ?? null, settleReference: reference ?? null, settleNotes: notes ?? null }, { transaction });
    await audit(req, 'overpayment.refund', 'Overpayment', o.id, { amount: o.amount, method, reference }, transaction);
    return o;
  });
}

/** Put the money in the customer's savings account. */
export async function overpaymentToSavings(req, id, { notes } = {}) {
  return withTx(null, async (transaction) => {
    const o = await lockHeld(req, id, transaction);
    const savings = await Account.findOne({ where: { customerId: o.customerId, type: 'SAVINGS', status: 'ACTIVE' }, transaction });
    if (!savings) throw badRequest('The customer has no active collateral account: open one, or refund the money');
    const locked = await findForUpdate(Account, { id: savings.id }, { transaction });
    const date = today();
    await post(locked, { type: 'DEPOSIT', direction: 'CREDIT', amount: o.amount, txnDate: date, reference: o.overpaymentNo, narration: `Overpayment ${o.overpaymentNo} moved to collateral`, userId: req.user.id }, transaction);
    await postJournal({
      date, branchId: o.branchId, sourceType: 'OVERPAYMENT', sourceId: o.id, narration: `Overpayment ${o.overpaymentNo} to collateral ${savings.accountNo}`,
      lines: [{ account: await systemAccount('OVERPAYMENTS', transaction), debit: o.amount }, { account: await systemAccount('SAVINGS', transaction), credit: o.amount }],
      userId: req.user.id,
    }, transaction);
    await o.update({ status: 'TO_SAVINGS', settledAt: new Date(), settledBy: req.user.id, settleMethod: 'SAVINGS', savingsAccountId: savings.id, settleNotes: notes ?? null }, { transaction });
    await audit(req, 'overpayment.to_savings', 'Overpayment', o.id, { amount: o.amount, accountNo: savings.accountNo }, transaction);
    return o;
  });
}

/**
 * The extra held with a repayment, checked before that repayment is reversed: still held, or nothing to undo.
 * Once refunded or moved to collateral it can't follow the repayment back, so the reversal is refused.
 */
export async function heldWithRepayment(repaymentId, transaction) {
  const o = await assertExtraNotSettled(repaymentId, transaction);
  return o ? findForUpdate(Overpayment, { id: o.id }, { transaction }) : null;
}

/** Refuse (before a reversal is done or asked for) when the extra held with the payment was already paid out. */
export async function assertExtraNotSettled(repaymentId, transaction) {
  const o = await Overpayment.findOne({ where: { repaymentId }, transaction });
  if (!o || o.status === 'REVERSED') return null;
  if (o.status !== 'HELD') {
    throw conflict(`The extra on this payment (overpayment ${o.overpaymentNo}) was already ${o.status === 'REFUNDED' ? 'refunded to the customer' : 'moved to their collateral'}, so the payment can't be reversed on its own. If the money really came in, leave it; if not, ask the accountant to correct it with a journal.`, 'OVERPAYMENT_SETTLED');
  }
  return o;
}

/** Undo a held overpayment with the repayment it came with: the money was never really received beyond what was owed. */
export async function reverseHeldOverpayment(req, o, { reason, date = today() }, transaction) {
  await postJournal({
    date, branchId: o.branchId, sourceType: 'OVERPAYMENT', sourceId: o.id, narration: `Reversal of overpayment ${o.overpaymentNo}, with its payment: ${reason}`, reference: o.reference,
    lines: [{ account: await systemAccount('OVERPAYMENTS', transaction), debit: o.amount }, { account: await paymentAccount(o.method, { branchId: o.branchId, bankAccountId: o.bankAccountId }, transaction), credit: o.amount }],
    userId: req.user.id,
  }, transaction);
  await o.update({ status: 'REVERSED', settledAt: new Date(), settledBy: req.user.id, settleNotes: reason }, { transaction });
  await audit(req, 'overpayment.reverse', 'Overpayment', o.id, { overpaymentNo: o.overpaymentNo, amount: o.amount, loanId: o.loanId, reason }, transaction);
  return o;
}

/** Overpayments still held, for the ledger check: what the records say 2040 should hold. */
export async function heldOverpayments(transaction) {
  return (await Overpayment.sum('amount', { where: { status: 'HELD' }, transaction })) ?? 0;
}

