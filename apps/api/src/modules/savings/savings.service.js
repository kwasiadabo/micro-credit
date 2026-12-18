/**
 * Savings products, interest, fixed deposits and susu.
 *
 *   Savings interest  monthly, on the lowest balance in the month (no interest if it fell below the
 *                     product's minimum balance): Dr Interest on savings  Cr Customer savings
 *   Fixed deposit     placed from cash, bank, mobile money or the customer's savings: Dr payment/Savings  Cr Fixed deposits.
 *                     Simple interest for the term, paid at maturity: Dr Fixed deposits, Dr Interest  Cr Savings/Cash.
 *                     Broken early: interest for the days held, less the product's break penalty (share of it forfeited).
 *                     Rolled over: principal + interest become a new deposit.
 *   Susu              a product the company sets up: the cycle (days) and the commission (days' contribution kept
 *                     each cycle). Every susu account is on one. An agreed daily contribution is collected by an
 *                     agent; at the end of each cycle the company keeps the commission: Dr Susu deposits  Cr Susu commission.
 */
import { Op } from 'sequelize';
import { addDays, addMonths, daysBetween, percentOf, companyWide, portfolioOnly } from '@mc/shared';
import { audit } from '../../lib/audit.js';
import { codeFor } from '../../lib/codes.js';
import { badRequest, conflict, notFound } from '../../lib/errors.js';
import { findForUpdate } from '../../lib/locking.js';
import { nextNumber } from '../../lib/numbering.js';
import { today } from '../../lib/time.js';
import { assertInScope } from '../../middleware/auth.js';
import { sequelize, Account, AccountTransaction, Customer, FixedDeposit, Loan, SavingsProduct, SavingsRun } from '../../models/index.js';
import { post } from '../accounts/ledger.service.js';
import { cashAccount, paymentAccount, postJournal, systemAccount } from '../accounting/gl.service.js';
import { assertMayCollect } from '../collections/accounts.service.js';

const ghs = (m) => `GH₵${(m / 100).toLocaleString('en-GH', { minimumFractionDigits: 2 })}`;
const monthEnd = (period) => new Date(Date.UTC(Number(period.slice(0, 4)), Number(period.slice(5, 7)), 0)).toISOString().slice(0, 10);

// --- Products ----------------------------------------------------------------------------------------
export async function saveProduct(req, id, input) {
  if (input.kind === 'FIXED_DEPOSIT' && !input.terms) throw badRequest('List the terms (months) a fixed deposit may run for, e.g. 3,6,12');
  const terms = input.terms ? [...new Set(String(input.terms).split(/[,\s]+/).filter(Boolean).map(Number))] : null;
  if (terms && terms.some((t) => !Number.isInteger(t) || t < 1 || t > 120)) throw badRequest('Terms are whole months from 1 to 120');
  const data = { ...input, terms: terms ? terms.sort((a, b) => a - b).join(',') : null };
  const p = id ? await SavingsProduct.findByPk(id) : null;
  if (id && !p) throw notFound('Collateral product');
  if (!data.code) {
    if (p) delete data.code;
    else data.code = await codeFor(SavingsProduct, data, { max: 12 });
  }
  if (data.code && (await SavingsProduct.findOne({ where: { code: data.code, ...(p && { id: { [Op.ne]: p.id } }) } }))) throw conflict(`Product code ${data.code} is already used`, 'DUPLICATE_CODE');
  const saved = p ? await p.update(data) : await SavingsProduct.create(data);
  await audit(req, id ? 'savings_product.update' : 'savings_product.create', 'SavingsProduct', saved.id, input);
  return saved;
}

// --- Accounts with a product -------------------------------------------------------------------------
export async function assertProduct(productId, kind, transaction) {
  if (!productId) return null;
  const p = await SavingsProduct.findByPk(productId, { transaction });
  if (!p || !p.active) throw badRequest('Choose an active collateral product');
  if (p.kind !== kind) throw badRequest(`That product is for ${p.kind.replace('_', ' ').toLowerCase()} accounts`);
  return p;
}

/** A withdrawal may not take a savings account below its product's minimum balance. */
export async function assertMinimum(account, amount, transaction) {
  if (account.type !== 'SAVINGS' || !account.savingsProductId) return;
  const p = await SavingsProduct.findByPk(account.savingsProductId, { transaction });
  if (p?.minBalance && account.balance - amount < p.minBalance) throw badRequest(`${p.name} keeps a minimum balance of ${ghs(p.minBalance)}`);
}

/**
 * While a customer is repaying a loan their savings stay with the company: no cash withdrawals and no moving
 * savings into a fixed deposit. (Repaying the loan from savings, and applying collateral, are still allowed.)
 */
export async function assertNoActiveLoan(account, transaction) {
  if (account.type !== 'SAVINGS') return;
  const loans = await Loan.findAll({ where: { customerId: account.customerId, status: 'ACTIVE' }, attributes: ['loanNo'], transaction });
  if (loans.length) throw conflict(`Collateral can't be refunded while the customer is repaying a loan (${loans.map((l) => l.loanNo).join(', ')}). The collateral can be used to pay the loan instead.`, 'LOAN_IN_PROGRESS');
}

// --- Monthly interest on savings ---------------------------------------------------------------------
/** Lowest balance of an account during a month (opening balance included). */
async function lowestBalance(account, start, end, transaction) {
  const before = await AccountTransaction.findOne({ where: { accountId: account.id, txnDate: { [Op.lt]: start } }, order: [['id', 'DESC']], attributes: ['balanceAfter'], transaction });
  const during = await AccountTransaction.findAll({ where: { accountId: account.id, txnDate: { [Op.between]: [start, end] } }, order: [['id', 'ASC']], attributes: ['id', 'balanceAfter'], transaction });
  // Balance going into the month. A new account counts deposits made on the 1st itself; otherwise it started at 0.
  let opening = before?.balanceAfter ?? 0;
  let rest = during;
  if (!before && account.openedDate <= start) {
    const firstDay = await AccountTransaction.findAll({ where: { accountId: account.id, txnDate: start }, order: [['id', 'ASC']], attributes: ['id', 'balanceAfter'], transaction });
    if (firstDay.length) {
      opening = firstDay.at(-1).balanceAfter;
      const ids = new Set(firstDay.map((t) => t.id));
      rest = during.filter((t) => !ids.has(t.id));
    }
  }
  return Math.min(opening, ...rest.map((t) => t.balanceAfter));
}

/** What a month's interest run would pay (nothing is saved). */
export async function interestPreview(period, transaction) {
  const start = `${period}-01`;
  const end = monthEnd(period);
  const accounts = await Account.findAll({
    where: { type: 'SAVINGS', status: 'ACTIVE', savingsProductId: { [Op.ne]: null }, openedDate: { [Op.lte]: end } },
    include: [{ model: SavingsProduct, as: 'savingsProduct', where: { kind: 'SAVINGS', ratePct: { [Op.gt]: 0 } } }, { model: Customer, as: 'customer', attributes: ['id', 'customerNo', 'firstName', 'lastName'] }],
    transaction,
  });
  const lines = [];
  for (const a of accounts) {
    const low = await lowestBalance(a, start, end, transaction);
    const p = a.savingsProduct;
    const eligible = low > 0 && low >= (p.minBalance ?? 0);
    // Rate a year ÷ 12 on the lowest balance.
    const interest = eligible ? Math.round((low * Number(p.ratePct)) / 100 / 12) : 0;
    if (interest > 0) lines.push({ accountId: a.id, accountNo: a.accountNo, branchId: a.branchId, customer: `${a.customer.firstName} ${a.customer.lastName}`, product: p.name, ratePct: Number(p.ratePct), lowestBalance: low, interest });
  }
  return { period, date: end, lines, total: lines.reduce((t, l) => t + l.interest, 0) };
}

export async function runInterest(req, period) {
  const end = monthEnd(period);
  if (end >= today()) throw badRequest('Interest for a month is paid once the month is over');
  return sequelize.transaction(async (transaction) => {
    if (await SavingsRun.findOne({ where: { kind: 'INTEREST', period }, transaction })) throw conflict(`Interest for ${period} has already been paid`, 'ALREADY_RUN');
    const preview = await interestPreview(period, transaction);
    const byBranch = new Map();
    for (const l of preview.lines) {
      const account = await findForUpdate(Account, { id: l.accountId }, { transaction });
      await post(account, { type: 'INTEREST', direction: 'CREDIT', amount: l.interest, txnDate: end, userId: req.user.id, reference: `INT ${period}`, narration: `Interest for ${period} at ${l.ratePct}% a year` }, transaction);
      byBranch.set(l.branchId, (byBranch.get(l.branchId) ?? 0) + l.interest);
    }
    const [exp, sav] = await Promise.all([systemAccount('SAVINGS_INTEREST', transaction), systemAccount('SAVINGS', transaction)]);
    for (const [branchId, amount] of byBranch) {
      await postJournal({ date: end, branchId, sourceType: 'SAVINGS_INTEREST', narration: `Interest on cash collateral for ${period}`, lines: [{ account: exp, debit: amount }, { account: sav, credit: amount }], userId: req.user.id }, transaction);
    }
    const run = await SavingsRun.create({ kind: 'INTEREST', period, total: preview.total, accounts: preview.lines.length, lines: preview.lines, createdBy: req.user.id }, { transaction });
    await audit(req, 'savings.interest_run', 'SavingsRun', run.id, { period, total: preview.total, accounts: preview.lines.length }, transaction);
    return run;
  });
}

// --- Fixed deposits ----------------------------------------------------------------------------------
const fdInterest = (amount, ratePct, days) => Math.round((amount * Number(ratePct) * days) / 100 / 365);

export async function openFixedDeposit(req, input) {
  return sequelize.transaction(async (transaction) => {
    const customer = await Customer.findByPk(input.customerId, { transaction });
    if (!customer) throw notFound('Customer');
    assertInScope(req.user, customer);
    if (customer.status !== 'ACTIVE') throw badRequest('Customer is not active');
    const p = await assertProduct(input.productId, 'FIXED_DEPOSIT', transaction);
    if (!p) throw badRequest('Choose a fixed deposit product');
    const terms = String(p.terms ?? '').split(',').map(Number);
    if (!terms.includes(input.termMonths)) throw badRequest(`${p.name} runs for ${terms.join(', ')} months`);
    if (input.amount < (p.minBalance ?? 0)) throw badRequest(`The smallest deposit for ${p.name} is ${ghs(p.minBalance)}`);
    const startDate = today();
    const maturityDate = addMonths(startDate, input.termMonths);
    const interestAtMaturity = fdInterest(input.amount, p.ratePct, daysBetween(startDate, maturityDate));
    const depositNo = await nextNumber('fixed-deposit', { prefix: 'FD', width: 7, transaction });
    const fd = await FixedDeposit.create({ depositNo, customerId: customer.id, branchId: customer.branchId, productId: p.id, amount: input.amount, ratePct: p.ratePct, termMonths: input.termMonths, startDate, maturityDate, interestAtMaturity, fundedFrom: input.fundedFrom, createdBy: req.user.id }, { transaction });
    let debit;
    if (input.fundedFrom === 'SAVINGS') {
      const s = await Account.findOne({ where: { customerId: customer.id, type: 'SAVINGS', status: 'ACTIVE' }, transaction });
      if (!s) throw badRequest('The customer has no active collateral account');
      const locked = await findForUpdate(Account, { id: s.id }, { transaction });
      await assertNoActiveLoan(locked, transaction);
      await assertMinimum(locked, input.amount, transaction);
      await post(locked, { type: 'FD_PLACEMENT', direction: 'DEBIT', amount: input.amount, txnDate: startDate, userId: req.user.id, reference: depositNo, narration: `Moved to fixed deposit ${depositNo}` }, transaction);
      debit = await systemAccount('SAVINGS', transaction);
    } else {
      debit = await paymentAccount(input.fundedFrom, { branchId: customer.branchId, bankAccountId: input.bankAccountId }, transaction);
    }
    await postJournal({ date: startDate, branchId: customer.branchId, sourceType: 'FIXED_DEPOSIT', sourceId: fd.id, narration: `Fixed deposit ${depositNo} placed`, lines: [{ account: debit, debit: input.amount }, { account: await systemAccount('FIXED_DEPOSITS', transaction), credit: input.amount }], userId: req.user.id }, transaction);
    await audit(req, 'fixed_deposit.open', 'FixedDeposit', fd.id, { depositNo, amount: input.amount, termMonths: input.termMonths }, transaction);
    return fd;
  });
}

/** What closing a deposit today pays: full interest at or after maturity, reduced interest before. */
export async function closingQuote(fd, date = today(), transaction) {
  const p = await SavingsProduct.findByPk(fd.productId, { transaction });
  const matured = date >= fd.maturityDate;
  if (matured) return { matured, interest: fd.interestAtMaturity, earned: fd.interestAtMaturity, penalty: 0, total: fd.amount + fd.interestAtMaturity };
  const earned = fdInterest(fd.amount, fd.ratePct, Math.max(0, daysBetween(fd.startDate, date)));
  const penalty = percentOf(earned, String(p?.breakPenaltyPct ?? 0));
  return { matured, earned, penalty, breakPenaltyPct: Number(p?.breakPenaltyPct ?? 0), interest: earned - penalty, total: fd.amount + earned - penalty };
}

export async function closeFixedDeposit(req, id, { paidTo, rollover = false, termMonths }) {
  return sequelize.transaction(async (transaction) => {
    const fd = await findForUpdate(FixedDeposit, { id }, { transaction });
    if (!fd) throw notFound('Fixed deposit');
    const customer = await Customer.findByPk(fd.customerId, { transaction });
    assertInScope(req.user, customer);
    if (fd.status !== 'ACTIVE') throw conflict(`This deposit is already ${fd.status.toLowerCase()}`, 'NOT_ACTIVE');
    const date = today();
    const q = await closingQuote(fd, date, transaction);
    if (rollover && !q.matured) throw badRequest('Only a matured deposit can be rolled over');
    const FD = await systemAccount('FIXED_DEPOSITS', transaction);
    const INT = await systemAccount('SAVINGS_INTEREST', transaction);
    const lines = [{ account: FD, debit: fd.amount }];
    if (q.interest) lines.push({ account: INT, debit: q.interest });
    let next = null;
    if (rollover) {
      const p = await SavingsProduct.findByPk(fd.productId, { transaction });
      const months = termMonths ?? fd.termMonths;
      if (!String(p.terms ?? '').split(',').map(Number).includes(months)) throw badRequest(`${p.name} runs for ${p.terms} months`);
      const amount = q.total;
      const maturityDate = addMonths(date, months);
      const depositNo = await nextNumber('fixed-deposit', { prefix: 'FD', width: 7, transaction });
      next = await FixedDeposit.create({ depositNo, customerId: fd.customerId, branchId: fd.branchId, productId: fd.productId, amount, ratePct: p.ratePct, termMonths: months, startDate: date, maturityDate, interestAtMaturity: fdInterest(amount, p.ratePct, daysBetween(date, maturityDate)), fundedFrom: 'ROLLOVER', rolloverOf: fd.id, createdBy: req.user.id }, { transaction });
      lines.push({ account: FD, credit: amount });
    } else if (paidTo === 'SAVINGS') {
      const s = await Account.findOne({ where: { customerId: fd.customerId, type: 'SAVINGS', status: 'ACTIVE' }, transaction });
      if (!s) throw badRequest('The customer has no active collateral account');
      const locked = await findForUpdate(Account, { id: s.id }, { transaction });
      await post(locked, { type: 'FD_PAYOUT', direction: 'CREDIT', amount: q.total, txnDate: date, userId: req.user.id, reference: fd.depositNo, narration: `Fixed deposit ${fd.depositNo}: ${ghs(fd.amount)} + interest ${ghs(q.interest)}` }, transaction);
      lines.push({ account: await systemAccount('SAVINGS', transaction), credit: q.total });
    } else {
      lines.push({ account: await cashAccount(fd.branchId, transaction), credit: q.total });
    }
    await postJournal({ date, branchId: fd.branchId, sourceType: 'FIXED_DEPOSIT', sourceId: fd.id, narration: `Fixed deposit ${fd.depositNo} ${rollover ? 'rolled over' : q.matured ? 'paid at maturity' : 'broken early'}`, lines, userId: req.user.id }, transaction);
    await fd.update({ status: q.matured ? 'PAID' : 'BROKEN', closedDate: date, interestPaid: q.interest, paidTo: rollover ? 'ROLLOVER' : paidTo, closedBy: req.user.id }, { transaction });
    await audit(req, 'fixed_deposit.close', 'FixedDeposit', fd.id, { ...q, paidTo, rollover, newDeposit: next?.depositNo }, transaction);
    return { deposit: fd, quote: q, rolledInto: next };
  });
}

// --- Susu --------------------------------------------------------------------------------------------
/** Contributions recorded by an agent in one go (one cash deposit per account). `clientRef` makes a resend harmless. */
export async function collectSusu(req, { date, items, clientRef }) {
  await assertMayCollect(req.user); // a loan officer with an old day not accounted for
  return sequelize.transaction(async (transaction) => {
    const done = [];
    for (const [i, it] of items.entries()) {
      const ref = clientRef ? `${clientRef}:${i}` : null;
      if (ref && (await AccountTransaction.findOne({ where: { reference: ref }, transaction }))) {
        done.push({ accountId: it.accountId, duplicate: true });
        continue;
      }
      const account = await findForUpdate(Account, { id: it.accountId }, { transaction });
      if (!account || account.type !== 'SUSU') throw badRequest('Only susu accounts can take susu contributions');
      const customer = await Customer.findByPk(account.customerId, { transaction });
      assertInScope(req.user, customer);
      if (account.status !== 'ACTIVE') throw badRequest(`Susu account ${account.accountNo} is not active`);
      const t = await post(account, { type: 'DEPOSIT', direction: 'CREDIT', amount: it.amount, txnDate: date, userId: req.user.id, reference: ref ?? `SUSU ${date}`, narration: 'Susu contribution' }, transaction);
      const { postSavings } = await import('../accounting/postings.js');
      await postSavings(account, { kind: 'deposit', amount: it.amount, date, userId: req.user.id, reference: account.accountNo }, transaction);
      done.push({ accountId: account.id, accountNo: account.accountNo, amount: it.amount, balance: t.balanceAfter });
    }
    await audit(req, 'susu.collect', 'Account', null, { date, count: items.length, total: items.reduce((a, x) => a + x.amount, 0) }, transaction);
    return done;
  });
}

/** Today's collection list for an agent (or the branch). */
export async function susuSheet(req, { agentId }) {
  const where = { type: 'SUSU', status: 'ACTIVE' };
  if (agentId) where.agentId = agentId;
  else if (portfolioOnly(req.user)) where.agentId = req.user.id;
  else if (!companyWide(req.user)) where.branchId = req.user.branchId;
  const rows = await Account.findAll({ where, include: [{ model: Customer, as: 'customer', attributes: ['id', 'customerNo', 'firstName', 'lastName', 'phone', 'address'] }, { model: SavingsProduct, as: 'savingsProduct', attributes: ['id', 'name', 'susuCycleDays', 'susuCommissionDays'] }], order: [['id', 'ASC']] });
  const asOf = today();
  const out = [];
  for (const a of rows) {
    const cycleDays = a.savingsProduct?.susuCycleDays;
    if (!cycleDays) continue; // every susu account is on a susu product
    const start = a.susuCycleStart ?? a.openedDate;
    const contributed = await AccountTransaction.sum('amount', { where: { accountId: a.id, type: 'DEPOSIT', txnDate: { [Op.gte]: start } } });
    const todayPaid = await AccountTransaction.sum('amount', { where: { accountId: a.id, type: 'DEPOSIT', txnDate: asOf } });
    out.push({ id: a.id, accountNo: a.accountNo, customer: a.customer, product: a.savingsProduct.name, dailyAmount: a.susuDailyAmount, balance: a.balance, cycleStart: start, cycleDay: Math.min(cycleDays, daysBetween(start, asOf) + 1), cycleDays, contributedThisCycle: Number(contributed ?? 0), paidToday: Number(todayPaid ?? 0) });
  }
  return out;
}

/**
 * End of each susu cycle: keep the commission (the agreed number of days' contribution, never more than the
 * balance) and start the next cycle. Accounts with no contribution in the cycle pay nothing. Idempotent per day.
 */
export async function susuCommission(asOf = today(), userId = null) {
  return sequelize.transaction(async (transaction) => {
    if (await SavingsRun.findOne({ where: { kind: 'SUSU_COMMISSION', period: asOf }, transaction })) return null;
    const accounts = await Account.findAll({ where: { type: 'SUSU', status: 'ACTIVE' }, include: [{ model: SavingsProduct, as: 'savingsProduct' }], transaction });
    const lines = [];
    const byBranch = new Map();
    for (const a of accounts) {
      if (!a.savingsProduct) continue; // every susu account is on a susu product, which sets the cycle and commission
      const cycleDays = a.savingsProduct.susuCycleDays;
      const days = a.savingsProduct.susuCommissionDays;
      let start = a.susuCycleStart ?? a.openedDate;
      while (addDays(start, cycleDays) <= asOf) {
        const end = addDays(start, cycleDays - 1);
        const paidIn = Number((await AccountTransaction.sum('amount', { where: { accountId: a.id, type: 'DEPOSIT', txnDate: { [Op.between]: [start, end] } }, transaction })) ?? 0);
        const locked = await findForUpdate(Account, { id: a.id }, { transaction });
        const fee = paidIn > 0 ? Math.min(locked.balance, (a.susuDailyAmount ?? 0) * days, paidIn) : 0;
        if (fee > 0) {
          await post(locked, { type: 'FEE', direction: 'DEBIT', amount: fee, txnDate: addDays(end, 1) <= asOf ? addDays(end, 1) : asOf, userId, reference: `SUSU ${start}`, narration: `Susu commission for the cycle from ${start}` }, transaction);
          lines.push({ accountId: a.id, accountNo: a.accountNo, branchId: a.branchId, cycleStart: start, contributed: paidIn, commission: fee });
          byBranch.set(a.branchId, (byBranch.get(a.branchId) ?? 0) + fee);
        }
        start = addDays(start, cycleDays);
      }
      if (start !== (a.susuCycleStart ?? a.openedDate)) await Account.update({ susuCycleStart: start }, { where: { id: a.id }, transaction });
    }
    if (byBranch.size) {
      const [dep, inc] = await Promise.all([systemAccount('SUSU_DEPOSITS', transaction), systemAccount('SUSU_COMMISSION', transaction)]);
      for (const [branchId, amount] of byBranch) await postJournal({ date: asOf, branchId, sourceType: 'SUSU_COMMISSION', narration: `Susu commission ${asOf}`, lines: [{ account: dep, debit: amount }, { account: inc, credit: amount }], userId }, transaction);
    }
    const total = lines.reduce((t, l) => t + l.commission, 0);
    if (lines.length) await SavingsRun.create({ kind: 'SUSU_COMMISSION', period: asOf, total, accounts: lines.length, lines, createdBy: userId }, { transaction });
    return { date: asOf, accounts: lines.length, total, lines };
  });
}
