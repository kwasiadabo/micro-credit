/**
 * Bank reconciliation. The accountant loads the bank statement (CSV parsed in the browser, or typed in),
 * statement lines are matched to the ledger lines of that bank account (automatically by amount, date and
 * cheque/reference, or by hand), and bank items not yet in the books (charges, interest) are recorded from
 * the statement. The reconciliation statement explains the gap between the books and the bank:
 *
 *   Balance per books
 *   + payments in the books not yet on the statement (unpresented cheques, transfers)
 *   − deposits in the books not yet on the statement
 *   + statement items not yet in the books (bank charges −, interest +)
 *   = balance the statement should show      (compared with the statement's closing balance)
 */
import { Op } from 'sequelize';
import { badRequest, conflict, notFound } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { findForUpdate } from '../../lib/locking.js';
import { today } from '../../lib/time.js';
import { sequelize, BankStatementLine, GlAccount, Journal, JournalLine } from '../../models/index.js';
import { accountTotals, postJournal, signedBalance } from './gl.service.js';
import { CONTROL_KEYS } from './entries.service.js';

async function bankAccount(id, transaction) {
  const a = await GlAccount.findByPk(id, { transaction });
  if (!a || a.systemKey !== 'BANK') throw badRequest('Choose a bank account');
  return a;
}

export async function importStatement(req, accountId, lines) {
  return sequelize.transaction(async (transaction) => {
    await bankAccount(accountId, transaction);
    const batch = `${today()}-${Date.now().toString(36)}`;
    for (const l of lines) if (l.date > today()) throw badRequest('Statement dates cannot be in the future');
    const created = await BankStatementLine.bulkCreate(lines.map((l) => ({ accountId, date: l.date, description: l.description ?? null, reference: l.reference ?? null, amount: l.amount, batch, createdBy: req.user.id })), { transaction });
    await audit(req, 'bank.statement_import', 'GlAccount', accountId, { lines: created.length, batch }, transaction);
    return { batch, imported: created.length };
  });
}

/** Ledger lines on the account already matched to a statement line. */
async function matchedIds(accountId, transaction) {
  return new Set((await BankStatementLine.findAll({ where: { accountId, matchedLineId: { [Op.ne]: null } }, attributes: ['matchedLineId'], raw: true, transaction })).map((r) => r.matchedLineId));
}

async function ledgerLines(accountId, asOf, transaction) {
  return JournalLine.findAll({
    where: { accountId },
    include: [{ model: Journal, as: 'journal', where: { status: 'POSTED', date: { [Op.lte]: asOf } }, attributes: ['id', 'journalNo', 'date', 'narration', 'reference', 'sourceType'] }],
    order: [[{ model: Journal, as: 'journal' }, 'date', 'ASC'], ['id', 'ASC']],
    transaction,
  });
}
const signed = (l) => l.debit - l.credit; // money into the bank is a debit on the bank's ledger account

export async function reconciliation(accountId, { asOf = today(), statementBalance } = {}) {
  const account = await bankAccount(accountId);
  const t = (await accountTotals({ to: asOf, accountId })).get(account.id) ?? { debit: 0, credit: 0 };
  const books = signedBalance(account.type, t.debit, t.credit);
  const matched = await matchedIds(accountId);
  const ledger = (await ledgerLines(accountId, asOf)).filter((l) => !matched.has(l.id) && l.journal.sourceType !== 'OPENING');
  const statement = await BankStatementLine.findAll({ where: { accountId, date: { [Op.lte]: asOf } }, order: [['date', 'ASC'], ['id', 'ASC']] });
  const unmatchedStatement = statement.filter((s) => !s.matchedLineId);
  const unpresented = ledger.filter((l) => signed(l) < 0);
  const uncleared = ledger.filter((l) => signed(l) > 0);
  const sum = (xs, f) => xs.reduce((a, x) => a + f(x), 0);
  const expected = books - sum(unpresented, signed) - sum(uncleared, signed) + sum(unmatchedStatement, (s) => s.amount);
  const view = (l) => ({ id: l.id, date: l.journal.date, journalNo: l.journal.journalNo, journalId: l.journal.id, narration: [l.journal.narration, l.memo].filter(Boolean).join(' — '), reference: l.journal.reference, amount: signed(l) });
  return {
    account: { id: account.id, code: account.code, name: account.name },
    asOf,
    books,
    unpresented: unpresented.map(view),
    uncleared: uncleared.map(view),
    statementOnly: unmatchedStatement,
    matchedCount: statement.length - unmatchedStatement.length,
    expectedStatementBalance: expected,
    statementBalance: statementBalance ?? null,
    difference: statementBalance == null ? null : statementBalance - expected,
  };
}

/** Pair each unmatched statement line with an unmatched ledger line of the same amount within 10 days. */
export async function autoMatch(req, accountId) {
  return sequelize.transaction(async (transaction) => {
    await bankAccount(accountId, transaction);
    const matched = await matchedIds(accountId, transaction);
    const pool = (await ledgerLines(accountId, today(), transaction)).filter((l) => !matched.has(l.id) && l.journal.sourceType !== 'OPENING');
    const statement = await BankStatementLine.findAll({ where: { accountId, matchedLineId: null }, order: [['date', 'ASC'], ['id', 'ASC']], transaction });
    const days = (a, b) => Math.abs((Date.parse(a) - Date.parse(b)) / 86_400_000);
    let count = 0;
    for (const s of statement) {
      const candidates = pool.filter((l) => signed(l) === s.amount && days(l.journal.date, s.date) <= 10);
      if (!candidates.length) continue;
      const ref = (s.reference ?? s.description ?? '').toLowerCase();
      const text = (l) => [l.journal.reference, l.memo, l.journal.narration].filter(Boolean).join(' ').toLowerCase();
      const byRef = ref && candidates.find((l) => ref.split(/\s+/).some((w) => w.length >= 4 && text(l).includes(w)));
      const pick = byRef || candidates.sort((a, b) => days(a.journal.date, s.date) - days(b.journal.date, s.date))[0];
      await s.update({ matchedLineId: pick.id, matchedBy: req.user.id, matchedAt: new Date() }, { transaction });
      pool.splice(pool.indexOf(pick), 1);
      count += 1;
    }
    await audit(req, 'bank.auto_match', 'GlAccount', accountId, { matched: count }, transaction);
    return { matched: count };
  });
}

export async function matchLine(req, statementLineId, journalLineId) {
  return sequelize.transaction(async (transaction) => {
    const s = await findForUpdate(BankStatementLine, { id: statementLineId }, { transaction });
    if (!s) throw notFound('Statement line');
    if (s.matchedLineId) throw conflict('This statement line is already matched', 'MATCHED');
    const l = await JournalLine.findByPk(journalLineId, { include: [{ model: Journal, as: 'journal' }], transaction });
    if (!l || l.accountId !== s.accountId || l.journal.status !== 'POSTED') throw badRequest('Choose a posted ledger line of this bank account');
    if ((await matchedIds(s.accountId, transaction)).has(l.id)) throw conflict('That ledger line is already matched', 'MATCHED');
    if (signed(l) !== s.amount) throw badRequest('The amounts differ');
    await s.update({ matchedLineId: l.id, matchedBy: req.user.id, matchedAt: new Date() }, { transaction });
    await audit(req, 'bank.match', 'BankStatementLine', s.id, { journalLineId }, transaction);
    return s;
  });
}

export async function unmatchLine(req, statementLineId) {
  const s = await BankStatementLine.findByPk(statementLineId);
  if (!s) throw notFound('Statement line');
  await s.update({ matchedLineId: null, matchedBy: null, matchedAt: null });
  await audit(req, 'bank.unmatch', 'BankStatementLine', s.id, {});
  return s;
}

/** Book a statement item that isn't in the ledger yet (bank charges, interest received) and match it. */
export async function recordFromStatement(req, statementLineId, { accountId, narration }) {
  return sequelize.transaction(async (transaction) => {
    const s = await findForUpdate(BankStatementLine, { id: statementLineId }, { transaction });
    if (!s) throw notFound('Statement line');
    if (s.matchedLineId) throw conflict('This statement line is already matched', 'MATCHED');
    const bank = await bankAccount(s.accountId, transaction);
    const other = await GlAccount.findByPk(accountId, { transaction });
    if (!other || !other.active || other.isCash || CONTROL_KEYS.includes(other.systemKey)) throw badRequest('Choose an income, expense or other non-cash account');
    const amount = Math.abs(s.amount);
    const into = s.amount > 0;
    const journal = await postJournal(
      {
        date: s.date, branchId: bank.branchId ?? null, sourceType: into ? 'RECEIPT' : 'PAYMENT', narration: narration || s.description || 'Bank statement item', reference: s.reference,
        lines: [{ account: bank, [into ? 'debit' : 'credit']: amount }, { account: other, [into ? 'credit' : 'debit']: amount }], userId: req.user.id, approvedBy: req.user.id, payee: bank.name,
      },
      transaction,
    );
    const bankLine = await JournalLine.findOne({ where: { journalId: journal.id, accountId: bank.id }, transaction });
    await s.update({ matchedLineId: bankLine.id, matchedBy: req.user.id, matchedAt: new Date() }, { transaction });
    await audit(req, 'bank.record_item', 'BankStatementLine', s.id, { journal: journal.journalNo }, transaction);
    return journal;
  });
}
