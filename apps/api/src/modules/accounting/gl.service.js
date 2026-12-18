/**
 * General ledger: chart of accounts, account lookup for the posting rules, and journal posting.
 *
 * Conventions
 *   - Double entry: every journal's debits equal its credits (enforced here; an unbalanced journal is a bug).
 *   - Cash basis for loan income: interest, charges and penalties are income when collected; the loan
 *     portfolio account holds principal only.
 *   - One set of books; every line carries the branch it belongs to, so branch and company reports come
 *     from the same entries.
 *   - Nothing is deleted. Mistakes are corrected by reversing journals.
 *   - The ledger starts on Settings.booksOpenedDate (opening balances). Before that, operational events are
 *     not posted; their effect is captured by the opening balances. Nothing may be dated on or before
 *     Settings.booksClosedThrough; automatic postings for an event in a closed period go to the first open day.
 */
import { Op } from 'sequelize';
import { badRequest } from '../../lib/errors.js';
import { nextNumber } from '../../lib/numbering.js';
import { addDays } from '@mc/shared';
import { Branch, CompanyBankAccount, GlAccount, Journal, JournalLine, Setting } from '../../models/index.js';

/** Starting chart for a micro-credit company. Accounts with a systemKey are used by the posting rules. */
export const CHART = [
  // Assets (1xxx). Cash on hand is one account per branch (1010-<branch code>), banks one per company bank account.
  { code: '1050', name: 'Mobile money wallet', type: 'ASSET', systemKey: 'MOMO', isCash: true },
  { code: '1060', name: 'Bank receipts not yet deposited', type: 'ASSET', systemKey: 'RECEIPTS_CLEARING', isCash: true, description: 'Customer payments by cheque or bank transfer until they are matched to a bank account' },
  { code: '1070', name: 'Top-up settlements (clearing)', type: 'ASSET', systemKey: 'TOPUP_CLEARING', description: 'Old loan settled out of a top-up loan; nets to zero' },
  { code: '1200', name: 'Gross loan portfolio', type: 'ASSET', systemKey: 'LOAN_PORTFOLIO', description: 'Principal outstanding on disbursed loans' },
  { code: '1210', name: 'Allowance for loan losses', type: 'ASSET', systemKey: 'LOAN_LOSS_ALLOWANCE', description: 'Contra-asset (credit balance): provision against the portfolio' },
  { code: '1300', name: 'Staff advances', type: 'ASSET' },
  { code: '1400', name: 'VAT and levies recoverable', type: 'ASSET', systemKey: 'VAT_RECOVERABLE', description: 'Input VAT, NHIL and GETFund claimable (VAT-registered only)' },
  { code: '1900', name: 'Inter-branch account', type: 'ASSET', systemKey: 'INTER_BRANCH', description: 'Money moved between branches; nets to zero for the company' },
  { code: '1310', name: 'Prepayments and other receivables', type: 'ASSET' },
  { code: '1320', name: 'Prepaid software subscription', type: 'ASSET', systemKey: 'PREPAID_SOFTWARE', description: 'A yearly SikaDesk plan paid ahead; a twelfth goes to Software subscription with each month it covers' },
  { code: '1500', name: 'Furniture and equipment', type: 'ASSET' },
  { code: '1510', name: 'Motor vehicles', type: 'ASSET' },
  { code: '1520', name: 'Computer equipment', type: 'ASSET' },
  { code: '1530', name: 'Land and buildings', type: 'ASSET' },
  { code: '1590', name: 'Accumulated depreciation', type: 'ASSET', systemKey: 'ACCUM_DEPRECIATION', description: 'Contra-asset (credit balance)' },
  // Liabilities (2xxx)
  { code: '2010', name: 'Free cash collateral', type: 'LIABILITY', systemKey: 'SAVINGS', description: 'Free collateral balances owed to customers' },
  { code: '2012', name: 'Susu deposits', type: 'LIABILITY', systemKey: 'SUSU_DEPOSITS', description: 'Balances of customers\' susu accounts' },
  { code: '2015', name: 'Fixed deposits', type: 'LIABILITY', systemKey: 'FIXED_DEPOSITS', description: 'Customers\' term deposits, until paid out' },
  { code: '2016', name: 'Borrowings from funders', type: 'LIABILITY', systemKey: 'INVESTOR_FUNDS', description: 'Money placed by funders, until paid back' },
  { code: '2017', name: 'Interest payable to funders', type: 'LIABILITY', systemKey: 'INVESTMENT_INTEREST_PAYABLE', description: 'Interest due to funders and not yet paid (net of withholding tax)' },
  { code: '2020', name: 'Cash collateral held', type: 'LIABILITY', systemKey: 'COLLATERAL_HELD', description: 'Customers\' cash collateral locked against their loans' },
  { code: '2040', name: 'Customer overpayments (refunds due)', type: 'LIABILITY', systemKey: 'OVERPAYMENTS', description: 'Money received beyond what a customer owed, until refunded or moved to their collateral' },
  { code: '2030', name: 'Disbursements payable', type: 'LIABILITY', systemKey: 'DISBURSEMENT_PAYABLE', description: 'Loans whose cheque was cancelled and not yet replaced' },
  { code: '2100', name: 'Borrowings', type: 'LIABILITY', description: 'Loans taken from banks and other lenders' },
  { code: '2200', name: 'Accounts payable', type: 'LIABILITY', systemKey: 'ACCOUNTS_PAYABLE', description: 'Unpaid supplier bills' },
  { code: '2210', name: 'Accrued expenses', type: 'LIABILITY' },
  { code: '2240', name: 'Net salaries payable', type: 'LIABILITY', systemKey: 'SALARIES_PAYABLE' },
  { code: '2300', name: 'Taxes payable', type: 'LIABILITY' },
  { code: '2310', name: 'PAYE payable', type: 'LIABILITY', systemKey: 'PAYE_PAYABLE' },
  { code: '2320', name: 'SSNIT payable (tier 1)', type: 'LIABILITY', systemKey: 'SSNIT_PAYABLE' },
  { code: '2330', name: 'Tier 2 pension payable', type: 'LIABILITY', systemKey: 'TIER2_PAYABLE' },
  { code: '2340', name: 'Withholding tax payable', type: 'LIABILITY', systemKey: 'WHT_PAYABLE' },
  { code: '2360', name: 'Software support fees payable', type: 'LIABILITY', systemKey: 'SOFTWARE_FEES_PAYABLE', description: 'Support fee collected on each loan, owed to the software vendor' },
  { code: '2350', name: 'Payroll deductions payable', type: 'LIABILITY', systemKey: 'PAYROLL_DEDUCTIONS', description: 'Staff loan repayments, welfare and union dues deducted from salaries' },
  // Equity (3xxx)
  { code: '3010', name: 'Share capital', type: 'EQUITY' },
  { code: '3100', name: 'Retained earnings', type: 'EQUITY', systemKey: 'RETAINED_EARNINGS' },
  { code: '3900', name: 'Opening balance equity', type: 'EQUITY', systemKey: 'OPENING_BALANCE', description: 'Balancing figure of the opening balances; transfer to capital / retained earnings' },
  // Income (4xxx)
  { code: '4010', name: 'Interest income', type: 'INCOME', systemKey: 'INTEREST_INCOME' },
  { code: '4020', name: 'Registration fee income', type: 'INCOME', systemKey: 'PROCESSING_FEE_INCOME' },
  { code: '4030', name: 'Loan charges and insurance income', type: 'INCOME', systemKey: 'CHARGES_INCOME' },
  { code: '4040', name: 'Penalty income', type: 'INCOME', systemKey: 'PENALTY_INCOME' },
  { code: '4050', name: 'Recoveries of written-off loans', type: 'INCOME', systemKey: 'RECOVERIES' },
  { code: '4060', name: 'Gain on disposal of assets', type: 'INCOME', systemKey: 'GAIN_ON_DISPOSAL' },
  { code: '4070', name: 'Susu commission', type: 'INCOME', systemKey: 'SUSU_COMMISSION' },
  { code: '4090', name: 'Other income', type: 'INCOME', systemKey: 'OTHER_INCOME' },
  // Expenses (5xxx)
  { code: '5010', name: 'Salaries and wages', type: 'EXPENSE', systemKey: 'SALARIES' },
  { code: '5015', name: 'Employer social security (SSNIT)', type: 'EXPENSE', systemKey: 'SSNIT_EXPENSE' },
  { code: '5020', name: 'Rent', type: 'EXPENSE' },
  { code: '5030', name: 'Utilities', type: 'EXPENSE' },
  { code: '5040', name: 'Transport and travel', type: 'EXPENSE' },
  { code: '5050', name: 'Stationery and printing', type: 'EXPENSE' },
  { code: '5060', name: 'Communication', type: 'EXPENSE', systemKey: 'COMMUNICATION', description: 'Phone, internet and text messages (extra texts on the SikaDesk bill)' },
  { code: '5070', name: 'Bank charges', type: 'EXPENSE', systemKey: 'BANK_CHARGES' },
  { code: '5080', name: 'Repairs and maintenance', type: 'EXPENSE' },
  { code: '5100', name: 'Loan loss provision expense', type: 'EXPENSE', systemKey: 'PROVISION_EXPENSE' },
  { code: '5110', name: 'Cash shortages and overages', type: 'EXPENSE', systemKey: 'CASH_VARIANCE' },
  { code: '5120', name: 'Interest on cash collateral', type: 'EXPENSE', systemKey: 'SAVINGS_INTEREST' },
  { code: '5125', name: 'Interest to funders', type: 'EXPENSE', systemKey: 'INVESTMENT_INTEREST' },
  { code: '5130', name: 'Software support late charges', type: 'EXPENSE', systemKey: 'SOFTWARE_LATE_CHARGES' },
  { code: '5140', name: 'Software subscription', type: 'EXPENSE', systemKey: 'SOFTWARE_SUBSCRIPTION', description: 'The monthly SikaDesk plan from the software vendor' },
  { code: '5200', name: 'Depreciation', type: 'EXPENSE', systemKey: 'DEPRECIATION' },
  { code: '5210', name: 'Loss on disposal of assets', type: 'EXPENSE', systemKey: 'LOSS_ON_DISPOSAL' },
  { code: '5900', name: 'Other expenses', type: 'EXPENSE' },
];

export const ACCOUNT_TYPES = ['ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE'];
/** Assets and expenses grow with debits; the others with credits. */
export const debitNormal = (type) => type === 'ASSET' || type === 'EXPENSE';
export const signedBalance = (type, debit, credit) => (debitNormal(type) ? debit - credit : credit - debit);

// One at a time: lookups done in parallel on a fresh database would otherwise all try to create the chart.
let chartQueue = Promise.resolve();
export function ensureChart(transaction) {
  const run = chartQueue.then(() => createChart(transaction));
  chartQueue = run.catch(() => {});
  return run;
}

async function createChart(transaction) {
  const existing = new Map((await GlAccount.findAll({ attributes: ['id', 'code', 'systemKey'], raw: true, transaction })).map((a) => [a.code, a]));
  const missing = CHART.filter((a) => !existing.has(a.code));
  if (missing.length) await GlAccount.bulkCreate(missing.map((a) => ({ isCash: false, active: true, ...a })), { transaction });
  // Accounts created by an earlier version may lack a posting key the rules now use (e.g. 2200 Accounts payable).
  for (const a of CHART) {
    const row = existing.get(a.code);
    if (row && a.systemKey && !row.systemKey) await GlAccount.update({ systemKey: a.systemKey }, { where: { id: row.id }, transaction });
  }
  // Default names an earlier version used: renamed only while the company has not changed them.
  for (const [code, old] of Object.entries(OLD_NAMES)) {
    const now = CHART.find((a) => a.code === code)?.name;
    if (existing.has(code) && now) await GlAccount.update({ name: now }, { where: { code, name: old }, transaction });
  }
}

const OLD_NAMES = {
  2010: 'Customer savings',
  5120: 'Interest on savings and deposits',
  2016: 'Investor funds',
  2017: 'Investment interest payable',
  5125: 'Interest on investments',
};

export async function systemAccount(key, transaction) {
  let account = await GlAccount.findOne({ where: { systemKey: key, branchId: null, bankAccountId: null }, transaction });
  if (!account) {
    await ensureChart(transaction);
    account = await GlAccount.findOne({ where: { systemKey: key, branchId: null, bankAccountId: null }, transaction });
  }
  if (!account) throw new Error(`No ledger account for ${key}`);
  return account;
}

/** Cash on hand for a branch (created on first use). */
export async function cashAccount(branchId, transaction) {
  const found = await GlAccount.findOne({ where: { systemKey: 'CASH', branchId }, transaction });
  if (found) return found;
  const branch = await Branch.findByPk(branchId, { transaction });
  return GlAccount.create({ code: `1010-${branch.code}`, name: `Cash on hand – ${branch.name}`, type: 'ASSET', systemKey: 'CASH', branchId, isCash: true, active: true }, { transaction });
}

/** The ledger account of a company bank account (created on first use). */
export async function bankGlAccount(bankAccountId, transaction) {
  const found = await GlAccount.findOne({ where: { systemKey: 'BANK', bankAccountId }, transaction });
  if (found) return found;
  const bank = await CompanyBankAccount.findByPk(bankAccountId, { transaction });
  return GlAccount.create(
    { code: `1100-${bank.id}`, name: `Bank – ${bank.bankName} ${bank.accountNumber}`, type: 'ASSET', systemKey: 'BANK', bankAccountId: bank.id, branchId: bank.branchId ?? null, isCash: true, active: true },
    { transaction },
  );
}

/** Where money paid by `method` sits in the books. */
export async function paymentAccount(method, { branchId, bankAccountId } = {}, transaction) {
  if (method === 'CASH') return cashAccount(branchId, transaction);
  if (method === 'MOBILE_MONEY') return systemAccount('MOMO', transaction);
  if (method === 'SAVINGS') return systemAccount('SAVINGS', transaction);
  if (method === 'COLLATERAL') return systemAccount('COLLATERAL_HELD', transaction);
  if (method === 'TOP_UP') return systemAccount('TOPUP_CLEARING', transaction);
  if (method === 'BANK_TRANSFER' || method === 'CHEQUE') return bankAccountId ? bankGlAccount(bankAccountId, transaction) : systemAccount('RECEIPTS_CLEARING', transaction);
  throw new Error(`No ledger account for payment method ${method}`);
}

export async function bookSettings(transaction) {
  const [s] = await Setting.findOrCreate({ where: { id: 1 }, defaults: { id: 1 }, transaction });
  return s;
}

const AUTOMATIC = new Set(['DISBURSEMENT', 'REPAYMENT', 'REPAYMENT_REVERSAL', 'REALLOCATION', 'UPFRONT', 'COLLATERAL', 'WRITE_OFF', 'SAVINGS', 'CHEQUE', 'RECOVERY', 'SAVINGS_INTEREST', 'SUSU_COMMISSION', 'FIXED_DEPOSIT', 'VENDOR', 'VENDOR_PREPAID', 'LOAN_CORRECTION', 'INVESTMENT', 'OVERPAYMENT', 'SHORTAGE', 'OVERAGE']);

/**
 * Post one journal. `lines`: [{ account (GlAccount) | accountId, debit?, credit?, memo?, branchId? }].
 * Automatic postings (operational events) are skipped while the books are not open, and moved forward
 * out of a closed period; entered journals are refused in a closed period.
 * `status: 'PENDING'` stores a journal awaiting approval (it does not count until approved).
 */
export async function postJournal({ date, branchId = null, sourceType, sourceId = null, narration, lines, userId = null, status = 'POSTED', ...extra }, transaction) {
  const automatic = AUTOMATIC.has(sourceType);
  const settings = await bookSettings(transaction);
  if (!settings.booksOpenedDate && sourceType !== 'OPENING') {
    if (automatic) return null;
    throw badRequest('The books are not open yet: enter the opening balances first (Accounting → Opening balances)');
  }
  let postDate = date;
  if (settings.booksOpenedDate && postDate < settings.booksOpenedDate && sourceType !== 'OPENING') {
    if (!automatic) throw badRequest(`Dates before the books were opened (${settings.booksOpenedDate}) are not allowed`);
    postDate = settings.booksOpenedDate;
  }
  if (settings.booksClosedThrough && postDate <= settings.booksClosedThrough && sourceType !== 'YEAR_END') {
    if (!automatic) throw badRequest(`The books are closed up to ${settings.booksClosedThrough}; choose a later date`);
    narration = `${narration} (event dated ${date}; period closed)`;
    postDate = addDays(settings.booksClosedThrough, 1);
  }

  const clean = lines
    .map((l) => ({ accountId: l.account?.id ?? l.accountId, debit: l.debit ?? 0, credit: l.credit ?? 0, memo: l.memo ?? null, branchId: l.branchId ?? branchId }))
    .filter((l) => l.debit || l.credit);
  for (const l of clean) {
    if (!l.accountId) throw new Error('Journal line without an account');
    if (!Number.isSafeInteger(l.debit) || !Number.isSafeInteger(l.credit) || l.debit < 0 || l.credit < 0) throw new Error(`Invalid journal amount ${l.debit}/${l.credit}`);
  }
  const debits = clean.reduce((a, l) => a + l.debit, 0);
  const credits = clean.reduce((a, l) => a + l.credit, 0);
  if (debits !== credits) throw new Error(`Unbalanced journal (${sourceType}): debits ${debits} ≠ credits ${credits}`);
  if (debits === 0) return null;

  const journalNo = await nextNumber('journal', { prefix: 'JV', width: 7, transaction });
  const journal = await Journal.create(
    { journalNo, date: postDate, branchId, sourceType, sourceId: sourceId == null ? null : String(sourceId), narration: narration.slice(0, 255), status, total: debits, createdBy: userId, ...extra, ...(status === 'POSTED' && !extra.approvedAt ? { approvedAt: new Date() } : {}) },
    { transaction },
  );
  await JournalLine.bulkCreate(clean.map((l) => ({ ...l, journalId: journal.id })), { transaction });
  return journal;
}

/** A journal that undoes `journal` (lines swapped), dated `date`. */
export async function reverseJournal(journal, { date, narration, userId, sourceType = journal.sourceType }, transaction) {
  const lines = await JournalLine.findAll({ where: { journalId: journal.id }, transaction });
  return postJournal(
    {
      date,
      branchId: journal.branchId,
      sourceType,
      sourceId: journal.sourceId,
      narration: narration ?? `Reversal of ${journal.journalNo}: ${journal.narration}`,
      lines: lines.map((l) => ({ accountId: l.accountId, branchId: l.branchId, debit: l.credit, credit: l.debit, memo: l.memo })),
      userId,
      reversalOfId: journal.id,
    },
    transaction,
  );
}

/**
 * Balances per account from posted journals: { accountId: { debit, credit } }.
 * `to` / `before` bound the date; `from` its start; `branchId` limits to one branch's lines;
 * `onlyBranch` (may be null) limits to exactly that branch value, company-level lines included when null;
 * `excludeSources` leaves out journals of those source types (e.g. YEAR_END for an income statement).
 */
export async function accountTotals({ from, to, before, branchId, accountId, excludeSources, onlyBranch } = {}, transaction) {
  const date = { ...(from && { [Op.gte]: from }), ...(to && { [Op.lte]: to }), ...(before && { [Op.lt]: before }) };
  const rows = await JournalLine.findAll({
    attributes: ['accountId', [JournalLine.sequelize.fn('SUM', JournalLine.sequelize.col('debit')), 'debit'], [JournalLine.sequelize.fn('SUM', JournalLine.sequelize.col('credit')), 'credit']],
    where: { ...(branchId && { branchId }), ...(onlyBranch !== undefined && { branchId: onlyBranch }), ...(accountId && { accountId }) },
    include: [{ model: Journal, as: 'journal', attributes: [], where: { status: 'POSTED', ...(Reflect.ownKeys(date).length && { date }), ...(excludeSources && { sourceType: { [Op.notIn]: excludeSources } }) } }],
    group: ['accountId'],
    raw: true,
    transaction,
  });
  return new Map(rows.map((r) => [r.accountId, { debit: Number(r.debit ?? 0), credit: Number(r.credit ?? 0) }]));
}
