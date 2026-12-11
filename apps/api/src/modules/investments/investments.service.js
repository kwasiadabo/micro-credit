/**
 * Investments: money placed with the company by an investor for a fixed term, at the yearly rate the product
 * gives that term.
 *
 *   Capture   the money is received (receipt IR…) and the investment waits for approval by someone else.
 *             Books: Dr cash/bank/MoMo  Cr Investor funds.     Rejected: the money is handed back (the reverse).
 *   Approve   the payment schedule is made: interest each month or quarter, or all at maturity, then the
 *             principal at maturity. Interest = amount × rate × days ÷ 365 for each period (simple, actual days).
 *   Due       on each due date the payment falls due and waits on the payouts due list.
 *             Books: Dr Interest on investments (gross)  Cr Withholding tax payable  Cr Investment interest payable (net).
 *   Pay       a cashier pays it (cash, bank, cheque or MoMo) and records it; payment advice IP….
 *             Books: Dr Investment interest payable  Dr Investor funds (principal)  Cr cash/bank.
 *   Maturity  the investor's instruction: pay out; roll the principal over (interest paid); or roll principal
 *             and interest over. A rollover is a new investment at the product's current rate for the term.
 *   Early     asked for by staff and approved by someone else. Interest for the days held is worked out again
 *             at the product's early-closing rate; interest already credited above that is taken off the payout.
 *
 * Withholding tax: the company rate (default 8%) is frozen on the investment; exempt investors pay none.
 */
import { Op } from 'sequelize';
import { addDays, addMonths, daysBetween } from '@mc/shared';
import { audit } from '../../lib/audit.js';
import { badRequest, conflict, forbidden, notFound } from '../../lib/errors.js';
import { findForUpdate } from '../../lib/locking.js';
import { nextNumber } from '../../lib/numbering.js';
import { today } from '../../lib/time.js';
import { withTx } from '../../lib/tx.js';
import { assertBackdateAllowed, scopeWhere } from '../../middleware/auth.js';
import { sequelize, Branch, CompanyBankAccount, Investment, InvestmentPayment, InvestmentProduct, Investor, User } from '../../models/index.js';
import { getSettings } from '../calendar/calendar.service.js';
import { paymentAccount, postJournal, systemAccount } from '../accounting/gl.service.js';
import { queueSms } from '../sms/sms.service.js';

export const PAYOUT_FREQUENCIES = ['MATURITY', 'MONTHLY', 'QUARTERLY'];
export const MATURITY_INSTRUCTIONS = ['PAYOUT', 'ROLLOVER_PRINCIPAL', 'ROLLOVER_ALL'];
export const MONEY_METHODS = ['CASH', 'BANK_TRANSFER', 'CHEQUE', 'MOBILE_MONEY'];
const MONTHS_PER = { MONTHLY: 1, QUARTERLY: 3 };
const FREQ_TEXT = { MATURITY: 'at maturity', MONTHLY: 'monthly', QUARTERLY: 'quarterly' };

const ghs = (m) => `GH₵${(Number(m ?? 0) / 100).toLocaleString('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const dmy = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '');

/** Interest for `days` on `amount` at `ratePct` a year: simple, actual days over 365. */
export const interestFor = (amount, ratePct, days) => Math.round((amount * Number(ratePct) * Math.max(0, days)) / 100 / 365);
export const whtOn = (interest, whtPct) => Math.round((interest * Number(whtPct)) / 100);

/** Branch staff see their branch; head office sees all. (Investors have no loan officer.) */
export const investmentScope = (user) => scopeWhere(user, { officerField: null });
export function assertInvestmentScope(user, record) {
  for (const [k, v] of Object.entries(investmentScope(user))) if (record[k] !== v) throw forbidden('This record is outside your branch');
}

// --- Products ------------------------------------------------------------------------------------------
export function rateForTerm(product, months) {
  const t = (product.terms ?? []).find((x) => Number(x.months) === Number(months));
  return t ? String(t.ratePct) : null;
}

export async function saveProduct(req, id, input) {
  return sequelize.transaction(async (transaction) => {
    const terms = [...input.terms].sort((a, b) => a.months - b.months);
    if (new Set(terms.map((t) => t.months)).size !== terms.length) throw badRequest('Each term can be listed once');
    if (input.maxAmount != null && input.maxAmount < input.minAmount) throw badRequest('The largest amount is below the smallest');
    const data = { ...input, terms, payoutOptions: [...new Set(input.payoutOptions)].join(','), earlyRatePct: String(input.earlyRatePct) };
    let p;
    if (id) {
      p = await InvestmentProduct.findByPk(id, { transaction });
      if (!p) throw notFound('Investment product');
      delete data.code;
      await p.update(data, { transaction });
    } else {
      const code = (input.code || input.name.replace(/[^A-Za-z0-9]+/g, '-').toUpperCase()).slice(0, 20);
      if (await InvestmentProduct.findOne({ where: { code }, transaction })) throw conflict(`The code ${code} is already used`, 'DUPLICATE');
      p = await InvestmentProduct.create({ ...data, code, createdBy: req.user.id }, { transaction });
    }
    await audit(req, id ? 'investment_product.update' : 'investment_product.create', 'InvestmentProduct', p.id, data, transaction);
    return p;
  });
}

// --- Investors -----------------------------------------------------------------------------------------
export async function saveInvestor(req, id, input) {
  return sequelize.transaction(async (transaction) => {
    if (input.whtExempt && !input.whtExemptReason) throw badRequest('Give the reason the investor is exempt from withholding tax');
    const scope = investmentScope(req.user);
    let inv;
    if (id) {
      inv = await findForUpdate(Investor, { id }, { transaction });
      if (!inv) throw notFound('Investor');
      assertInvestmentScope(req.user, inv);
      const data = { ...input };
      if (scope.branchId !== undefined) delete data.branchId; // branch staff can't move an investor elsewhere
      await inv.update(data, { transaction });
    } else {
      const branchId = scope.branchId ?? input.branchId;
      if (!branchId) throw badRequest('Choose the branch');
      if (!(await Branch.findByPk(branchId, { transaction }))) throw badRequest('Unknown branch');
      const investorNo = await nextNumber('investor', { prefix: 'INV', width: 6, transaction });
      inv = await Investor.create({ ...input, branchId, investorNo, createdBy: req.user.id }, { transaction });
    }
    await audit(req, id ? 'investor.update' : 'investor.create', 'Investor', inv.id, input, transaction);
    return inv;
  });
}

// --- The payment schedule ------------------------------------------------------------------------------
/** Periods of an investment: interest each month/quarter (the last one may be shorter), principal at the end. */
export function buildSchedule({ amount, ratePct, whtPct, startDate, termMonths, payoutFrequency }) {
  const maturityDate = addMonths(startDate, termMonths);
  const step = MONTHS_PER[payoutFrequency];
  const ends = [];
  if (step) for (let m = step; m < termMonths; m += step) ends.push(addMonths(startDate, m));
  ends.push(maturityDate);
  let from = startDate;
  const rows = ends.map((to, i) => {
    const days = daysBetween(from, to);
    const interest = interestFor(amount, ratePct, days);
    const wht = whtOn(interest, whtPct);
    const last = i === ends.length - 1;
    const row = { seq: i + 1, kind: last ? 'MATURITY' : 'INTEREST', dueDate: to, periodFrom: from, periodTo: to, days, interest, wht, principal: last ? amount : 0, net: interest - wht + (last ? amount : 0) };
    from = to;
    return row;
  });
  return { maturityDate, rows, interest: rows.reduce((t, r) => t + r.interest, 0), wht: rows.reduce((t, r) => t + r.wht, 0) };
}

/** Lines given as signed amounts (positive = debit), so a negative adjustment lands on the other side. */
const signed = (account, amount, memo) => (amount >= 0 ? { account, debit: amount, memo } : { account, credit: -amount, memo });

async function journal(inv, date, narration, lines, userId, transaction) {
  return postJournal({ date, branchId: inv.branchId, sourceType: 'INVESTMENT', sourceId: inv.id, narration: `${narration} – ${inv.investmentNo}`, reference: inv.investmentNo, lines: lines.filter((l) => l.debit || l.credit), userId }, transaction);
}

/** A payment falling due: the interest becomes an expense, the tax owed to GRA, the rest owed to the investor. */
async function accrue(inv, row, userId, transaction) {
  if (!row.interest) return;
  await journal(inv, row.dueDate, row.kind === 'EARLY_CLOSE' ? 'Early closing interest adjustment' : `Interest ${dmy(row.periodFrom)}–${dmy(row.periodTo)}`, [
    signed(await systemAccount('INVESTMENT_INTEREST', transaction), row.interest),
    signed(await systemAccount('WHT_PAYABLE', transaction), -row.wht),
    signed(await systemAccount('INVESTMENT_INTEREST_PAYABLE', transaction), -(row.interest - row.wht)),
  ], userId, transaction);
}

// --- Capture, approve, reject --------------------------------------------------------------------------
export async function captureInvestment(req, input) {
  return sequelize.transaction(async (transaction) => {
    const investor = await Investor.findByPk(input.investorId, { transaction });
    if (!investor) throw notFound('Investor');
    assertInvestmentScope(req.user, investor);
    if (investor.status !== 'ACTIVE') throw badRequest('This investor is not active');
    const p = await InvestmentProduct.findByPk(input.productId, { transaction });
    if (!p || !p.active) throw badRequest('Choose an active investment product');
    const standard = rateForTerm(p, input.termMonths);
    if (standard == null) throw badRequest(`${p.name} is offered for ${(p.terms ?? []).map((t) => t.months).join(', ')} months`);
    // A rate agreed with the investor replaces the product's, with a reason; the product may cap it.
    const negotiated = input.ratePct != null && Number(input.ratePct) !== Number(standard);
    if (negotiated && !input.rateReason) throw badRequest(`The standard rate for ${input.termMonths} months is ${Number(standard)}%: give the reason for agreeing ${Number(input.ratePct)}%`);
    if (negotiated && p.maxRatePct != null && Number(input.ratePct) > Number(p.maxRatePct)) throw badRequest(`${p.name} allows at most ${Number(p.maxRatePct)}% a year`);
    const ratePct = negotiated ? String(input.ratePct) : standard;
    if (!p.payoutOptions.split(',').includes(input.payoutFrequency)) throw badRequest(`${p.name} pays interest ${p.payoutOptions.split(',').map((o) => FREQ_TEXT[o]).join(' or ')}`);
    if (input.payoutFrequency === 'QUARTERLY' && input.termMonths < 3) throw badRequest('Quarterly interest needs a term of at least 3 months');
    if (input.amount < p.minAmount) throw badRequest(`The smallest investment in ${p.name} is ${ghs(p.minAmount)}`);
    if (p.maxAmount != null && input.amount > p.maxAmount) throw badRequest(`The largest investment in ${p.name} is ${ghs(p.maxAmount)}`);
    if (['BANK_TRANSFER', 'CHEQUE'].includes(input.fundedBy) && !input.bankAccountId) throw badRequest('Choose the bank account the money went into');
    const receivedDate = input.receivedDate ?? today();
    if (receivedDate > today()) throw badRequest('The date received cannot be in the future');
    assertBackdateAllowed(req.user, receivedDate, today(), 'Money received');
    const settings = await getSettings(transaction);
    const whtPct = investor.whtExempt ? '0' : String(settings.investmentWhtPct ?? 8);
    const plan = buildSchedule({ amount: input.amount, ratePct, whtPct, startDate: receivedDate, termMonths: input.termMonths, payoutFrequency: input.payoutFrequency });
    const investmentNo = await nextNumber('investment', { prefix: 'IV', width: 7, transaction });
    const receiptNo = await nextNumber('investment-receipt', { prefix: 'IR', width: 7, transaction });
    const inv = await Investment.create({
      investmentNo, investorId: investor.id, branchId: investor.branchId, productId: p.id, amount: input.amount, ratePct, earlyRatePct: String(p.earlyRatePct), termMonths: input.termMonths,
      standardRatePct: negotiated ? standard : null, rateReason: negotiated ? input.rateReason : null,
      payoutFrequency: input.payoutFrequency, maturityInstruction: input.maturityInstruction, whtPct, receivedDate, startDate: receivedDate, maturityDate: plan.maturityDate, expectedInterest: plan.interest,
      fundedBy: input.fundedBy, bankAccountId: input.bankAccountId ?? null, reference: input.reference ?? null, receiptNo, status: 'PENDING', capturedBy: req.user.id, notes: input.notes ?? null,
    }, { transaction });
    await journal(inv, receivedDate, `Investment received from ${investor.name} (${receiptNo})`, [
      { account: await paymentAccount(input.fundedBy, { branchId: inv.branchId, bankAccountId: inv.bankAccountId }, transaction), debit: inv.amount },
      { account: await systemAccount('INVESTOR_FUNDS', transaction), credit: inv.amount },
    ], req.user.id, transaction);
    await audit(req, 'investment.capture', 'Investment', inv.id, { investmentNo, receiptNo, investor: investor.investorNo, amount: inv.amount, ratePct, ...(negotiated && { standardRatePct: standard, rateReason: input.rateReason }), termMonths: inv.termMonths, payoutFrequency: inv.payoutFrequency, fundedBy: inv.fundedBy }, transaction);
    return inv;
  });
}

async function loadForAction(req, id, transaction) {
  const inv = await findForUpdate(Investment, { id }, { transaction });
  if (!inv) throw notFound('Investment');
  assertInvestmentScope(req.user, inv);
  return inv;
}

async function createSchedule(inv, transaction) {
  const plan = buildSchedule(inv);
  await InvestmentPayment.bulkCreate(plan.rows.map((r) => ({ ...r, investmentId: inv.id, status: 'SCHEDULED' })), { transaction });
  return plan;
}

export async function approveInvestment(req, id) {
  const inv = await sequelize.transaction(async (transaction) => {
    const inv = await loadForAction(req, id, transaction);
    if (inv.status !== 'PENDING') throw conflict(`This investment is ${inv.status.toLowerCase().replace('_', ' ')}`, 'INVALID_STATUS');
    if (inv.capturedBy === req.user.id) throw forbidden('Someone other than the person who captured it must approve it');
    await inv.update({ status: 'ACTIVE', approvedBy: req.user.id, approvedAt: new Date() }, { transaction });
    await createSchedule(inv, transaction);
    const investor = await Investor.findByPk(inv.investorId, { transaction });
    await notify(investor, `Dear ${investor.name}, your investment ${inv.investmentNo} of ${ghs(inv.amount)} at ${Number(inv.ratePct)}% a year for ${inv.termMonths} months is confirmed. It matures on ${dmy(inv.maturityDate)}.`, `inv-approved-${inv.id}`, req.user.id, transaction);
    await audit(req, 'investment.approve', 'Investment', inv.id, { investmentNo: inv.investmentNo }, transaction);
    return inv;
  });
  await processDue({ asOf: today(), userId: req.user.id }); // a backdated one may already have payments due
  return inv;
}

export async function rejectInvestment(req, id, { reason }) {
  return sequelize.transaction(async (transaction) => {
    const inv = await loadForAction(req, id, transaction);
    if (inv.status !== 'PENDING') throw conflict(`This investment is ${inv.status.toLowerCase().replace('_', ' ')}`, 'INVALID_STATUS');
    if (inv.capturedBy === req.user.id) throw forbidden('Someone other than the person who captured it must decide');
    const date = today();
    await inv.update({ status: 'REJECTED', closeType: 'REJECTED', closedDate: date, rejectedBy: req.user.id, rejectedReason: reason }, { transaction });
    // The money goes back to the investor the way it came in.
    await journal(inv, date, `Investment rejected, money returned (${inv.receiptNo})`, [
      { account: await systemAccount('INVESTOR_FUNDS', transaction), debit: inv.amount },
      { account: await paymentAccount(inv.fundedBy, { branchId: inv.branchId, bankAccountId: inv.bankAccountId }, transaction), credit: inv.amount },
    ], req.user.id, transaction);
    await audit(req, 'investment.reject', 'Investment', inv.id, { investmentNo: inv.investmentNo, reason }, transaction);
    return inv;
  });
}

// --- Payments falling due, maturity and rollover --------------------------------------------------------
let running = null;
/**
 * Everything due up to `asOf`: interest periods and maturities become due (and are booked), rollovers are made,
 * and investors are reminded 7 days before maturity. Safe to run any number of times (end of day, and whenever
 * the payouts list is opened).
 */
export function processDue({ asOf = today(), userId = null } = {}) {
  running = (running ?? Promise.resolve()).then(() => runDue(asOf, userId)).finally(() => { running = null; });
  return running;
}

async function runDue(asOf, userId) {
  let due = 0;
  let rolled = 0;
  const rows = await InvestmentPayment.findAll({ where: { status: 'SCHEDULED', dueDate: { [Op.lte]: asOf } }, attributes: ['id'], order: [['dueDate', 'ASC'], ['seq', 'ASC']], raw: true });
  for (const { id } of rows) {
    const r = await sequelize.transaction(async (transaction) => {
      const row = await findForUpdate(InvestmentPayment, { id }, { transaction });
      if (row.status !== 'SCHEDULED') return null;
      const inv = await findForUpdate(Investment, { id: row.investmentId }, { transaction });
      if (inv.status !== 'ACTIVE') return null;
      await accrue(inv, row, userId, transaction);
      if (row.kind !== 'MATURITY') {
        await row.update({ status: 'DUE' }, { transaction });
        return 'due';
      }
      return mature(inv, row, userId, transaction);
    });
    if (r === 'due') due += 1;
    if (r === 'rolled') rolled += 1;
  }
  // Seven days' notice of maturity.
  const soon = await Investment.findAll({ where: { status: 'ACTIVE', maturityReminderSent: false, maturityDate: { [Op.lte]: addDays(asOf, 7), [Op.gt]: asOf } }, include: [{ model: Investor, as: 'investor' }] });
  for (const inv of soon) {
    await sequelize.transaction(async (transaction) => {
      const what = { PAYOUT: 'It will be paid out', ROLLOVER_PRINCIPAL: 'The principal will be rolled over and the interest paid', ROLLOVER_ALL: 'It will be rolled over with its interest' }[inv.maturityInstruction];
      await notify(inv.investor, `Dear ${inv.investor.name}, your investment ${inv.investmentNo} of ${ghs(inv.amount)} matures on ${dmy(inv.maturityDate)}. ${what}. To change this, call us before ${dmy(inv.maturityDate)}.`, `inv-remind-${inv.id}`, userId, transaction);
      await inv.update({ maturityReminderSent: true }, { transaction });
    });
  }
  return { due, rolled };
}

/** The maturity payment fell due: pay out, or roll over as the investor asked. */
async function mature(inv, row, userId, transaction) {
  const investor = await Investor.findByPk(inv.investorId, { transaction });
  // A change not approved by the maturity date lapses: the instruction in force is carried out.
  if (instructionChangePending(inv)) await inv.update({ instructionChange: { ...inv.instructionChange, status: 'LAPSED', decidedAt: new Date().toISOString() } }, { transaction });
  let next = null;
  if (inv.maturityInstruction !== 'PAYOUT') {
    const p = await InvestmentProduct.findByPk(inv.productId, { transaction });
    const productRate = p?.active ? rateForTerm(p, inv.termMonths) : null;
    // A rate agreed with the investor carries over; otherwise the product's rate for the term today.
    const agreed = inv.standardRatePct != null;
    const ratePct = productRate == null ? null : agreed ? String(inv.ratePct) : productRate;
    if (ratePct != null) {
      const all = inv.maturityInstruction === 'ROLLOVER_ALL';
      const amount = inv.amount + (all ? row.interest - row.wht : 0);
      const settings = await getSettings(transaction);
      const whtPct = investor.whtExempt ? '0' : String(settings.investmentWhtPct ?? 8);
      const plan = buildSchedule({ amount, ratePct, whtPct, startDate: row.dueDate, termMonths: inv.termMonths, payoutFrequency: inv.payoutFrequency });
      const investmentNo = await nextNumber('investment', { prefix: 'IV', width: 7, transaction });
      next = await Investment.create({
        investmentNo, investorId: inv.investorId, branchId: inv.branchId, productId: inv.productId, amount, ratePct, earlyRatePct: String(p.earlyRatePct), termMonths: inv.termMonths,
        payoutFrequency: inv.payoutFrequency, maturityInstruction: inv.maturityInstruction, whtPct, receivedDate: row.dueDate, startDate: row.dueDate, maturityDate: plan.maturityDate, expectedInterest: plan.interest,
        fundedBy: 'ROLLOVER', status: 'ACTIVE', rolloverOfId: inv.id, capturedBy: userId, approvedAt: new Date(), notes: `Rolled over from ${inv.investmentNo}`,
        ...(agreed && { standardRatePct: productRate, rateReason: `Agreed rate kept from ${inv.investmentNo}: ${inv.rateReason ?? ''}`.trim().slice(0, 255) }),
      }, { transaction });
      await createSchedule(next, transaction);
      if (all) {
        // The interest is not paid out: it becomes part of the new investment.
        await journal(inv, row.dueDate, `Interest rolled into ${investmentNo}`, [
          { account: await systemAccount('INVESTMENT_INTEREST_PAYABLE', transaction), debit: row.interest - row.wht },
          { account: await systemAccount('INVESTOR_FUNDS', transaction), credit: row.interest - row.wht },
        ], userId, transaction);
        await row.update({ status: 'ROLLED' }, { transaction });
      } else {
        // Only the interest is paid; the principal stays invested.
        await row.update({ status: row.interest ? 'DUE' : 'ROLLED', principal: 0, net: row.interest - row.wht }, { transaction });
      }
      await inv.update({ rolledIntoId: next.id, closeType: 'ROLLOVER', closedDate: row.dueDate, status: (await openPayments(inv.id, transaction)) ? 'PAYOUT_DUE' : 'CLOSED' }, { transaction });
      await notify(investor, `Dear ${investor.name}, your investment ${inv.investmentNo} has matured and ${ghs(amount)} is reinvested as ${investmentNo} at ${Number(ratePct)}% a year until ${dmy(plan.maturityDate)}.${all ? '' : ` Interest of ${ghs(row.interest - row.wht)} is ready for payment.`}`, `inv-rolled-${inv.id}`, userId, transaction);
      return 'rolled';
    }
  }
  // Pay out (also when a rollover can't be made: the term is no longer offered).
  await row.update({ status: 'DUE' }, { transaction });
  await inv.update({ status: 'PAYOUT_DUE', closeType: 'MATURITY', closedDate: row.dueDate, notes: inv.maturityInstruction !== 'PAYOUT' ? `Could not roll over: ${inv.termMonths} months is no longer offered. ${inv.notes ?? ''}`.trim().slice(0, 500) : inv.notes }, { transaction });
  await notify(investor, `Dear ${investor.name}, your investment ${inv.investmentNo} has matured. ${ghs(row.net)} is ready for payment.`, `inv-matured-${inv.id}`, userId, transaction);
  return 'due';
}

const openPayments = (investmentId, transaction) => InvestmentPayment.count({ where: { investmentId, status: ['SCHEDULED', 'DUE'] }, transaction });

// --- Early closing -------------------------------------------------------------------------------------
/**
 * Closing before maturity on `date`: interest for the days held at the early-closing rate, less the interest
 * already credited (payments already due or paid). A negative adjustment is taken off the principal returned.
 */
export async function earlyQuote(inv, date = today(), transaction) {
  if (date < inv.startDate) throw badRequest('The closing date is before the investment started');
  if (date >= inv.maturityDate) throw badRequest('On or after the maturity date the investment matures normally');
  const days = daysBetween(inv.startDate, date);
  const earlyRate = earlyRateOf(inv);
  const earned = interestFor(inv.amount, earlyRate, days);
  const credited = (await InvestmentPayment.findAll({ where: { investmentId: inv.id, status: ['DUE', 'PAID'] }, attributes: ['interest', 'wht', 'net', 'status', 'principal'], transaction }));
  const creditedInterest = credited.reduce((t, r) => t + r.interest, 0);
  const unpaid = credited.filter((r) => r.status === 'DUE').reduce((t, r) => t + r.net, 0);
  const interest = earned - creditedInterest;
  const wht = whtOn(interest, inv.whtPct);
  return {
    date, days, earlyRatePct: Number(earlyRate), fullRatePct: Number(inv.ratePct), earned, credited: creditedInterest, interest, wht,
    principal: inv.amount, net: inv.amount + interest - wht, unpaidDue: unpaid, totalToInvestor: inv.amount + interest - wht + unpaid,
    atFullRate: interestFor(inv.amount, inv.ratePct, days),
  };
}

export async function requestEarlyClose(req, id, { reason, date }) {
  return sequelize.transaction(async (transaction) => {
    const inv = await loadForAction(req, id, transaction);
    if (inv.status !== 'ACTIVE') throw conflict('Only a running investment can be closed early', 'INVALID_STATUS');
    if (inv.earlyCloseRequest) throw conflict('An early closing is already waiting for approval', 'PENDING_REQUEST');
    if (instructionChangePending(inv)) throw conflict('A change of the maturity instruction is waiting for approval: decide it first', 'PENDING_REQUEST');
    const d = date ?? today();
    if (d > today()) throw badRequest('The closing date cannot be in the future');
    assertBackdateAllowed(req.user, d, today(), 'An early closing dated');
    const quote = await earlyQuote(inv, d, transaction);
    await inv.update({ earlyCloseRequest: { date: d, reason, requestedBy: req.user.id, requestedByName: req.user.name, requestedAt: new Date().toISOString(), quote } }, { transaction });
    await audit(req, 'investment.early_close_request', 'Investment', inv.id, { investmentNo: inv.investmentNo, reason, quote }, transaction);
    return inv;
  });
}

export async function decideEarlyClose(req, id, { approve, notes }) {
  return sequelize.transaction(async (transaction) => {
    const inv = await loadForAction(req, id, transaction);
    const r = inv.earlyCloseRequest;
    if (!r || inv.status !== 'ACTIVE') throw conflict('No early closing is waiting for approval', 'NO_REQUEST');
    if (!approve) {
      await inv.update({ earlyCloseRequest: null }, { transaction });
      await audit(req, 'investment.early_close_decline', 'Investment', inv.id, { investmentNo: inv.investmentNo, notes }, transaction);
      return inv;
    }
    if (r.requestedBy === req.user.id) throw forbidden('Someone other than the person who asked must approve the early closing');
    // Anything that fell due meanwhile is booked first, so the quote counts it.
    const quote = await earlyQuote(inv, r.date, transaction);
    await InvestmentPayment.update({ status: 'CANCELLED' }, { where: { investmentId: inv.id, status: 'SCHEDULED' }, transaction });
    const seq = (await InvestmentPayment.max('seq', { where: { investmentId: inv.id }, transaction })) + 1;
    const row = await InvestmentPayment.create({ investmentId: inv.id, seq, kind: 'EARLY_CLOSE', dueDate: r.date, periodFrom: inv.startDate, periodTo: r.date, days: quote.days, interest: quote.interest, wht: quote.wht, principal: inv.amount, net: quote.net, status: 'DUE' }, { transaction });
    if (row.net < 0) throw badRequest('The interest already paid is more than the amount invested: settle this by hand');
    await accrue(inv, row, req.user.id, transaction);
    await inv.update({ status: 'PAYOUT_DUE', closeType: 'EARLY', closedDate: r.date, earlyCloseRequest: { ...r, approvedBy: req.user.id, approvedByName: req.user.name, approvedAt: new Date().toISOString(), quote } }, { transaction });
    const investor = await Investor.findByPk(inv.investorId, { transaction });
    await notify(investor, `Dear ${investor.name}, your investment ${inv.investmentNo} has been closed early. ${ghs(quote.totalToInvestor)} is ready for payment.`, `inv-early-${inv.id}`, req.user.id, transaction);
    await audit(req, 'investment.early_close', 'Investment', inv.id, { investmentNo: inv.investmentNo, quote, notes }, transaction);
    return inv;
  });
}

// --- Changing the maturity instruction ------------------------------------------------------------------
const INSTRUCTION_TEXT = { PAYOUT: 'paid out', ROLLOVER_PRINCIPAL: 'the principal rolled over and the interest paid', ROLLOVER_ALL: 'rolled over with its interest' };
export const instructionChangePending = (inv) => inv.instructionChange?.status === 'PENDING';
/** SQL condition for "a change is waiting for approval" (the request is stored as JSON text). */
export const pendingChangeWhere = { instructionChange: { [Op.like]: '%"status":"PENDING"%' } };

/** Ask to change what happens at maturity; someone else approves it, before the maturity date. */
export async function requestInstructionChange(req, id, { instruction, reason }) {
  return sequelize.transaction(async (transaction) => {
    const inv = await loadForAction(req, id, transaction);
    if (inv.status !== 'ACTIVE') throw conflict('Only a running investment can have its maturity instruction changed', 'INVALID_STATUS');
    if (today() >= inv.maturityDate) throw conflict('The investment matures today: it is too late to change what happens at maturity', 'TOO_LATE');
    if (instructionChangePending(inv)) throw conflict('A change is already waiting for approval', 'PENDING_REQUEST');
    if (inv.earlyCloseRequest) throw conflict('An early closing is waiting for approval', 'PENDING_REQUEST');
    if (instruction === inv.maturityInstruction) throw badRequest('That is already the instruction');
    const change = { status: 'PENDING', from: inv.maturityInstruction, to: instruction, reason, requestedBy: req.user.id, requestedByName: req.user.name, requestedAt: new Date().toISOString() };
    await inv.update({ instructionChange: change }, { transaction });
    await audit(req, 'investment.instruction_change_request', 'Investment', inv.id, { investmentNo: inv.investmentNo, from: change.from, to: instruction, reason }, transaction);
    return inv;
  });
}

export async function decideInstructionChange(req, id, { approve, notes }) {
  return sequelize.transaction(async (transaction) => {
    const inv = await loadForAction(req, id, transaction);
    const c = inv.instructionChange;
    if (!instructionChangePending(inv) || inv.status !== 'ACTIVE') throw conflict('No change is waiting for approval', 'NO_REQUEST');
    if (approve && c.requestedBy === req.user.id) throw forbidden('Someone other than the person who asked must approve the change');
    if (approve && today() >= inv.maturityDate) throw conflict('The investment has reached maturity: it is too late to change', 'TOO_LATE');
    const decided = { ...c, status: approve ? 'APPROVED' : 'DECLINED', decidedBy: req.user.id, decidedByName: req.user.name, decidedAt: new Date().toISOString(), notes: notes ?? null };
    await inv.update({ instructionChange: decided, ...(approve && { maturityInstruction: c.to }) }, { transaction });
    if (approve) {
      const investor = await Investor.findByPk(inv.investorId, { transaction });
      await notify(investor, `Dear ${investor.name}, at maturity on ${dmy(inv.maturityDate)} your investment ${inv.investmentNo} will now be ${INSTRUCTION_TEXT[c.to]}.`, `inv-instruction-${inv.id}-${Date.now()}`, req.user.id, transaction);
    }
    await audit(req, approve ? 'investment.instruction_change' : 'investment.instruction_change_decline', 'Investment', inv.id, { investmentNo: inv.investmentNo, from: c.from, to: c.to, notes }, transaction);
    return inv;
  });
}

// --- Paying ----------------------------------------------------------------------------------------------
export async function payPayment(req, paymentId, input) {
  return sequelize.transaction(async (transaction) => {
    const row = await findForUpdate(InvestmentPayment, { id: paymentId }, { transaction });
    if (!row) throw notFound('Payment');
    const inv = await findForUpdate(Investment, { id: row.investmentId }, { transaction });
    assertInvestmentScope(req.user, inv);
    if (row.status !== 'DUE') throw conflict(row.status === 'PAID' ? `Already paid (${row.adviceNo})` : 'This payment is not due yet', 'INVALID_STATUS');
    if (['BANK_TRANSFER', 'CHEQUE'].includes(input.method) && !input.bankAccountId) throw badRequest('Choose the bank account it is paid from');
    const paidDate = input.paidDate ?? today();
    if (paidDate > today()) throw badRequest('The payment date cannot be in the future');
    if (paidDate < row.dueDate) throw badRequest('A payment cannot be paid before it is due');
    assertBackdateAllowed(req.user, paidDate, today(), 'A payment dated');
    const adviceNo = await nextNumber('investment-payment', { prefix: 'IP', width: 7, transaction });
    await journal(inv, paidDate, `${row.kind === 'INTEREST' ? 'Interest' : row.kind === 'EARLY_CLOSE' ? 'Early closing' : 'Maturity'} paid (${adviceNo})`, [
      signed(await systemAccount('INVESTMENT_INTEREST_PAYABLE', transaction), row.interest - row.wht),
      signed(await systemAccount('INVESTOR_FUNDS', transaction), row.principal),
      { account: await paymentAccount(input.method, { branchId: inv.branchId, bankAccountId: input.bankAccountId }, transaction), credit: row.net },
    ], req.user.id, transaction);
    await row.update({ status: 'PAID', paidDate, method: input.method, bankAccountId: input.bankAccountId ?? null, reference: input.reference ?? null, adviceNo, paidBy: req.user.id, paidAt: new Date() }, { transaction });
    if (inv.status === 'PAYOUT_DUE' && !(await openPayments(inv.id, transaction))) await inv.update({ status: 'CLOSED' }, { transaction });
    const investor = await Investor.findByPk(inv.investorId, { transaction });
    await notify(investor, `Dear ${investor.name}, ${ghs(row.net)} has been paid to you on investment ${inv.investmentNo}${row.wht ? ` (interest ${ghs(row.interest)}, tax withheld ${ghs(row.wht)})` : ''}. Ref ${adviceNo}.`, `inv-paid-${row.id}`, req.user.id, transaction);
    await audit(req, 'investment.pay', 'Investment', inv.id, { investmentNo: inv.investmentNo, adviceNo, kind: row.kind, net: row.net, method: input.method }, transaction);
    return row;
  });
}

// --- Text messages ---------------------------------------------------------------------------------------
async function notify(investor, body, dedupeKey, userId, transaction) {
  if (!investor?.phone) return;
  const who = { id: null, firstName: investor.name, phone: investor.phone, smsOptOut: investor.smsOptOut };
  await queueSms({ customer: who, event: 'INVESTMENT', body, dedupeKey, createdBy: userId }, transaction);
}

// --- Reading -----------------------------------------------------------------------------------------------
/** Closing early never pays more than running to maturity: the lower of the early-closing and agreed rates. */
export const earlyRateOf = (inv) => String(Math.min(Number(inv.earlyRatePct), Number(inv.ratePct)));

/** Interest earned from the start up to `asOf` (gross), whatever has been paid. */
export const earnedTo = (inv, asOf = today()) => {
  const end = [asOf, inv.closedDate, inv.maturityDate].filter(Boolean).sort()[0];
  return interestFor(inv.amount, inv.closeType === 'EARLY' ? earlyRateOf(inv) : inv.ratePct, daysBetween(inv.startDate, end));
};

export const investmentInclude = [
  { model: Investor, as: 'investor', attributes: ['id', 'investorNo', 'name', 'phone', 'type', 'whtExempt', 'payoutMethod', 'bankName', 'bankAccountName', 'bankAccountNumber', 'momoNumber', 'momoName'] },
  { model: InvestmentProduct, as: 'product', attributes: ['id', 'code', 'name'] },
  { model: Branch, as: 'branch', attributes: ['id', 'name'] },
];

export async function investmentDetail(req, id) {
  const inv = await Investment.findByPk(id, {
    include: [
      ...investmentInclude,
      { model: CompanyBankAccount, as: 'bankAccount', attributes: ['id', 'bankName', 'accountNumber'] },
      { model: User, as: 'capturer', attributes: ['id', 'name'] },
      { model: User, as: 'approver', attributes: ['id', 'name'] },
      { model: InvestmentPayment, as: 'payments', include: [{ model: User, as: 'payer', attributes: ['id', 'name'] }] },
    ],
    order: [[{ model: InvestmentPayment, as: 'payments' }, 'seq', 'ASC']],
  });
  if (!inv) throw notFound('Investment');
  assertInvestmentScope(req.user, inv);
  const links = await Investment.findAll({ where: { id: [inv.rolloverOfId, inv.rolledIntoId].filter(Boolean) }, attributes: ['id', 'investmentNo'] });
  const out = inv.get({ plain: true });
  out.rolloverOf = links.find((l) => l.id === inv.rolloverOfId) ?? null;
  out.rolledInto = links.find((l) => l.id === inv.rolledIntoId) ?? null;
  out.earnedToDate = inv.status === 'PENDING' || inv.status === 'REJECTED' ? 0 : earnedTo(inv);
  out.paid = inv.payments.filter((p) => p.status === 'PAID').reduce((t, p) => ({ interest: t.interest + p.interest, wht: t.wht + p.wht, net: t.net + p.net }), { interest: 0, wht: 0, net: 0 });
  return out;
}
