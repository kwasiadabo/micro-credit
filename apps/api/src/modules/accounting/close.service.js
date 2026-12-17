/**
 * Month-end and year-end: loan loss provisioning, closing (locking) a period, and the year-end close.
 *
 *   Provision     required = Σ principal outstanding in each PAR bucket × that bucket's rate, per branch.
 *                 Increase: Dr Loan loss provision expense  Cr Allowance for loan losses (decrease: reverse).
 *   Close period  nothing may be dated on or before the closing date (automatic postings move forward).
 *   Year-end      income and expense balances of the financial year are moved to retained earnings, per
 *                 branch, and the year is closed.
 */
import { Op, fn, col } from 'sequelize';
import { DEFAULT_CLASSIFICATION_DAYS, PAR_BUCKETS, addDays, classifyDpd, loanClasses, percentOf, can } from '@mc/shared';
import { badRequest, conflict, forbidden } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { findForUpdate } from '../../lib/locking.js';
import { today } from '../../lib/time.js';
import { sequelize, Branch, GlAccount, Journal, Loan, Setting } from '../../models/index.js';
import { accountTotals, bookSettings, postJournal, signedBalance, systemAccount } from './gl.service.js';
import { financialYearStart } from './reports.js';

/** Default rates (% of principal outstanding). Confirm against current Bank of Ghana guidance for the licence tier. */
export const DEFAULT_PROVISION_RATES = { CURRENT: 1, PAR_1_30: 5, PAR_31_60: 25, PAR_61_90: 50, PAR_90_PLUS: 100 };
export const provisionRates = (settings) => ({ ...DEFAULT_PROVISION_RATES, ...(settings.provisionRates ?? {}) });
export const classificationDays = (settings) => ({ ...DEFAULT_CLASSIFICATION_DAYS, ...(settings.classificationDays ?? {}) });

/** What the allowance should be, per branch and bucket, against what it is. */
export async function provisionPreview(transaction) {
  const settings = await bookSettings(transaction);
  const rates = provisionRates(settings);
  // Each loan's class from its days past due and the class bands (Accounting settings).
  const starts = classificationDays(settings);
  const grouped = new Map();
  for (const l of await Loan.findAll({ attributes: ['branchId', 'daysPastDue', 'principalOutstanding'], where: { status: 'ACTIVE' }, raw: true, transaction })) {
    const k = `${l.branchId}|${classifyDpd(l.daysPastDue ?? 0, starts)}`;
    grouped.set(k, (grouped.get(k) ?? 0) + Number(l.principalOutstanding ?? 0));
  }
  const rows = [...grouped].map(([k, principal]) => ({ branchId: Number(k.split('|')[0]), parBucket: k.split('|')[1], principal }));
  const allowance = await systemAccount('LOAN_LOSS_ALLOWANCE', transaction);
  const names = new Map((await Branch.findAll({ attributes: ['id', 'name'], transaction })).map((b) => [b.id, b.name]));
  const branches = new Map();
  for (const r of rows) {
    const b = branches.get(r.branchId) ?? branches.set(r.branchId, { branchId: r.branchId, branch: names.get(r.branchId), buckets: Object.fromEntries(PAR_BUCKETS.map((x) => [x.key, { principal: 0, required: 0 }])), required: 0 }).get(r.branchId);
    const principal = Number(r.principal ?? 0);
    const required = percentOf(principal, String(rates[r.parBucket] ?? 0));
    b.buckets[r.parBucket] = { principal, required };
    b.required += required;
  }
  // Current allowance per branch (a credit balance); branches whose loans are all gone get theirs released.
  const held = await Journal.sequelize.query(
    'SELECT jl.branchId, SUM(jl.credit) - SUM(jl.debit) AS bal FROM JournalLines jl JOIN Journals j ON j.id = jl.journalId WHERE j.status = :s AND jl.accountId = :a GROUP BY jl.branchId',
    { replacements: { s: 'POSTED', a: allowance.id }, type: 'SELECT', transaction },
  );
  for (const h of held) {
    if (!branches.has(h.branchId)) branches.set(h.branchId, { branchId: h.branchId, branch: names.get(h.branchId) ?? 'Company level', buckets: Object.fromEntries(PAR_BUCKETS.map((x) => [x.key, { principal: 0, required: 0 }])), required: 0 });
    branches.get(h.branchId).current = Number(h.bal ?? 0);
  }
  for (const b of branches.values()) {
    b.current ??= 0;
    b.adjustment = b.required - b.current;
  }
  const list = [...branches.values()];
  const totals = list.reduce((a, b) => ({ required: a.required + b.required, current: a.current + b.current, adjustment: a.adjustment + b.adjustment }), { required: 0, current: 0, adjustment: 0 });
  return { rates, classificationDays: starts, buckets: loanClasses(starts).map((b) => ({ key: b.key, label: b.label, rate: rates[b.key] })), branches: list, totals };
}

export async function runProvision(req) {
  return sequelize.transaction(async (transaction) => {
    const p = await provisionPreview(transaction);
    const allowance = await systemAccount('LOAN_LOSS_ALLOWANCE', transaction);
    const expense = await systemAccount('PROVISION_EXPENSE', transaction);
    const lines = [];
    for (const b of p.branches) {
      if (b.adjustment > 0) lines.push({ account: expense, branchId: b.branchId, debit: b.adjustment }, { account: allowance, branchId: b.branchId, credit: b.adjustment });
      if (b.adjustment < 0) lines.push({ account: allowance, branchId: b.branchId, debit: -b.adjustment }, { account: expense, branchId: b.branchId, credit: -b.adjustment });
    }
    if (!lines.length) throw badRequest('The allowance already matches the required provision');
    const journal = await postJournal({ date: today(), sourceType: 'PROVISION', sourceId: today(), narration: `Loan loss provision at ${today()}`, lines, userId: req.user.id, approvedBy: req.user.id, details: { rates: p.rates, branches: p.branches.map(({ branchId, required, current, adjustment }) => ({ branchId, required, current, adjustment })) } }, transaction);
    await audit(req, 'books.provision', 'Journal', journal.id, { adjustment: p.totals.adjustment }, transaction);
    return { journal, preview: p };
  });
}

export async function updateBookSettings(req, body) {
  const s = await bookSettings();
  const data = {};
  if (body.financialYearStartMonth) data.financialYearStartMonth = body.financialYearStartMonth;
  if (body.voucherApprovalLimit != null) data.voucherApprovalLimit = body.voucherApprovalLimit;
  if (body.provisionRates) data.provisionRates = { ...provisionRates(s), ...body.provisionRates };
  if (body.classificationDays) {
    const d = { ...classificationDays(s), ...body.classificationDays };
    if (!(d.PAR_1_30 >= 1 && d.PAR_1_30 < d.PAR_31_60 && d.PAR_31_60 < d.PAR_61_90 && d.PAR_61_90 < d.PAR_90_PLUS)) throw badRequest('Each loan class must start later than the one before it, the first on day 1 or later');
    data.classificationDays = d;
  }
  await s.update(data);
  await audit(req, 'books.settings', 'Setting', 1, data);
  return s;
}

/** Lock the books up to `through`. Only an administrator may move the date back (re-open a period). */
export async function closePeriod(req, { through }) {
  return sequelize.transaction(async (transaction) => {
    const s = await findForUpdate(Setting, { id: 1 }, { transaction });
    if (!s.booksOpenedDate) throw badRequest('The books are not open yet');
    if (through === null) {
      // Re-open every period (administrator only).
      if (!can(req.user, 'accounting.reopen')) throw forbidden('Your role cannot re-open a closed period');
      const previous = s.booksClosedThrough;
      await s.update({ booksClosedThrough: null }, { transaction });
      await audit(req, 'books.reopen', 'Setting', 1, { through: null, previous }, transaction);
      return { booksClosedThrough: null, previous };
    }
    if (through > today()) throw badRequest('You can only close a period that has ended');
    if (through < s.booksOpenedDate) throw badRequest('That date is before the books were opened');
    if (s.booksClosedThrough && through < s.booksClosedThrough && !can(req.user, 'accounting.reopen')) throw forbidden('Only an administrator can re-open a closed period');
    const pending = await Journal.count({ where: { status: 'PENDING', date: { [Op.lte]: through } }, transaction });
    if (pending) throw conflict(`${pending} entr${pending === 1 ? 'y is' : 'ies are'} dated in this period and still waiting for approval`, 'PENDING_ENTRIES');
    const previous = s.booksClosedThrough;
    await s.update({ booksClosedThrough: through }, { transaction });
    await audit(req, through < (previous ?? '') ? 'books.reopen' : 'books.close', 'Setting', 1, { through, previous }, transaction);
    return { booksClosedThrough: through, previous };
  });
}

/** Move the year's profit or loss to retained earnings (per branch) and close the year. */
export async function yearEnd(req, { yearEnd: end }) {
  return sequelize.transaction(async (transaction) => {
    const s = await findForUpdate(Setting, { id: 1 }, { transaction });
    if (!s.booksOpenedDate) throw badRequest('The books are not open yet');
    if (end > today()) throw badRequest('The year has not ended yet');
    const start = await financialYearStart(end);
    if (addDays(end, 1) !== (await financialYearStart(addDays(end, 1)))) throw badRequest(`${end} is not the last day of a financial year`);
    if (await Journal.findOne({ where: { sourceType: 'YEAR_END', sourceId: end }, transaction })) throw conflict(`The year ending ${end} has already been closed`, 'YEAR_CLOSED');
    const pending = await Journal.count({ where: { status: 'PENDING', date: { [Op.lte]: end } }, transaction });
    if (pending) throw conflict(`${pending} entries dated in this year are still waiting for approval`, 'PENDING_ENTRIES');
    const accounts = await GlAccount.findAll({ where: { type: ['INCOME', 'EXPENSE'] }, transaction });
    const retained = await systemAccount('RETAINED_EARNINGS', transaction);
    const lines = [];
    const branchIds = [...new Set((await Journal.sequelize.query('SELECT DISTINCT jl.branchId FROM JournalLines jl JOIN Journals j ON j.id = jl.journalId WHERE j.status = :s AND j.date BETWEEN :a AND :b', { replacements: { s: 'POSTED', a: start, b: end }, type: 'SELECT', transaction })).map((r) => r.branchId))];
    let profit = 0;
    for (const branchId of branchIds) {
      const totals = await accountTotals({ from: start, to: end, onlyBranch: branchId, excludeSources: ['YEAR_END'] }, transaction);
      let net = 0;
      for (const a of accounts) {
        const t = totals.get(a.id);
        if (!t) continue;
        const bal = t.debit - t.credit;
        if (!bal) continue;
        lines.push({ account: a, branchId, [bal > 0 ? 'credit' : 'debit']: Math.abs(bal) });
        net -= bal; // income has a credit balance (bal < 0) → profit
      }
      if (net > 0) lines.push({ account: retained, branchId, credit: net });
      if (net < 0) lines.push({ account: retained, branchId, debit: -net });
      profit += net;
    }
    const journal = lines.length
      ? await postJournal({ date: end, sourceType: 'YEAR_END', sourceId: end, narration: `Year-end close ${start} to ${end}: profit to retained earnings`, lines, userId: req.user.id, approvedBy: req.user.id }, transaction)
      : null;
    if (!s.booksClosedThrough || s.booksClosedThrough < end) await s.update({ booksClosedThrough: end }, { transaction });
    await audit(req, 'books.year_end', 'Setting', 1, { start, end, profit }, transaction);
    return { journal, profit, start, end };
  });
}
