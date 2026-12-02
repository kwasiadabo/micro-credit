/**
 * Supplier bills and payments (accounts payable), with VAT/levies on bills and withholding tax on payments.
 *
 *   Bill posted   Dr expense or asset lines (+ VAT and levies: claimable if VAT-registered, otherwise part of
 *                 the cost)                                           Cr Accounts payable (total)
 *   Payment       Dr Accounts payable (amount settled)               Cr cash/bank (net paid), Cr Withholding tax payable
 *   Void          the bill's journal reversed (unpaid bills only)
 * Bills above the approval limit wait for approval by someone other than the preparer.
 */
import { COMPANY_WIDE_ROLES, computeBillTaxes, computeWithholding } from '@mc/shared';
import { badRequest, conflict, forbidden, notFound } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { findForUpdate } from '../../lib/locking.js';
import { nextNumber } from '../../lib/numbering.js';
import { today } from '../../lib/time.js';
import { sequelize, Bill, GlAccount, Journal, Supplier, SupplierPayment } from '../../models/index.js';
import { bookSettings, postJournal, reverseJournal, systemAccount } from '../accounting/gl.service.js';
import { CONTROL_KEYS } from '../accounting/entries.service.js';
import { financeSettings } from './settings.js';

/** Split `total` over `weights` in proportion, remainder to the largest (exact in pesewas). */
function spread(total, weights) {
  const sum = weights.reduce((a, w) => a + w, 0);
  if (!sum) return weights.map(() => 0);
  const parts = weights.map((w) => Math.floor((total * w) / sum));
  let rest = total - parts.reduce((a, p) => a + p, 0);
  const order = weights.map((w, i) => [w, i]).sort((a, b) => b[0] - a[0]);
  for (let k = 0; rest > 0; k = (k + 1) % order.length, rest -= 1) parts[order[k][1]] += 1;
  return parts;
}

async function postBill(bill, userId, approvedBy, transaction) {
  const { tax } = await financeSettings(transaction);
  const lines = bill.lines.map((l) => ({ accountId: l.accountId, debit: l.amount, memo: l.description }));
  if (bill.taxTotal) {
    if (tax.vatRegistered) lines.push({ account: await systemAccount('VAT_RECOVERABLE', transaction), debit: bill.taxTotal, memo: bill.taxes.map((t) => t.name).join(', ') });
    else spread(bill.taxTotal, bill.lines.map((l) => l.amount)).forEach((amt, i) => lines.push({ accountId: bill.lines[i].accountId, debit: amt, memo: 'VAT and levies (not claimable)' }));
  }
  lines.push({ account: await systemAccount('ACCOUNTS_PAYABLE', transaction), credit: bill.total });
  const supplier = await Supplier.findByPk(bill.supplierId, { transaction });
  return postJournal({ date: bill.billDate, branchId: bill.branchId, sourceType: 'BILL', sourceId: bill.id, narration: `Bill ${bill.billNo} – ${supplier.name}${bill.invoiceNo ? ` invoice ${bill.invoiceNo}` : ''}`, reference: bill.invoiceNo, payee: supplier.name, lines, userId, approvedBy }, transaction);
}

export async function createBill(req, input) {
  return sequelize.transaction(async (transaction) => {
    const supplier = await Supplier.findByPk(input.supplierId, { transaction });
    if (!supplier || !supplier.active) throw badRequest('Choose an active supplier');
    if (input.billDate > today()) throw badRequest('The bill date cannot be in the future');
    if (input.dueDate < input.billDate) throw badRequest('The due date cannot be before the bill date');
    const accounts = new Map((await GlAccount.findAll({ where: { id: input.lines.map((l) => l.accountId) }, transaction })).map((a) => [a.id, a]));
    for (const l of input.lines) {
      const a = accounts.get(l.accountId);
      if (!a || !a.active || a.isCash || CONTROL_KEYS.includes(a.systemKey) || ['INCOME'].includes(a.type)) throw badRequest('Bill lines go to expense, asset or other non-cash accounts');
    }
    const subtotal = input.lines.reduce((a, l) => a + l.amount, 0);
    const { tax } = await financeSettings(transaction);
    const { taxes, taxTotal } = computeBillTaxes(subtotal, input.taxCodes ?? [], tax.rates);
    const total = subtotal + taxTotal;
    const settings = await bookSettings(transaction);
    const pending = total > settings.voucherApprovalLimit;
    const billNo = await nextNumber('bill', { prefix: 'BL', width: 7, transaction });
    const bill = await Bill.create(
      { ...input, billNo, branchId: input.branchId ?? req.user.branchId ?? null, subtotal, taxes, taxTotal, total, paid: 0, status: pending ? 'PENDING' : 'OPEN', createdBy: req.user.id },
      { transaction },
    );
    if (!pending) {
      const j = await postBill(bill, req.user.id, req.user.id, transaction);
      await bill.update({ journalId: j.id, approvedAt: new Date() }, { transaction });
    }
    await audit(req, 'bill.create', 'Bill', bill.id, { billNo, total, status: bill.status }, transaction);
    return bill;
  });
}

async function lockPendingBill(req, id, transaction) {
  const bill = await findForUpdate(Bill, { id }, { transaction });
  if (!bill) throw notFound('Bill');
  if (bill.status !== 'PENDING') throw conflict(`This bill is ${bill.status.toLowerCase()}`, 'INVALID_STATUS');
  if (bill.createdBy === req.user.id) throw forbidden('A bill must be approved by someone other than the person who entered it');
  if (!COMPANY_WIDE_ROLES.includes(req.user.role) && bill.branchId !== req.user.branchId) throw forbidden('This bill belongs to another branch');
  return bill;
}

export async function approveBill(req, id) {
  return sequelize.transaction(async (transaction) => {
    const bill = await lockPendingBill(req, id, transaction);
    const j = await postBill(bill, bill.createdBy, req.user.id, transaction);
    await bill.update({ status: 'OPEN', journalId: j.id, approvedBy: req.user.id, approvedAt: new Date() }, { transaction });
    await audit(req, 'bill.approve', 'Bill', bill.id, {}, transaction);
    return bill;
  });
}

export async function rejectBill(req, id, { reason }) {
  return sequelize.transaction(async (transaction) => {
    const bill = await lockPendingBill(req, id, transaction);
    await bill.update({ status: 'REJECTED', voidReason: reason, approvedBy: req.user.id, approvedAt: new Date() }, { transaction });
    await audit(req, 'bill.reject', 'Bill', bill.id, { reason }, transaction);
    return bill;
  });
}

export async function voidBill(req, id, { reason }) {
  return sequelize.transaction(async (transaction) => {
    const bill = await findForUpdate(Bill, { id }, { transaction });
    if (!bill) throw notFound('Bill');
    if (bill.status !== 'OPEN' || bill.paid > 0) throw conflict('Only an unpaid, posted bill can be voided', 'INVALID_STATUS');
    const j = await Journal.findByPk(bill.journalId, { transaction });
    await reverseJournal(j, { date: today(), narration: `Void of bill ${bill.billNo}: ${reason}`, userId: req.user.id, sourceType: 'BILL' }, transaction);
    await bill.update({ status: 'VOID', voidReason: reason }, { transaction });
    await audit(req, 'bill.void', 'Bill', bill.id, { reason }, transaction);
    return bill;
  });
}

/** Pay one or more of a supplier's open bills; withholding tax is deducted from the cash paid. */
export async function paySupplier(req, { supplierId, date, cashAccountId, allocations, reference }) {
  return sequelize.transaction(async (transaction) => {
    const supplier = await Supplier.findByPk(supplierId, { transaction });
    if (!supplier) throw notFound('Supplier');
    const d = date ?? today();
    if (d > today()) throw badRequest('The payment date cannot be in the future');
    const cash = await GlAccount.findByPk(cashAccountId, { transaction });
    if (!cash || !cash.isCash || !cash.active) throw badRequest('Choose the cash, bank or mobile money account to pay from');
    let amount = 0;
    let whtBase = 0;
    const touched = [];
    for (const a of allocations) {
      const bill = await findForUpdate(Bill, { id: a.billId }, { transaction });
      if (!bill || bill.supplierId !== supplierId) throw badRequest('A bill does not belong to this supplier');
      if (bill.status !== 'OPEN') throw conflict(`Bill ${bill.billNo} is ${bill.status.toLowerCase()}`, 'INVALID_STATUS');
      const due = bill.total - bill.paid;
      if (a.amount <= 0 || a.amount > due) throw badRequest(`Pay between 0.01 and ${(due / 100).toFixed(2)} on bill ${bill.billNo}`);
      amount += a.amount;
      whtBase += Math.round((a.amount * bill.subtotal) / bill.total); // withholding is on the amount before VAT
      touched.push([bill, a.amount]);
    }
    if (!touched.length) throw badRequest('Choose the bills to pay');
    const { tax } = await financeSettings(transaction);
    const wht = computeWithholding(whtBase, supplier.whtCategory, tax);
    const netPaid = amount - wht.amount;
    const paymentNo = await nextNumber('supplier-payment', { prefix: 'SP', width: 7, transaction });
    const branchId = touched[0][0].branchId;
    const lines = [{ account: await systemAccount('ACCOUNTS_PAYABLE', transaction), debit: amount }, { account: cash, credit: netPaid }];
    if (wht.amount) lines.push({ account: await systemAccount('WHT_PAYABLE', transaction), credit: wht.amount, memo: `${wht.ratePct}% withholding – ${supplier.name}` });
    const journal = await postJournal({ date: d, branchId, sourceType: 'SUPPLIER_PAYMENT', narration: `Payment ${paymentNo} to ${supplier.name}`, reference: reference ?? null, payee: supplier.name, lines, userId: req.user.id, approvedBy: req.user.id }, transaction);
    for (const [bill, amt] of touched) await bill.update({ paid: bill.paid + amt, status: bill.paid + amt >= bill.total ? 'PAID' : 'OPEN' }, { transaction });
    const payment = await SupplierPayment.create(
      { paymentNo, supplierId, date: d, cashAccountId, amount, withholding: wht.amount, whtRate: String(wht.ratePct), netPaid, allocations: allocations.map((a) => ({ billId: a.billId, amount: a.amount })), reference: reference ?? null, journalId: journal.id, createdBy: req.user.id },
      { transaction },
    );
    await audit(req, 'supplier.pay', 'SupplierPayment', payment.id, { amount, withholding: wht.amount }, transaction);
    return payment;
  });
}

/** Open bills owed (for the control check and the aging report). */
export async function payablesOutstanding(transaction) {
  const bills = await Bill.findAll({ where: { status: 'OPEN' }, attributes: ['total', 'paid'], transaction });
  return bills.reduce((a, b) => a + b.total - b.paid, 0);
}

