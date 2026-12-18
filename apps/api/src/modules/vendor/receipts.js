/**
 * Receipt numbers for paying the software vendor. The system issues a batch each month (VENDOR_RECEIPTS_PER_MONTH,
 * on the 1st, or when first needed); when a payment is recorded it takes the next unused number of the month, with
 * the payment's details. The vendor can see every number issued, and gets a link (a one-off code, valid 30 days)
 * to check a payment and confirm or refuse it. A number is never used twice: a refused payment keeps its number,
 * marked refused, and the next payment takes a new one.
 */
import crypto from 'node:crypto';
import env from '../../config/env.js';
import { today } from '../../lib/time.js';
import { VendorReceipt } from '../../models/index.js';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O, 1/I: read out and typed without mistakes
const LINK_DAYS = 30;
export const hashCode = (code) => crypto.createHash('sha256').update(String(code)).digest('hex');

/** A new receipt number for a month: VXR-YYMM-XXXXXX (6 random characters, ~1 in a billion to guess). */
function receiptNumber(period) {
  const bytes = crypto.randomBytes(6);
  return `VXR-${period.slice(2, 4)}${period.slice(5, 7)}-${[...bytes].map((b) => ALPHABET[b % ALPHABET.length]).join('')}`;
}

/** Issue `count` receipt numbers for a month. */
export async function issueReceipts(period, count, transaction) {
  const made = [];
  while (made.length < count) {
    const receiptNo = receiptNumber(period);
    if (await VendorReceipt.findOne({ where: { receiptNo }, attributes: ['id'], transaction })) continue;
    made.push(await VendorReceipt.create({ receiptNo, period, status: 'UNUSED' }, { transaction }));
  }
  return made;
}

/** The month's batch, issued once. */
export async function ensureMonthReceipts(period = today().slice(0, 7), transaction) {
  if (await VendorReceipt.count({ where: { period }, transaction })) return 0;
  return (await issueReceipts(period, env.VENDOR_RECEIPTS_PER_MONTH, transaction)).length;
}

/**
 * Give a payment the next unused receipt number of this month (more are issued if the batch is used up), with its
 * details and a new link code for the vendor. Returns { receipt, code }: the code is only ever in the vendor's text.
 */
export async function assignReceipt({ invoiceId, amount, momoReference, paidDate, userId }, transaction) {
  const period = today().slice(0, 7);
  await ensureMonthReceipts(period, transaction);
  const code = crypto.randomBytes(32).toString('base64url');
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const free = await VendorReceipt.findOne({ where: { period, status: 'UNUSED' }, order: [['id', 'ASC']], transaction })
      ?? (await issueReceipts(period, 1, transaction))[0];
    // Taken only if still unused (two payments at once never share a number).
    const [n] = await VendorReceipt.update(
      { status: 'ASSIGNED', invoiceId, amount, momoReference, paidDate, assignedAt: new Date(), assignedBy: userId, checkTokenHash: hashCode(code), checkExpiresAt: new Date(Date.now() + LINK_DAYS * 86_400_000) },
      { where: { id: free.id, status: 'UNUSED' }, transaction },
    );
    if (n) return { receipt: await VendorReceipt.findByPk(free.id, { transaction }), code };
  }
  throw new Error('Could not take a receipt number');
}

/** The vendor's link for a payment. */
export const checkLink = (code) => `${env.WEB_ORIGIN.split(',')[0].trim().replace(/\/+$/, '')}/vendor-check/${code}`;

/** The receipt a link code belongs to (any state, to show what became of it), or null. */
export async function receiptForCode(code) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(String(code ?? ''))) return null;
  return VendorReceipt.findOne({ where: { checkTokenHash: hashCode(code) } });
}

/** The payment waiting on an invoice's receipt: marked confirmed or refused when the vendor decides. */
export async function settleReceipt(invoiceId, { status, via, reason = null }, transaction) {
  await VendorReceipt.update(
    { status, decidedAt: new Date(), decidedVia: via, refusedReason: reason, checkExpiresAt: new Date() },
    { where: { invoiceId, status: 'ASSIGNED' }, transaction },
  );
}

/** Every receipt number issued (newest month first), for the vendor. */
export async function receiptRegister({ period } = {}) {
  const rows = await VendorReceipt.findAll({ where: period ? { period } : {}, order: [['period', 'DESC'], ['id', 'ASC']], include: [{ association: 'invoice', attributes: ['period', 'kind'] }, { association: 'assigner', attributes: ['name'] }] });
  return rows.map((r) => ({
    receiptNo: r.receiptNo, period: r.period, issuedAt: r.createdAt, status: r.status === 'UNUSED' && r.period < today().slice(0, 7) ? 'UNUSED (month over)' : r.status,
    invoiceNo: r.invoice ? `VX-${r.invoice.period.replace('-', '')}` : null, amount: r.invoiceId ? r.amount : null, momoReference: r.momoReference, paidDate: r.paidDate,
    assignedAt: r.assignedAt, assignedBy: r.assigner?.name ?? null, decidedAt: r.decidedAt, decidedVia: r.decidedVia, refusedReason: r.refusedReason,
  }));
}

/** One receipt number, for the vendor to check it was issued here. */
export async function findReceipt(receiptNo) {
  const r = await VendorReceipt.findOne({ where: { receiptNo: String(receiptNo).trim().toUpperCase() } });
  return r ? (await receiptRegister({ period: r.period })).find((x) => x.receiptNo === r.receiptNo) : null;
}

