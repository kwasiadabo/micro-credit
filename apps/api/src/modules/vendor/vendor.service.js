/**
 * The software vendor's monthly bill (Variable-X Solutions).
 *
 * Every loan whose fees are paid in a month carries the software support fee (company settings; default
 * GH¢10 from SOFTWARE_SUPPORT_FEE).
 * On the 1st of the next month the bill for those loans is raised and the administrators are reminded
 * (dashboard and text message; again on the 10th, and on the first day it is late). It is due by the 12th
 * and paid to the vendor by mobile money (VENDOR_MOMO_NUMBER). From the 13th, 5% of the bill is added
 * for every day it stays unpaid.
 *
 * Ledger: the fee was booked to "Software support fees payable" when the customer paid it. Paying the bill:
 *   Dr Software support fees payable (the bill)  Dr Software support late charges (the late part)  Cr Mobile money wallet
 */
import { Op } from 'sequelize';
import { VENDOR_PAYMENT_DAYS, addDays, vendorAmountDue } from '@mc/shared';
import env from '../../config/env.js';
import { audit } from '../../lib/audit.js';
import { badRequest, conflict, notFound } from '../../lib/errors.js';
import { findForUpdate } from '../../lib/locking.js';
import logger from '../../lib/logger.js';
import { today } from '../../lib/time.js';
import { sequelize, Loan, User, VendorInvoice } from '../../models/index.js';
import { paymentAccount, postJournal, systemAccount } from '../accounting/gl.service.js';
import { queueSms } from '../sms/sms.service.js';
import { getSettings } from '../calendar/calendar.service.js';
import { roleCodesWith } from '../../lib/roles.js';
import { supportFeeMinor } from '../loans/upfront.service.js';

const ghs = (m) => `GH¢${(m / 100).toLocaleString('en-GH', { minimumFractionDigits: 2 })}`;
const monthEnd = (p) => new Date(Date.UTC(Number(p.slice(0, 4)), Number(p.slice(5, 7)), 0)).toISOString().slice(0, 10);
const previousMonth = (iso) => {
  const d = new Date(`${iso.slice(0, 7)}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() - 1);
  return d.toISOString().slice(0, 7);
};
export const dueDateFor = (period) => addDays(monthEnd(period), VENDOR_PAYMENT_DAYS);

export const vendorDetails = async () => ({ name: env.VENDOR_NAME, momoNumber: env.VENDOR_MOMO_NUMBER, feePerLoan: supportFeeMinor(await getSettings()), paymentDays: VENDOR_PAYMENT_DAYS });

/** Raise the bill for a month (once). Loans count when their fees were paid in that month. */
export async function raiseInvoice(period, transaction) {
  const existing = await VendorInvoice.findOne({ where: { period }, transaction });
  if (existing) return existing;
  const loans = await Loan.findAll({ where: { upfrontPaidDate: { [Op.between]: [`${period}-01`, monthEnd(period)] }, supportFee: { [Op.gt]: 0 } }, attributes: ['loanNo', 'supportFee'], order: [['id', 'ASC']], transaction });
  const amount = loans.reduce((t, l) => t + l.supportFee, 0);
  return VendorInvoice.create({ period, loans: loans.length, amount, dueDate: dueDateFor(period), status: amount > 0 ? 'DUE' : 'NIL', loanNos: loans.map((l) => l.loanNo).join(',') }, { transaction });
}

/** A bill with what it costs if paid on `asOf`. */
export function withAmountDue(inv, asOf = today()) {
  const plain = inv.get ? inv.get({ plain: true }) : inv;
  delete plain.loanNos;
  if (plain.status !== 'DUE') return { ...plain, daysLate: 0, penalty: plain.penaltyPaid ?? 0, totalDue: 0 };
  const d = vendorAmountDue(plain, asOf);
  return { ...plain, daysLate: d.daysLate, penalty: d.penalty, totalDue: d.total, overdue: d.daysLate > 0 };
}

/** Reminder text messages to every active administrator with a phone number. */
async function remind(inv, asOf, why) {
  const admins = await User.findAll({ where: { role: await roleCodesWith('vendor.pay'), active: true, phone: { [Op.ne]: null } } }); // whoever can pay the bill
  const d = withAmountDue(inv, asOf);
  const body = d.overdue
    ? `${env.VENDOR_NAME}: the software support bill for ${inv.period} is ${d.daysLate} day(s) late. Now ${ghs(d.totalDue)} (5% added daily). Pay by MoMo to ${env.VENDOR_MOMO_NUMBER} and record it under Administration > Software vendor.`
    : `${env.VENDOR_NAME}: software support bill for ${inv.period}: ${inv.loans} loan(s), ${ghs(inv.amount)}. Pay by MoMo to ${env.VENDOR_MOMO_NUMBER} by ${inv.dueDate}; after that 5% is added daily.`;
  for (const a of admins) {
    await queueSms({ customer: { id: null, firstName: a.name, phone: a.phone, smsOptOut: false }, event: 'VENDOR_BILL', body, dedupeKey: `vendor:${inv.period}:${why}:${a.id}` });
  }
  await inv.update({ remindedOn: [inv.remindedOn, asOf].filter(Boolean).join(',').slice(0, 60) });
}

/**
 * Daily (07:00, worker): raise last month's bill if it doesn't exist yet, and remind the administrators on
 * the 1st, on the 10th and on the first day the bill is late.
 */
export async function vendorDaily(asOf = today()) {
  const inv = await raiseInvoice(previousMonth(asOf));
  const due = await VendorInvoice.findAll({ where: { status: 'DUE' } });
  for (const i of due) {
    const why = asOf === `${asOf.slice(0, 7)}-01` && i.period === previousMonth(asOf) ? 'raised' : asOf === addDays(i.dueDate, -2) ? 'two-days' : asOf === addDays(i.dueDate, 1) ? 'late' : null;
    if (why) await remind(i, asOf, why).catch((err) => logger.error({ err, period: i.period }, 'vendor reminder failed'));
  }
  return inv;
}

/** Bills, newest first, and what is owed today. */
export async function vendorStatus() {
  const asOf = today();
  const bills = (await VendorInvoice.findAll({ include: [{ model: User, as: 'payer', attributes: ['id', 'name'] }], order: [['period', 'DESC']], limit: 36 })).map((i) => withAmountDue(i, asOf));
  const open = bills.filter((b) => b.status === 'DUE');
  // Fees collected this month so far (next month's bill).
  const period = asOf.slice(0, 7);
  const thisMonth = await Loan.findAll({ where: { upfrontPaidDate: { [Op.between]: [`${period}-01`, asOf] }, supportFee: { [Op.gt]: 0 } }, attributes: ['supportFee'] });
  return {
    vendor: await vendorDetails(),
    owing: open.reduce((t, b) => t + b.totalDue, 0),
    overdue: open.some((b) => b.overdue),
    open,
    bills,
    thisMonth: { period, loans: thisMonth.length, amount: thisMonth.reduce((t, l) => t + l.supportFee, 0) },
  };
}

/** Record that a bill was paid to the vendor by mobile money. */
export async function payInvoice(req, id, { momoReference, paidDate }) {
  return sequelize.transaction(async (transaction) => {
    const inv = await findForUpdate(VendorInvoice, { id }, { transaction });
    if (!inv) throw notFound('Bill');
    if (inv.status !== 'DUE') throw conflict(`This bill is ${inv.status === 'PAID' ? 'already paid' : 'nil'}`, 'NOT_DUE');
    const date = paidDate ?? today();
    if (date > today()) throw badRequest('The payment date cannot be in the future');
    const d = vendorAmountDue(inv, date);
    const lines = [{ account: await systemAccount('SOFTWARE_FEES_PAYABLE', transaction), debit: inv.amount }];
    if (d.penalty) lines.push({ account: await systemAccount('SOFTWARE_LATE_CHARGES', transaction), debit: d.penalty });
    lines.push({ account: await paymentAccount('MOBILE_MONEY', {}, transaction), credit: d.total });
    await postJournal({ date, sourceType: 'VENDOR', sourceId: inv.id, narration: `${env.VENDOR_NAME} software support for ${inv.period} (MoMo ${momoReference})`, reference: momoReference, lines, userId: req.user.id }, transaction);
    await inv.update({ status: 'PAID', paidDate: date, paidAmount: d.total, penaltyPaid: d.penalty, momoReference, paidBy: req.user.id }, { transaction });
    await audit(req, 'vendor.bill_paid', 'VendorInvoice', inv.id, { period: inv.period, amount: d.total, penalty: d.penalty, momoReference }, transaction);
    return withAmountDue(inv, date);
  });
}
