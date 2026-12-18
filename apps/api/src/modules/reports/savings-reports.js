/**
 * Savings reports: each savings / susu account over a period (opening, money in and out, closing, what is
 * locked as collateral, last activity), and every deposit, withdrawal and other entry in a period.
 */
import { Op } from 'sequelize';
import { FEATURES, sum } from '@mc/shared';

/** The account types these reports cover: savings, and susu while it is switched on. */
const TYPES = FEATURES.susu ? ['SAVINGS', 'SUSU'] : ['SAVINGS'];
const FILTERS = ['from', 'to', 'branchId', 'officerId', ...(FEATURES.susu ? ['accountType'] : []), 'q'];
import { today } from '../../lib/time.js';
import { scopeWhere } from '../../middleware/auth.js';
import { wordsWhere } from '../../lib/search.js';
import { Account, AccountTransaction, Branch, Customer, Loan, SavingsProduct, User } from '../../models/index.js';

const totalsFor = (rows, columns, label = 'Total') => {
  const t = { [columns[0].key]: label };
  for (const c of columns) if (c.type === 'money' || c.sum) t[c.key] = sum(rows.map((r) => Number(r[c.key] ?? 0)));
  return t;
};
const name = (c) => (c ? [c.firstName, c.otherNames, c.lastName].filter(Boolean).join(' ') : '');
const monthStart = () => `${today().slice(0, 7)}-01`;
const dayMs = 86_400_000;

/** What each entry is, in words. */
export const ENTRY = {
  DEPOSIT: 'Paid in', WITHDRAWAL: 'Refund', SUSU_CONTRIBUTION: 'Susu contribution', INTEREST: 'Interest', COLLATERAL_DEPOSIT: 'Cash collateral paid in',
  COLLATERAL_APPLIED: 'Collateral applied to a loan', FEE_PAYMENT: 'Fee paid from collateral', LOAN_REPAYMENT: 'Loan repayment from collateral', LOAN_DISBURSEMENT: 'Loan paid into the collateral account',
  FD_PLACEMENT: 'Moved to a fixed deposit', FD_PAYOUT: 'Fixed deposit paid in', REVERSAL: 'Reversal', BALANCE_BROUGHT_FORWARD: 'Balance brought over (import)', SUSU_COMMISSION: 'Susu commission',
};
const entryLabel = (t) => ENTRY[t] ?? t.replaceAll('_', ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());

/** Accounts within the user's reach, filtered: the customer carries the branch and loan officer. */
const SEARCH = ['accountNo', 'customer.firstName', 'customer.otherNames', 'customer.lastName', 'customer.customerNo', 'customer.phone'];

/** `under`: the association the account sits under when the query starts elsewhere (a transaction's 'account'). */
function accountQuery(user, f, { under = null } = {}) {
  const cust = { ...scopeWhere(user) };
  if (f.branchId && !cust.branchId) cust.branchId = f.branchId;
  if (f.officerId && !cust.officerId) cust.officerId = f.officerId;
  // The search names columns from the top of the query.
  const fields = SEARCH.map((c) => (under ? `$${under}.${c}$` : c.includes('.') ? `$${c}$` : c));
  const words = wordsWhere(f.q, fields);
  return {
    words,
    where: { type: f.accountType && TYPES.includes(f.accountType) ? f.accountType : TYPES, ...(!under && words ? words : {}) },
    customer: { model: Customer, as: 'customer', attributes: ['id', 'customerNo', 'firstName', 'otherNames', 'lastName', 'phone', 'officerId', 'branchId'], where: cust, include: [{ model: User, as: 'officer', attributes: ['name'] }] },
  };
}

export const SAVINGS_REPORTS = {
  'savings-accounts': {
    title: 'Collateral accounts',
    description: `Each ${FEATURES.susu ? 'collateral and susu' : 'savings'} account for a period: opening balance, money in, money out, closing balance, cash collateral locked in it, what the customer can withdraw, and the last activity (to spot dormant accounts).`,
    category: 'Collateral',
    filters: FILTERS,
    async run(user, f) {
      const from = f.from ?? monthStart();
      const to = f.to ?? today();
      const { where, customer } = accountQuery(user, f);
      const accounts = await Account.findAll({ where, include: [customer, { model: Branch, as: 'branch', attributes: ['name'] }, { model: SavingsProduct, as: 'savingsProduct', attributes: ['name'] }], order: [['accountNo', 'ASC']], subQuery: false });
      const ids = accounts.map((a) => a.id);
      const move = new Map(); // accountId -> { in, out, after }
      const last = new Map();
      const held = new Map();
      if (ids.length) {
        const fn = AccountTransaction.sequelize.fn;
        const col = AccountTransaction.sequelize.col;
        const lit = AccountTransaction.sequelize.literal;
        const rows = await AccountTransaction.findAll({
          attributes: ['accountId',
            [fn('SUM', lit(`CASE WHEN txnDate BETWEEN '${from}' AND '${to}' AND direction = 'CREDIT' THEN CAST(amount AS BIGINT) ELSE 0 END`)), 'moneyIn'],
            [fn('SUM', lit(`CASE WHEN txnDate BETWEEN '${from}' AND '${to}' AND direction = 'DEBIT' THEN CAST(amount AS BIGINT) ELSE 0 END`)), 'moneyOut'],
            [fn('SUM', lit(`CASE WHEN txnDate > '${to}' THEN CASE WHEN direction = 'CREDIT' THEN CAST(amount AS BIGINT) ELSE -CAST(amount AS BIGINT) END ELSE 0 END`)), 'after'],
            [fn('MAX', lit(`CASE WHEN txnDate <= '${to}' THEN txnDate END`)), 'lastDate']],
          where: { accountId: ids }, group: ['accountId'], raw: true,
        });
        for (const r of rows) {
          move.set(r.accountId, { in: Number(r.moneyIn ?? 0), out: Number(r.moneyOut ?? 0), after: Number(r.after ?? 0) });
          if (r.lastDate) last.set(r.accountId, String(r.lastDate).slice(0, 10));
        }
        const custIds = [...new Set(accounts.filter((a) => a.type === 'SAVINGS').map((a) => a.customerId))];
        if (custIds.length) for (const r of await Loan.findAll({ attributes: ['customerId', [fn('SUM', col('collateralHeld')), 'total']], where: { customerId: custIds, collateralHeld: { [Op.gt]: 0 } }, group: ['customerId'], raw: true })) held.set(r.customerId, Number(r.total ?? 0));
      }
      const columns = [
        { key: 'accountNo', label: 'Account', type: 'text', width: 1.2 },
        { key: 'customer', label: 'Customer', type: 'text', width: 2 },
        { key: 'phone', label: 'Phone', type: 'text', width: 1.2 },
        { key: 'branch', label: 'Branch', type: 'text', width: 1.1 },
        { key: 'officer', label: 'Loan officer', type: 'text', width: 1.2 },
        { key: 'kind', label: 'Type', type: 'text', width: 1 },
        { key: 'opening', label: 'Opening', type: 'money' },
        { key: 'moneyIn', label: 'Money in', type: 'money' },
        { key: 'moneyOut', label: 'Money out', type: 'money' },
        { key: 'closing', label: 'Closing', type: 'money' },
        { key: 'collateral', label: 'Collateral locked (now)', type: 'money' },
        { key: 'available', label: 'Available (now)', type: 'money' },
        { key: 'lastActivity', label: 'Last activity', type: 'date' },
        { key: 'idle', label: 'Days idle', type: 'int', width: 0.6 },
        { key: 'status', label: 'Status', type: 'text', width: 0.8 },
      ];
      const asOf = Date.parse(to);
      const rows = accounts.map((a) => {
        const m = move.get(a.id) ?? { in: 0, out: 0, after: 0 };
        const closing = a.balance - m.after;
        const k = a.type === 'SAVINGS' ? Math.min(held.get(a.customerId) ?? 0, a.balance) : 0;
        const lastActivity = last.get(a.id) ?? null;
        return {
          accountNo: a.accountNo, customer: name(a.customer), customerNo: a.customer?.customerNo, phone: a.customer?.phone ?? '', branch: a.branch?.name ?? '', officer: a.customer?.officer?.name ?? 'Unassigned',
          kind: a.type === 'SUSU' ? 'Susu' : a.savingsProduct?.name ?? 'Collateral',
          opening: closing - m.in + m.out, moneyIn: m.in, moneyOut: m.out, closing, collateral: k, available: a.balance - k,
          lastActivity, idle: lastActivity ? Math.max(0, Math.round((asOf - Date.parse(lastActivity)) / dayMs)) : null,
          status: a.status === 'ACTIVE' ? 'Active' : a.status.charAt(0) + a.status.slice(1).toLowerCase(),
        };
      });
      const dormant = rows.filter((r) => r.status === 'Active' && (r.idle == null || r.idle >= 180)).length;
      return {
        columns, rows, totals: { ...totalsFor(rows, columns), idle: null }, filtersApplied: { from, to },
        summary: [
          { label: 'Accounts', value: rows.length, type: 'int' },
          { label: 'Closing balance', value: sum(rows.map((r) => r.closing)), type: 'money' },
          { label: 'Money in', value: sum(rows.map((r) => r.moneyIn)), type: 'money' },
          { label: 'Money out', value: sum(rows.map((r) => r.moneyOut)), type: 'money' },
          { label: 'Idle 180+ days', value: dormant, type: 'int' },
        ],
      };
    },
  },

  'savings-transactions': {
    title: 'Collateral payments and refunds',
    description: `Every entry on ${FEATURES.susu ? 'collateral and susu accounts' : 'collateral accounts'} in a period — payments in, refunds, interest, locks, fees and loan repayments from the account, reversals — with the balance after it and who posted it.`,
    category: 'Collateral',
    filters: FILTERS,
    async run(user, f) {
      const from = f.from ?? monthStart();
      const to = f.to ?? today();
      const { where, customer, words } = accountQuery(user, f, { under: 'account' });
      const txns = await AccountTransaction.findAll({
        where: { txnDate: { [Op.between]: [from, to] }, ...(words ?? {}) },
        include: [{ model: Account, as: 'account', attributes: ['id', 'accountNo', 'type', 'customerId'], where, include: [customer] }, { model: User, as: 'poster', attributes: ['name'] }],
        order: [['txnDate', 'ASC'], ['id', 'ASC']],
        subQuery: false,
      });
      const columns = [
        { key: 'date', label: 'Date', type: 'date' },
        { key: 'accountNo', label: 'Account', type: 'text', width: 1.2 },
        { key: 'customer', label: 'Customer', type: 'text', width: 2 },
        { key: 'entry', label: 'Entry', type: 'text', width: 1.6 },
        { key: 'reference', label: 'Reference', type: 'text', width: 1.2 },
        { key: 'moneyIn', label: 'Money in', type: 'money' },
        { key: 'moneyOut', label: 'Money out', type: 'money' },
        { key: 'balance', label: 'Balance after', type: 'money' },
        { key: 'by', label: 'Posted by', type: 'text', width: 1.2 },
      ];
      const rows = txns.map((t) => ({
        date: t.txnDate, accountNo: t.account.accountNo, customer: name(t.account.customer), entry: entryLabel(t.type), reference: t.reference ?? '',
        moneyIn: t.direction === 'CREDIT' ? t.amount : 0, moneyOut: t.direction === 'DEBIT' ? t.amount : 0, balance: t.balanceAfter, by: t.poster?.name ?? 'System',
      }));
      const byType = (types) => sum(txns.filter((t) => types.includes(t.type)).map((t) => (t.direction === 'CREDIT' ? t.amount : -t.amount)));
      return {
        columns, rows, totals: { ...totalsFor(rows, columns), balance: null }, filtersApplied: { from, to },
        summary: [
          { label: 'Entries', value: rows.length, type: 'int' },
          { label: 'Paid in', value: byType(['DEPOSIT', 'SUSU_CONTRIBUTION']), type: 'money' },
          { label: 'Refunds', value: -byType(['WITHDRAWAL']), type: 'money' },
          { label: 'Net money in', value: sum(rows.map((r) => r.moneyIn - r.moneyOut)), type: 'money' },
        ],
      };
    },
  },
};
