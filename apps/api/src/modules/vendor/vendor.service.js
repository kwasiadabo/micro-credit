/**
 * The software vendor's monthly bill (Variable-X Solutions).
 *
 * The SikaDesk plan: one monthly fee set by the price band of the company's active loans at the end of the month
 * (modules/vendor/plan.js), with a number of texts included; texts sent above that are added at the extra-text
 * price (modules/sms/allowance.js). On the 1st of the next month the bill is raised and the administrators are
 * reminded (dashboard and text message; again two days before it is due, and on the first day it is late). It is
 * due by the 12th and paid to the vendor by mobile money (VENDOR_MOMO_NUMBER). From the 13th, 5% of the bill is
 * added for every day it stays unpaid.
 *
 * The bill counts as paid only when the vendor confirms it: the company records the MoMo payment and the system gives
 * it the next receipt number of the month from its register (receipts.js) and texts the vendor the details with a link
 * to check and decide (status CONFIRMING; the money has left, so the journal is posted and late charges
 * stop at the payment date), then Variable-X confirms that receipt number (PAID) or refuses the payment (the journal
 * is reversed and the bill is DUE again, with the vendor's reason).
 *
 * The yearly plan: the company can ask for a yearly invoice, 12 months of the plan at today's monthly fee for the price
 * of 10 (VENDOR_YEAR_MONTHS_CHARGED). It is due within VENDOR_PAYMENT_DAYS of being asked for, without late charges;
 * not paid by then, the offer lapses (CANCELLED). Its 12 months start when its payment is recorded (the month then,
 * or after a yearly plan already running); the monthly bills for those months charge only the texts above the allowance.
 * Paying it:  Dr Prepaid software subscription  Cr Mobile money wallet. Each covered month, when its bill is raised:
 *   Dr Software subscription (a twelfth; the last month takes what is left)  Cr Prepaid software subscription.
 *
 * Until 2026-12 every loan carried a software support fee instead (booked to "Software support fees payable" when
 * the customer paid it). Old bills keep their loans × fee; fees still held from that time are used towards the first
 * plan bills.
 *
 * Paying a plan bill:  Dr Software support fees payable (old fees held, up to the plan fee)  Dr Software subscription
 *   (the rest of the plan fee)  Dr Communication (extra texts)  Dr Software support late charges  Cr Mobile money wallet
 * Paying an old bill:  Dr Software support fees payable (the fees)  Dr Software support late charges  Cr Mobile money wallet
 */
import { Op } from 'sequelize';
import { ENTERPRISE_BAND, PLAN_BANDS, VENDOR_ALERT_DAY, VENDOR_PAYMENT_DAYS, VENDOR_YEAR_MONTHS, VENDOR_YEAR_MONTHS_CHARGED, addDays, vendorAmountDue } from '@mc/shared';
import env from '../../config/env.js';
import { audit } from '../../lib/audit.js';
import { badRequest, conflict, notFound } from '../../lib/errors.js';
import { findForUpdate } from '../../lib/locking.js';
import logger from '../../lib/logger.js';
import { today } from '../../lib/time.js';
import { sequelize, Branch, Customer, Journal, Loan, User, VendorInvoice } from '../../models/index.js';
import { paymentAccount, postJournal, reverseJournal, systemAccount } from '../accounting/gl.service.js';
import { queueSms } from '../sms/sms.service.js';
import { roleCodesWith } from '../../lib/roles.js';
import { textsFor } from '../sms/allowance.js';
import { getSettings } from '../calendar/calendar.service.js';
import { activeLoansNow, planFor } from './plan.js';
import { assignReceipt, checkLink, ensureMonthReceipts, settleReceipt } from './receipts.js';

const ghs = (m) => `GH¢${(m / 100).toLocaleString('en-GH', { minimumFractionDigits: 2 })}`;
const monthEnd = (p) => new Date(Date.UTC(Number(p.slice(0, 4)), Number(p.slice(5, 7)), 0)).toISOString().slice(0, 10);
const addMonths = (period, n) => {
  const d = new Date(`${period}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 7);
};
const previousMonth = (iso) => {
  const d = new Date(`${iso.slice(0, 7)}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() - 1);
  return d.toISOString().slice(0, 7);
};
export const dueDateFor = (period) => addDays(monthEnd(period), VENDOR_PAYMENT_DAYS);

export const vendorDetails = async () => ({ name: env.VENDOR_NAME, momoNumber: env.VENDOR_MOMO_NUMBER, paymentDays: VENDOR_PAYMENT_DAYS });

/** The band a bill was charged at, with its name. */
export const bandOf = (code) => (code === ENTERPRISE_BAND.code ? ENTERPRISE_BAND : PLAN_BANDS.find((b) => b.code === code) ?? null);

/**
 * Raise the bill for a month (once), on the 1st of the next: the plan for the active loans then (the month's end)
 * and the texts above its allowance. Old support fees collected that month (loans applied for before the plan)
 * are recorded with it: they are used towards the plan fee when it is paid.
 */
export async function raiseInvoice(period, transaction) {
  const existing = await VendorInvoice.findOne({ where: { period }, transaction });
  if (existing) return existing;
  const loans = await Loan.findAll({ where: { upfrontPaidDate: { [Op.between]: [`${period}-01`, monthEnd(period)] }, supportFee: { [Op.gt]: 0 } }, attributes: ['loanNo', 'supportFee'], order: [['id', 'ASC']], transaction });
  const plan = await planFor(period, await activeLoansNow(transaction), transaction);
  const texts = await textsFor(period, plan);
  const cover = await yearCovering(period, transaction);
  const planFee = cover ? 0 : plan.fee;
  const amount = planFee + texts.extraCost;
  const inv = await VendorInvoice.create({
    period, amount, dueDate: dueDateFor(period), status: amount > 0 ? 'DUE' : 'NIL',
    loans: loans.length, loanNos: loans.map((l) => l.loanNo).join(','), feesCollected: loans.reduce((t, l) => t + l.supportFee, 0),
    activeLoans: plan.activeLoans, band: plan.band.code, planListFee: plan.listFee, planDiscount: plan.discount, planFee, coveredById: cover?.id ?? null,
    textsIncluded: texts.allowance, textsSent: texts.used, extraTexts: texts.extra, textRate: texts.rate, textsAmount: texts.extraCost,
  }, { transaction });
  if (cover) await amortise(inv, cover, transaction);
  return inv;
}

/** A covered month's share of its yearly plan, from Prepaid software subscription to the expense. */
async function amortise(month, year, transaction) {
  const each = Math.round(year.planFee / VENDOR_YEAR_MONTHS);
  const amount = month.period === year.coversTo ? year.planFee - each * (VENDOR_YEAR_MONTHS - 1) : each;
  if (!amount) return;
  await postJournal({
    date: monthEnd(month.period) < today() ? monthEnd(month.period) : today(), sourceType: 'VENDOR_PREPAID', sourceId: month.id,
    narration: `SikaDesk plan for ${month.period}: a twelfth of the yearly plan ${invoiceNo(year.period)}`,
    lines: [{ account: await systemAccount('SOFTWARE_SUBSCRIPTION', transaction), debit: amount }, { account: await systemAccount('PREPAID_SOFTWARE', transaction), credit: amount }],
  }, transaction);
}

/** The yearly plan paying for a month's plan fee: recorded paid (confirmed or waiting for the vendor) and covering it. */
export const yearCovering = (period, transaction) => VendorInvoice.findOne({
  where: { kind: 'YEAR', status: { [Op.in]: ['CONFIRMING', 'PAID'] }, coversFrom: { [Op.lte]: period }, coversTo: { [Op.gte]: period } },
  transaction,
});

/** What a yearly plan would cost today: 12 months of this month's plan fee for the price of 10. */
export async function yearQuote(asOf = today(), transaction) {
  const plan = await planFor(asOf.slice(0, 7), await activeLoansNow(transaction), transaction);
  const free = VENDOR_YEAR_MONTHS - VENDOR_YEAR_MONTHS_CHARGED;
  return { band: plan.band, activeLoans: plan.activeLoans, monthlyFee: plan.fee, listFee: plan.listFee, months: VENDOR_YEAR_MONTHS, monthsCharged: VENDOR_YEAR_MONTHS_CHARGED, freeMonths: free, amount: plan.fee * VENDOR_YEAR_MONTHS_CHARGED, fullPrice: plan.fee * VENDOR_YEAR_MONTHS, saving: plan.fee * free };
}

/** Ask for a yearly invoice at today's plan. One at a time: not while one is waiting to be paid or confirmed. */
export async function requestYearInvoice(req, asOf = today()) {
  return sequelize.transaction(async (transaction) => {
    const pending = await VendorInvoice.findOne({ where: { kind: 'YEAR', status: { [Op.in]: ['DUE', 'CONFIRMING'] } }, transaction });
    if (pending) throw conflict(`The yearly invoice ${invoiceNo(pending.period)} is ${pending.status === 'DUE' ? 'still to be paid' : 'waiting for the vendor to confirm its payment'}`, 'YEAR_PENDING');
    const q = await yearQuote(asOf, transaction);
    if (!q.monthlyFee) throw badRequest('There is no plan fee to pay for a year');
    const period = `Y${asOf.slice(0, 7).replace('-', '')}`;
    const fields = {
      kind: 'YEAR', amount: q.amount, dueDate: addDays(asOf, VENDOR_PAYMENT_DAYS), status: 'DUE', loans: 0, loanNos: null, feesCollected: 0,
      activeLoans: q.activeLoans, band: q.band.code, planListFee: q.listFee, planDiscount: q.listFee - q.monthlyFee, planFee: q.amount, yearMonthlyFee: q.monthlyFee,
      textsIncluded: null, textsSent: 0, extraTexts: 0, textRate: 0, textsAmount: 0, coversFrom: null, coversTo: null, rejectedReason: null,
    };
    const lapsed = await VendorInvoice.findOne({ where: { period }, transaction });
    if (lapsed && lapsed.status !== 'CANCELLED') throw conflict('A yearly plan was already bought this month', 'YEAR_PENDING');
    const inv = lapsed ? await lapsed.update(fields, { transaction }) : await VendorInvoice.create({ period, ...fields }, { transaction });
    await audit(req, 'vendor.year_requested', 'VendorInvoice', inv.id, { invoiceNo: invoiceNo(period), amount: q.amount, monthlyFee: q.monthlyFee, band: q.band.code }, transaction);
    return withAmountDue(inv, asOf);
  });
}

/** Withdraw a yearly invoice not yet paid. */
export async function cancelYearInvoice(req, id) {
  return sequelize.transaction(async (transaction) => {
    const inv = await findForUpdate(VendorInvoice, { id }, { transaction });
    if (!inv || inv.kind !== 'YEAR') throw notFound('Yearly invoice');
    if (inv.status !== 'DUE') throw conflict('Only a yearly invoice not yet paid can be withdrawn', 'NOT_DUE');
    await inv.update({ status: 'CANCELLED' }, { transaction });
    await audit(req, 'vendor.year_cancelled', 'VendorInvoice', inv.id, { invoiceNo: invoiceNo(inv.period) }, transaction);
    return withAmountDue(inv);
  });
}

/** The months a yearly plan paid now covers: from this month, or after a yearly plan already running. */
async function coverageFrom(asOf, transaction) {
  const running = await VendorInvoice.max('coversTo', { where: { kind: 'YEAR', status: { [Op.in]: ['CONFIRMING', 'PAID'] } }, transaction });
  const now = asOf.slice(0, 7);
  return running && running >= now ? addMonths(running, 1) : now;
}

/**
 * A yearly plan's payment refused: the monthly shares taken from it are undone, and the bills it covered get their
 * plan fee back (those not paid yet).
 */
async function uncover(year, transaction) {
  const all = await VendorInvoice.findAll({ where: { coveredById: year.id }, transaction });
  if (all.length) {
    const shares = await Journal.findAll({ where: { sourceType: 'VENDOR_PREPAID', sourceId: all.map((m) => String(m.id)), reversalOfId: null }, transaction });
    const undone = new Set(!shares.length ? [] : (await Journal.findAll({ where: { reversalOfId: shares.map((j) => j.id) }, attributes: ['reversalOfId'], transaction })).map((j) => j.reversalOfId));
    for (const j of shares.filter((x) => !undone.has(x.id))) await reverseJournal(j, { date: today(), narration: `Yearly plan ${invoiceNo(year.period)} not confirmed by the vendor: ${j.narration}`.slice(0, 255), userId: null }, transaction);
  }
  const covered = all.filter((m) => m.status === 'DUE' || m.status === 'NIL');
  for (const m of covered) {
    const plan = await planFor(m.period, m.activeLoans, transaction);
    const amount = plan.fee + (m.textsAmount ?? 0);
    await m.update({ coveredById: null, planListFee: plan.listFee, planDiscount: plan.discount, planFee: plan.fee, amount, status: amount > 0 ? 'DUE' : 'NIL' }, { transaction });
  }
}

/** The invoice number shown to the company: VX-YYYYMM (a yearly plan: VX-YYYYYMM, Y and the month it was asked for). */
export const invoiceNo = (period) => `VX-${period.replace('-', '')}`;

/**
 * Everything on a bill's invoice: its lines (the plan, any discount and extra texts; for an old bill, "N loans × fee",
 * one line per fee), what is owed or was paid, who pays whom, and for an old bill the loans it covers.
 */
export async function invoiceDetail(id) {
  const inv = await VendorInvoice.findByPk(id);
  if (!inv) throw notFound('Bill');
  const nos = (inv.loanNos ?? '').split(',').filter(Boolean);
  const loans = nos.length
    ? await Loan.findAll({
      where: { loanNo: nos },
      attributes: ['loanNo', 'supportFee', 'upfrontPaidDate', 'principal'],
      include: [{ model: Customer, as: 'customer', attributes: ['customerNo', 'firstName', 'lastName'] }, { model: Branch, as: 'branch', attributes: ['name'] }],
      order: [['upfrontPaidDate', 'ASC'], ['loanNo', 'ASC']],
    })
    : [];
  const lines = [];
  if (inv.kind === 'YEAR') {
    const free = VENDOR_YEAR_MONTHS - VENDOR_YEAR_MONTHS_CHARGED;
    lines.push({ year: true, band: bandOf(inv.band), count: VENDOR_YEAR_MONTHS, fee: inv.yearMonthlyFee, amount: inv.yearMonthlyFee * VENDOR_YEAR_MONTHS, coversFrom: inv.coversFrom, coversTo: inv.coversTo });
    lines.push({ free: true, count: free, fee: -inv.yearMonthlyFee, amount: -inv.yearMonthlyFee * free });
  } else if (inv.band) {
    lines.push({ plan: true, band: bandOf(inv.band), activeLoans: inv.activeLoans, count: 1, fee: inv.planListFee, amount: inv.planListFee });
    if (inv.planDiscount) lines.push({ discount: true, count: 1, fee: -inv.planDiscount, amount: -inv.planDiscount });
    if (inv.coveredById) {
      const year = await VendorInvoice.findByPk(inv.coveredById, { attributes: ['period'] });
      const fee = inv.planListFee - inv.planDiscount;
      lines.push({ covered: true, invoiceNo: year ? invoiceNo(year.period) : null, count: 1, fee: -fee, amount: -fee });
    }
  } else {
    const byFee = new Map();
    for (const l of loans) byFee.set(l.supportFee, (byFee.get(l.supportFee) ?? 0) + 1);
    lines.push(...[...byFee].sort((a, b) => a[0] - b[0]).map(([fee, count]) => ({ count, fee, amount: count * fee })));
  }
  if (inv.textsAmount) lines.push({ texts: true, count: inv.extraTexts, fee: inv.textRate, amount: inv.textsAmount, included: inv.textsIncluded, sent: inv.textsSent });
  return { invoiceNo: invoiceNo(inv.period), bill: withAmountDue(inv), lines, loans: inv.band ? [] : loans.map((l) => l.get({ plain: true })), vendor: { ...(await vendorDetails()), address: env.VENDOR_ADDRESS } };
}

/** A bill with what it costs if paid on `asOf`. */
export function withAmountDue(inv, asOf = today()) {
  const plain = inv.get ? inv.get({ plain: true }) : inv;
  plain.planBand = plain.band ? bandOf(plain.band) : null;
  // Old bills (no band): the support fees part and the fee each loan carried, when all carried the same ("N × fee").
  plain.fees = plain.band ? 0 : plain.amount - (plain.textsAmount ?? 0);
  plain.feeEach = !plain.band && plain.loans && plain.fees % plain.loans === 0 ? plain.fees / plain.loans : null;
  plain.invoiceNo = invoiceNo(plain.period);
  delete plain.loanNos;
  if (plain.status !== 'DUE') return { ...plain, daysLate: 0, penalty: plain.penaltyPaid ?? 0, totalDue: 0 };
  if (plain.kind === 'YEAR') return { ...plain, daysLate: 0, penalty: 0, totalDue: plain.amount, overdue: false }; // no late charge: the offer lapses
  const d = vendorAmountDue(plain, asOf);
  return { ...plain, daysLate: d.daysLate, penalty: d.penalty, totalDue: d.total, overdue: d.daysLate > 0 };
}

/** A text to the vendor (VENDOR_ALERT_PHONE, if set) about this company's bills; not counted in the company's texts. */
async function alertVendor(body, dedupeKey) {
  if (!env.VENDOR_ALERT_PHONE) return null;
  const company = (await getSettings()).companyName ?? 'A company';
  return queueSms({ customer: { id: null, firstName: env.VENDOR_NAME, phone: env.VENDOR_ALERT_PHONE, smsOptOut: false }, event: 'VENDOR_ALERT', body: `SikaDesk, ${company}: ${body}`, dedupeKey });
}

/** Reminder text messages to every active administrator with a phone number. */
async function remind(inv, asOf, why) {
  const admins = await User.findAll({ where: { role: await roleCodesWith('vendor.pay'), active: true, phone: { [Op.ne]: null } } }); // whoever can pay the bill
  const d = withAmountDue(inv, asOf);
  const body = d.overdue
    ? `${env.VENDOR_NAME}: the SikaDesk bill for ${inv.period} is ${d.daysLate} day(s) late. Now ${ghs(d.totalDue)} (5% added daily). Pay by MoMo to ${env.VENDOR_MOMO_NUMBER} and record it under Administration > Software vendor.`
    : `${env.VENDOR_NAME}: SikaDesk invoice ${invoiceNo(inv.period)} for ${inv.period}: ${inv.band ? `plan ${ghs(inv.planFee)} (${inv.activeLoans} active loans)` : `${inv.loans} loan(s)${d.feeEach != null && inv.loans ? ` x ${ghs(d.feeEach)}` : ''}`}${inv.textsAmount ? ` + ${inv.extraTexts} extra texts` : ''} = ${ghs(inv.amount)}. Pay by MoMo to ${env.VENDOR_MOMO_NUMBER} by ${inv.dueDate}; after that 5% is added daily. The invoice is under Administration > Software vendor.`;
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
  // A yearly invoice not paid by its date: the offer lapses.
  await VendorInvoice.update({ status: 'CANCELLED' }, { where: { kind: 'YEAR', status: 'DUE', dueDate: { [Op.lt]: asOf } } });
  // This month's receipt numbers, issued on its first run of the month.
  await ensureMonthReceipts(asOf.slice(0, 7)).catch((err) => logger.error({ err }, 'issuing vendor receipt numbers failed'));
  // Payments waiting 2 days or more for the vendor to confirm: one reminder to the vendor a day.
  const stale = await VendorInvoice.findAll({ where: { status: 'CONFIRMING', receiptEnteredAt: { [Op.lte]: new Date(Date.now() - 2 * 86_400_000) } }, order: [['period', 'ASC']] });
  if (stale.length) {
    await alertVendor(`${stale.length} payment${stale.length === 1 ? '' : 's'} waiting 2+ days for your confirmation: ${stale.map((b) => `${invoiceNo(b.period)} ${ghs(b.paidAmount)} receipt ${b.receiptNo}`).join('; ')}. Use the links in the earlier texts or the vendor console.`, `vendor-wait:${asOf}`)
      .catch((err) => logger.error({ err }, 'vendor waiting reminder failed'));
  }
  const due = await VendorInvoice.findAll({ where: { status: 'DUE', kind: 'MONTH' } });
  for (const i of due) {
    const why = asOf === `${asOf.slice(0, 7)}-01` && i.period === previousMonth(asOf) ? 'raised' : asOf === addDays(i.dueDate, -2) ? 'two-days' : asOf === addDays(i.dueDate, 1) ? 'late' : null;
    if (why) await remind(i, asOf, why).catch((err) => logger.error({ err, period: i.period }, 'vendor reminder failed'));
  }
  return inv;
}

/** Bills, newest first, and what is owed today. */
export async function vendorStatus() {
  const asOf = today();
  const payer = [{ model: User, as: 'payer', attributes: ['id', 'name'] }];
  const bills = (await VendorInvoice.findAll({ where: { kind: 'MONTH' }, include: payer, order: [['period', 'DESC']], limit: 36 })).map((i) => withAmountDue(i, asOf));
  const years = (await VendorInvoice.findAll({ where: { kind: 'YEAR' }, include: payer, order: [['period', 'DESC']], limit: 12 })).map((i) => withAmountDue(i, asOf));
  const open = [...years, ...bills].filter((b) => b.status === 'DUE');
  const awaiting = [...years, ...bills].filter((b) => b.status === 'CONFIRMING');
  // This month so far: next month's bill if the month ended today (only the extra texts in a month a yearly plan covers).
  const period = asOf.slice(0, 7);
  const plan = await planFor(period, await activeLoansNow());
  const texts = await textsFor(period, plan);
  const cover = years.find((y) => ['CONFIRMING', 'PAID'].includes(y.status) && y.coversFrom <= period && y.coversTo >= period);
  // The yearly plan to show: one waiting to be paid or confirmed, else the one running (or paid ahead).
  const year = years.find((y) => ['DUE', 'CONFIRMING'].includes(y.status)) ?? years.find((y) => y.status === 'PAID' && y.coversTo >= period) ?? null;
  return {
    vendor: await vendorDetails(),
    owing: open.reduce((t, b) => t + b.totalDue, 0),
    overdue: open.some((b) => b.overdue),
    open,
    awaiting,
    bills,
    years,
    year,
    yearQuote: await yearQuote(asOf),
    thisMonth: {
      period, activeLoans: plan.activeLoans, band: plan.band, listFee: plan.listFee, discount: plan.discount, discountPct: plan.discountPct, fee: cover ? 0 : plan.fee, texts,
      amount: (cover ? 0 : plan.fee) + texts.extraCost, coveredBy: cover ? { id: cover.id, invoiceNo: cover.invoiceNo, coversFrom: cover.coversFrom, coversTo: cover.coversTo, status: cover.status } : null,
    },
  };
}

/**
 * What the company owes Variable-X this month, for the dashboard of branch managers and administrators: the bill to
 * pay (or the last one, paid) and this month's bill so far. Amounts only: no loans or payment details.
 * `show`: the dashboard shows the bill from the VENDOR_ALERT_DAY (25th) of the month, and while a bill is not yet
 * confirmed paid (due by the 12th of the next month, and on until it is); once confirmed it comes off until the 25th.
 */
export async function vendorDue(asOf = today()) {
  const s = await vendorStatus();
  const pick = (b) => b && {
    id: b.id, invoiceNo: b.invoiceNo, period: b.period, status: b.status, amount: b.amount, planFee: b.planFee, planBand: b.planBand,
    activeLoans: b.activeLoans, loans: b.loans, extraTexts: b.extraTexts, textsAmount: b.textsAmount, penalty: b.penalty,
    totalDue: b.totalDue, dueDate: b.dueDate, daysLate: b.daysLate, overdue: !!b.overdue, paidAmount: b.paidAmount, paidDate: b.paidDate,
    receiptNo: b.receiptNo, rejectedReason: b.status === 'DUE' ? b.rejectedReason : null, kind: b.kind, coversFrom: b.coversFrom, coversTo: b.coversTo,
  };
  const t = s.thisMonth;
  return {
    vendor: { name: s.vendor.name, momoNumber: s.vendor.momoNumber, paymentDays: s.vendor.paymentDays },
    owing: s.owing,
    overdue: s.overdue,
    latest: pick(s.bills[0]) ?? null,
    open: s.open.map(pick),
    awaiting: s.awaiting.map(pick),
    // A month a yearly plan covers with no extra texts so far: nothing to show from the 25th.
    show: s.open.length + s.awaiting.length > 0 || (Number(asOf.slice(8, 10)) >= VENDOR_ALERT_DAY && s.thisMonth.amount > 0),
    alertDay: VENDOR_ALERT_DAY,
    thisMonth: { period: t.period, activeLoans: t.activeLoans, band: t.band, fee: t.fee, amount: t.amount, coveredBy: t.coveredBy, texts: { used: t.texts.used, allowance: t.texts.allowance, extra: t.texts.extra, extraCost: t.texts.extraCost } },
    year: pick(s.year),
    yearQuote: { monthlyFee: s.yearQuote.monthlyFee, amount: s.yearQuote.amount, fullPrice: s.yearQuote.fullPrice, saving: s.yearQuote.saving, monthsCharged: s.yearQuote.monthsCharged, freeMonths: s.yearQuote.freeMonths },
  };
}

/**
 * Record that a bill was paid to the vendor by mobile money, with the receipt number the vendor issued for it.
 * It waits for the vendor to confirm that receipt (CONFIRMING) before it counts as paid.
 */
export async function payInvoice(req, id, { momoReference, paidDate }) {
  const { out, code } = await recordPayment(req, id, { momoReference, paidDate });
  await alertVendor(`${out.invoiceNo}${out.kind === 'YEAR' ? ` (yearly plan, ${out.coversFrom} to ${out.coversTo})` : ` (${out.period})`} paid ${ghs(out.paidAmount)} by MoMo ${out.momoReference} on ${out.paidDate}. Receipt ${out.receiptNo}. Check and confirm: ${checkLink(code)}`, `vendor-paid:${out.id}:${out.receiptNo}`)
    .catch((err) => logger.error({ err }, 'vendor payment alert failed'));
  return out;
}

function recordPayment(req, id, { momoReference, paidDate }) {
  return sequelize.transaction(async (transaction) => {
    const inv = await findForUpdate(VendorInvoice, { id }, { transaction });
    if (!inv) throw notFound('Bill');
    if (inv.status !== 'DUE') throw conflict(`This bill is ${{ PAID: 'already paid', CONFIRMING: 'paid and waiting for the vendor to confirm it', CANCELLED: 'withdrawn' }[inv.status] ?? 'nil'}`, 'NOT_DUE');
    const date = paidDate ?? today();
    if (date > today()) throw badRequest('The payment date cannot be in the future');
    if (inv.kind === 'YEAR' && date > inv.dueDate) throw badRequest(`The yearly price had to be paid by ${inv.dueDate}; ask for a new yearly invoice`);
    const d = vendorAmountDue(inv, date);
    const lines = [];
    if (inv.band) {
      // Old support fees still held from that month go towards the plan; the company's own expense is the rest.
      const fromFees = Math.min(inv.feesCollected ?? 0, inv.planFee);
      if (fromFees) lines.push({ account: await systemAccount('SOFTWARE_FEES_PAYABLE', transaction), debit: fromFees });
      // A yearly plan is paid ahead: an asset, taken to the expense a twelfth at a time as its months are billed.
      if (inv.planFee - fromFees) lines.push({ account: await systemAccount(inv.kind === 'YEAR' ? 'PREPAID_SOFTWARE' : 'SOFTWARE_SUBSCRIPTION', transaction), debit: inv.planFee - fromFees });
    } else if (inv.amount - inv.textsAmount) {
      lines.push({ account: await systemAccount('SOFTWARE_FEES_PAYABLE', transaction), debit: inv.amount - inv.textsAmount });
    }
    if (inv.textsAmount) lines.push({ account: await systemAccount('COMMUNICATION', transaction), debit: inv.textsAmount });
    if (d.penalty) lines.push({ account: await systemAccount('SOFTWARE_LATE_CHARGES', transaction), debit: d.penalty });
    lines.push({ account: await paymentAccount('MOBILE_MONEY', {}, transaction), credit: d.total });
    await postJournal({ date, sourceType: 'VENDOR', sourceId: inv.id, narration: `${env.VENDOR_NAME} SikaDesk ${inv.kind === 'YEAR' ? `yearly plan ${invoiceNo(inv.period)}` : inv.band ? `plan for ${inv.period}` : `software support for ${inv.period}`} (MoMo ${momoReference})`, reference: momoReference, lines, userId: req.user.id }, transaction);
    const cover = {};
    if (inv.kind === 'YEAR') {
      cover.coversFrom = await coverageFrom(today(), transaction);
      cover.coversTo = addMonths(cover.coversFrom, VENDOR_YEAR_MONTHS - 1);
    }
    // The next receipt number of the month, with the payment's details; the vendor's link code goes only in its text.
    const { receipt, code } = await assignReceipt({ invoiceId: inv.id, amount: d.total, momoReference, paidDate: date, userId: req.user.id }, transaction);
    const receiptNo = receipt.receiptNo;
    await inv.update({ status: 'CONFIRMING', paidDate: date, paidAmount: d.total, penaltyPaid: d.penalty, momoReference, receiptNo, receiptEnteredAt: new Date(), paidBy: req.user.id, ...cover }, { transaction });
    await audit(req, 'vendor.bill_paid', 'VendorInvoice', inv.id, { period: inv.period, amount: d.total, penalty: d.penalty, momoReference, receiptNo }, transaction);
    return { out: withAmountDue(inv, date), code };
  });
}

const sameReceipt = (a, b) => String(a ?? '').trim().toUpperCase() === String(b ?? '').trim().toUpperCase();

/** For the vendor: bills whose payment waits for it to confirm the receipt number. */
export async function awaitingConfirmation() {
  const bills = await VendorInvoice.findAll({ where: { status: 'CONFIRMING' }, include: [{ model: User, as: 'payer', attributes: ['name'] }], order: [['period', 'ASC']] });
  return bills.map((b) => ({
    id: b.id, invoiceNo: invoiceNo(b.period), period: b.period, amount: b.amount, penaltyPaid: b.penaltyPaid, paidAmount: b.paidAmount,
    paidDate: b.paidDate, momoReference: b.momoReference, receiptNo: b.receiptNo, receiptEnteredAt: b.receiptEnteredAt, enteredBy: b.payer?.name ?? null,
    kind: b.kind, coversFrom: b.coversFrom, coversTo: b.coversTo,
  }));
}

/**
 * The vendor confirms a payment (the receipt number must be the one the company entered: PAID), or refuses it
 * with a reason: the payment journal is reversed and the bill is due again, late charges counting from its due date.
 */
export async function confirmInvoice(req, id, { action, receiptNo, reason, via = 'KEY' }) {
  const done = await sequelize.transaction(async (transaction) => {
    const inv = await findForUpdate(VendorInvoice, { id }, { transaction });
    if (!inv) throw notFound('Bill');
    if (inv.status !== 'CONFIRMING') throw conflict('This bill has no payment waiting for confirmation', 'NOT_CONFIRMING');
    if (action === 'CONFIRM') {
      if (!sameReceipt(receiptNo, inv.receiptNo)) throw conflict('That is not the receipt number given to this payment', 'RECEIPT_MISMATCH');
      await inv.update({ status: 'PAID', confirmedAt: new Date(), rejectedReason: null }, { transaction });
      await settleReceipt(inv.id, { status: 'CONFIRMED', via }, transaction);
      await audit(req, 'vendor.bill_confirmed', 'VendorInvoice', inv.id, { period: inv.period, receiptNo: inv.receiptNo, amount: inv.paidAmount }, transaction);
      return inv;
    }
    await settleReceipt(inv.id, { status: 'REFUSED', via, reason }, transaction);
    const journals = await Journal.findAll({ where: { sourceType: 'VENDOR', sourceId: String(inv.id) }, order: [['id', 'ASC']], transaction });
    const reversed = new Set(journals.map((j) => j.reversalOfId).filter(Boolean));
    const payment = journals.filter((j) => !j.reversalOfId && !reversed.has(j.id)).at(-1);
    if (payment) await reverseJournal(payment, { date: today(), narration: `${env.VENDOR_NAME} did not confirm the payment for ${inv.period} (MoMo ${inv.momoReference}): ${reason}`, userId: null }, transaction);
    const was = { momoReference: inv.momoReference, receiptNo: inv.receiptNo, paidAmount: inv.paidAmount, paidDate: inv.paidDate };
    if (inv.kind === 'YEAR') await uncover(inv, transaction);
    await inv.update({ status: 'DUE', paidDate: null, paidAmount: 0, penaltyPaid: 0, momoReference: null, receiptNo: null, receiptEnteredAt: null, paidBy: null, rejectedReason: reason, coversFrom: null, coversTo: null,
      // A yearly plan refused after its date: time to put the payment right before the offer lapses.
      ...(inv.kind === 'YEAR' && inv.dueDate < addDays(today(), VENDOR_PAYMENT_DAYS) ? { dueDate: addDays(today(), VENDOR_PAYMENT_DAYS) } : {}) }, { transaction });
    await audit(req, 'vendor.bill_rejected', 'VendorInvoice', inv.id, { period: inv.period, reason, ...was }, transaction);
    return inv;
  });
  if (action === 'REJECT') {
    const admins = await User.findAll({ where: { role: await roleCodesWith('vendor.pay'), active: true, phone: { [Op.ne]: null } } });
    const body = `${env.VENDOR_NAME} did not confirm the payment recorded for the SikaDesk bill ${invoiceNo(done.period)}: ${reason}. The bill is due again: see Administration > Software vendor.`;
    for (const a of admins) {
      await queueSms({ customer: { id: null, firstName: a.name, phone: a.phone, smsOptOut: false }, event: 'VENDOR_BILL', body, dedupeKey: `vendor:${done.period}:rejected:${Date.now()}:${a.id}` }).catch((err) => logger.error({ err }, 'vendor rejection text failed'));
    }
  }
  return withAmountDue(done);
}
