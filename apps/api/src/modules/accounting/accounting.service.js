/**
 * Accounting services: opening the books (go-live), the control check (ledger vs the loan and savings
 * records), and the figures behind the financial statements.
 */
import { FEATURES } from '@mc/shared';
import { Op, fn, col } from 'sequelize';
import { badRequest, conflict } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { findForUpdate } from '../../lib/locking.js';
import { today } from '../../lib/time.js';
import { sequelize, Account, DisbursementCheque, FixedDeposit, GlAccount, Investment, InvestmentPayment, Loan, Overpayment, Setting } from '../../models/index.js';
import { accountTotals, bookSettings, ensureChart, postJournal, signedBalance, systemAccount } from './gl.service.js';
import { payablesOutstanding } from '../finance/payables.service.js';

/** Keys whose opening balance the system works out from its own records (the accountant can't type them). */
export const SYSTEM_COMPUTED = ['LOAN_PORTFOLIO', 'SAVINGS', 'COLLATERAL_HELD', 'DISBURSEMENT_PAYABLE', 'ACCOUNTS_PAYABLE', 'OPENING_BALANCE', 'SUSU_DEPOSITS', 'FIXED_DEPOSITS', 'INVESTOR_FUNDS', 'INVESTMENT_INTEREST_PAYABLE'];

const byBranch = (rows, key = 'branchId', val = 'total') => new Map(rows.map((r) => [r[key], Number(r[val] ?? 0)]));

/** What the loan and savings records say the ledger should hold, per branch. */
export async function subledgerTotals(transaction) {
  const portfolio = byBranch(await Loan.findAll({ attributes: ['branchId', [fn('SUM', col('principalOutstanding')), 'total']], where: { status: 'ACTIVE' }, group: ['branchId'], raw: true, transaction }));
  const held = byBranch(await Loan.findAll({ attributes: ['branchId', [fn('SUM', col('collateralHeld')), 'total']], where: { collateralHeld: { [Op.gt]: 0 } }, group: ['branchId'], raw: true, transaction }));
  const savings = byBranch(await Account.findAll({ attributes: ['branchId', [fn('SUM', col('balance')), 'total']], where: { type: 'SAVINGS' }, group: ['branchId'], raw: true, transaction }));
  // Cheque loans whose every cheque was cancelled: the customer is still owed the money.
  const payable = new Map();
  const cheques = await DisbursementCheque.findAll({ attributes: ['loanId', 'status', 'amount'], order: [['id', 'DESC']], transaction });
  const byLoan = new Map();
  for (const c of cheques) (byLoan.get(c.loanId) ?? byLoan.set(c.loanId, []).get(c.loanId)).push(c);
  const unpaid = [...byLoan].filter(([, cs]) => cs.every((c) => c.status === 'CANCELLED'));
  if (unpaid.length) {
    const loans = await Loan.findAll({ where: { id: unpaid.map(([id]) => id), status: ['ACTIVE', 'CLOSED'] }, attributes: ['id', 'branchId'], transaction });
    for (const l of loans) payable.set(l.branchId, (payable.get(l.branchId) ?? 0) + byLoan.get(l.id)[0].amount);
  }
  return { portfolio, held, savings, payable };
}

const total = (m) => [...m.values()].reduce((a, v) => a + v, 0);

/**
 * Investments, per branch: investors' money still held (running or awaiting approval, plus principal due on a
 * payout not yet made), and interest fallen due but not yet paid (net of withholding tax).
 */
export async function investmentTotals(transaction) {
  const funds = byBranch(await Investment.findAll({ attributes: ['branchId', [fn('SUM', col('amount')), 'total']], where: { status: ['PENDING', 'ACTIVE'] }, group: ['branchId'], raw: true, transaction }));
  const interest = new Map();
  const due = await InvestmentPayment.findAll({ where: { status: 'DUE' }, attributes: ['principal', 'interest', 'wht'], include: [{ model: Investment, as: 'investment', attributes: ['branchId'] }], transaction });
  for (const p of due) {
    const b = p.investment.branchId;
    if (p.principal) funds.set(b, (funds.get(b) ?? 0) + p.principal);
    interest.set(b, (interest.get(b) ?? 0) + p.interest - p.wht);
  }
  return { funds, interest };
}

/** The opening-balance lines the system fills in (per branch), before the accountant adds cash, bank etc. */
export async function systemOpeningLines(transaction) {
  await ensureChart(transaction);
  const { portfolio, held, savings, payable } = await subledgerTotals(transaction);
  const [P, S, H, D] = await Promise.all(['LOAN_PORTFOLIO', 'SAVINGS', 'COLLATERAL_HELD', 'DISBURSEMENT_PAYABLE'].map((k) => systemAccount(k, transaction)));
  const lines = [];
  for (const [branchId, v] of portfolio) if (v) lines.push({ account: P, branchId, debit: v, memo: 'Principal outstanding on active loans' });
  const branches = new Set([...savings.keys(), ...held.keys()]);
  for (const b of branches) {
    const h = held.get(b) ?? 0;
    const free = (savings.get(b) ?? 0) - h;
    if (h) lines.push({ account: H, branchId: b, credit: h, memo: 'Cash collateral locked against loans' });
    if (free) lines.push({ account: S, branchId: b, credit: free, memo: 'Free cash collateral' });
  }
  for (const [branchId, v] of payable) if (v) lines.push({ account: D, branchId, credit: v, memo: 'Cancelled cheques not yet replaced' });
  const susu = byBranch(await Account.findAll({ attributes: ['branchId', [fn('SUM', col('balance')), 'total']], where: { type: 'SUSU' }, group: ['branchId'], raw: true, transaction }));
  const fds = byBranch(await FixedDeposit.findAll({ attributes: ['branchId', [fn('SUM', col('amount')), 'total']], where: { status: 'ACTIVE' }, group: ['branchId'], raw: true, transaction }));
  if (susu.size || fds.size) {
    const [U, F] = await Promise.all(['SUSU_DEPOSITS', 'FIXED_DEPOSITS'].map((k) => systemAccount(k, transaction)));
    for (const [branchId, v] of susu) if (v) lines.push({ account: U, branchId, credit: v, memo: 'Susu account balances' });
    for (const [branchId, v] of fds) if (v) lines.push({ account: F, branchId, credit: v, memo: 'Fixed deposits not yet paid out' });
  }
  const inv = await investmentTotals(transaction);
  if (inv.funds.size || inv.interest.size) {
    const [IF, IP] = await Promise.all(['INVESTOR_FUNDS', 'INVESTMENT_INTEREST_PAYABLE'].map((k) => systemAccount(k, transaction)));
    for (const [branchId, v] of inv.funds) if (v) lines.push({ account: IF, branchId, credit: v, memo: 'Funders\' money not yet paid back' });
    for (const [branchId, v] of inv.interest) if (v) lines.push({ account: IP, branchId, credit: v, memo: 'Interest due to funders, not yet paid' });
  }
  return lines;
}

/**
 * Open the books on `date` (today): system lines from the loan and savings records, plus the accountant's
 * lines (cash, bank, fixed assets, borrowings, capital...). The difference goes to Opening balance equity.
 */
export async function openBooks(req, { lines: entered = [], narration }) {
  return sequelize.transaction(async (transaction) => {
    const settings = await findForUpdate(Setting, { id: 1 }, { transaction }) ?? (await bookSettings(transaction));
    if (settings.booksOpenedDate) throw conflict(`The books were already opened on ${settings.booksOpenedDate}`, 'BOOKS_OPEN');
    const date = today();
    const system = await systemOpeningLines(transaction);
    const accounts = new Map((await GlAccount.findAll({ where: { id: entered.map((l) => l.accountId) }, transaction })).map((a) => [a.id, a]));
    for (const l of entered) {
      const a = accounts.get(l.accountId);
      if (!a || !a.active) throw badRequest('Unknown or inactive ledger account in the opening balances');
      if (SYSTEM_COMPUTED.includes(a.systemKey)) throw badRequest(`${a.name} is calculated from the loan and collateral records`);
      if (l.debit && l.credit) throw badRequest(`${a.name}: enter either a debit or a credit`);
    }
    const lines = [...system, ...entered.map((l) => ({ accountId: l.accountId, branchId: l.branchId ?? accounts.get(l.accountId).branchId ?? null, debit: l.debit ?? 0, credit: l.credit ?? 0, memo: l.memo ?? null }))];
    // Balance each branch on its own (and the company-level lines), so branch balance sheets balance too.
    const ob = await systemAccount('OPENING_BALANCE', transaction);
    const diffs = new Map();
    for (const l of lines) diffs.set(l.branchId ?? null, (diffs.get(l.branchId ?? null) ?? 0) + (l.debit ?? 0) - (l.credit ?? 0));
    let diff = 0;
    for (const [branchId, d] of diffs) {
      diff += d;
      if (d > 0) lines.push({ account: ob, branchId, credit: d, memo: 'Balancing figure' });
      if (d < 0) lines.push({ account: ob, branchId, debit: -d, memo: 'Balancing figure' });
    }
    await settings.update({ booksOpenedDate: date }, { transaction });
    const journal = await postJournal({ date, sourceType: 'OPENING', narration: narration || 'Opening balances', lines, userId: req.user.id, approvedBy: req.user.id }, transaction);
    await audit(req, 'books.open', 'Journal', journal?.id, { date, lines: lines.length, balancing: diff }, transaction);
    return { date, journal };
  });
}

/**
 * Control check: the ledger against the records it summarises. Any difference means a posting was missed
 * or entered by hand against a control account.
 */
export async function controlCheck() {
  const settings = await bookSettings();
  if (!settings.booksOpenedDate) return { open: false, checks: [] };
  const { portfolio, held, savings, payable } = await subledgerTotals();
  const totals = await accountTotals();
  const keyBal = async (key) => {
    const a = await systemAccount(key);
    const t = totals.get(a.id) ?? { debit: 0, credit: 0 };
    return signedBalance(a.type, t.debit, t.credit);
  };
  const checks = [
    { key: 'portfolio', label: 'Gross loan portfolio = principal outstanding on active loans', ledger: await keyBal('LOAN_PORTFOLIO'), records: total(portfolio) },
    { key: 'savings', label: 'Free + locked cash collateral = collateral account balances', ledger: (await keyBal('SAVINGS')) + (await keyBal('COLLATERAL_HELD')), records: total(savings) },
    { key: 'collateral', label: 'Locked cash collateral = collateral locked on loans', ledger: await keyBal('COLLATERAL_HELD'), records: total(held) },
    { key: 'payable', label: 'Disbursements payable = cancelled cheques not yet replaced', ledger: await keyBal('DISBURSEMENT_PAYABLE'), records: total(payable) },
    { key: 'overpayments', label: 'Customer overpayments = overpayments held, not yet refunded', ledger: await keyBal('OVERPAYMENTS'), records: Number((await Overpayment.sum('amount', { where: { status: 'HELD' } })) ?? 0) },
    { key: 'suppliers', label: 'Accounts payable = unpaid supplier bills', ledger: await keyBal('ACCOUNTS_PAYABLE'), records: await payablesOutstanding() },
    { key: 'susu', label: 'Susu deposits = susu account balances', ledger: await keyBal('SUSU_DEPOSITS'), records: Number((await Account.sum('balance', { where: { type: 'SUSU' } })) ?? 0) },
    { key: 'deposits', label: 'Fixed deposits = deposits not yet paid out', ledger: await keyBal('FIXED_DEPOSITS'), records: Number((await FixedDeposit.sum('amount', { where: { status: 'ACTIVE' } })) ?? 0) },
    ...(await (async () => {
      const inv = await investmentTotals();
      return [
        { key: 'investors', label: 'Borrowings from funders = funders\' money not yet paid back', ledger: await keyBal('INVESTOR_FUNDS'), records: total(inv.funds) },
        { key: 'investmentInterest', label: 'Interest payable to funders = interest due to funders, unpaid', ledger: await keyBal('INVESTMENT_INTEREST_PAYABLE'), records: total(inv.interest) },
      ];
    })()),
  ]
    // Switched-off services are only shown while they still hold money.
    .filter((c) => (c.key !== 'susu' || FEATURES.susu || c.ledger || c.records) && (c.key !== 'deposits' || FEATURES.fixedDeposits || c.ledger || c.records))
    .map((c) => ({ ...c, difference: c.ledger - c.records, ok: c.ledger === c.records }));
  return { open: true, openedDate: settings.booksOpenedDate, checks, ok: checks.every((c) => c.ok) };
}
