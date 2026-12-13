/**
 * One-off: give running flat-interest loans equal instalments, as new loans now get (see shared flatParts).
 *
 * For each loan the total principal and total interest stay exactly as they are, so the amount owed and the
 * ledger totals don't change; only pesewas move between instalments. Due dates, charges and penalties are
 * kept. The repayments already made are then applied again from the start, as after a reversal, and any
 * pesewa that moves between principal and interest is posted as a re-allocation journal. On a loan brought over
 * from the old system, the same goes for what was repaid before the import (against the opening balances).
 *
 * Loans with an approved interest or charges waiver are skipped (spreading the waiver evenly would move it).
 */
import { allocatePayment, flatParts, instalmentOutstanding } from '@mc/shared';
import { findForUpdate } from '../../lib/locking.js';
import { today } from '../../lib/time.js';
import { sequelize, Loan, LoanSchedule, Repayment, RepaymentAllocation, Waiver } from '../../models/index.js';
import { postJournal, systemAccount } from '../accounting/gl.service.js';
import { repaymentSplit, postReallocation } from '../accounting/postings.js';
import { refreshLoan, toEngine } from './loans.service.js';

const FIELDS = ['principalPaid', 'interestPaid', 'chargesPaid', 'penaltyPaid'];

/** What a loan's instalments would become (null when nothing changes). */
function plan(rows) {
  const P = rows.reduce((a, r) => a + r.principalDue, 0);
  const I = rows.reduce((a, r) => a + r.interestDue, 0);
  const { principalParts, interestParts } = flatParts(P, I, rows.length);
  const changes = rows.map((r, i) => ({ row: r, principalDue: principalParts[i], interestDue: interestParts[i] })).filter((c) => c.principalDue !== c.row.principalDue || c.interestDue !== c.row.interestDue);
  if (!changes.length) return null;
  const before = rows.map((r) => r.principalDue + r.interestDue);
  const after = principalParts.map((p, i) => p + interestParts[i]);
  return { changes, before, after };
}

export async function recalcFlatLoans({ apply = false, log = console.log, userId = null } = {}) {
  const loans = await Loan.findAll({ where: { status: 'ACTIVE', interestMethod: 'FLAT' }, attributes: ['id', 'loanNo', 'terms'], order: [['id', 'ASC']] });
  const waived = new Set((await Waiver.findAll({ where: { status: 'APPROVED', kind: ['INTEREST', 'CHARGES'] }, attributes: ['loanId'], raw: true })).map((w) => w.loanId));
  const out = { checked: loans.length, changed: [], skipped: [], unchanged: 0 };
  for (const { id, loanNo, terms } of loans) {
    if (terms?.scheduleEdited) {
      out.skipped.push({ loanNo, reason: 'instalments edited by hand' });
      continue;
    }
    if (waived.has(id)) {
      out.skipped.push({ loanNo, reason: 'interest or charges waiver' });
      continue;
    }
    const describe = (rows, p) => ({ loanNo, instalments: rows.length, before: `${(p.before[0] / 100).toFixed(2)}${p.before.some((x) => x !== p.before[0]) ? ` … ${(p.before.at(-1) / 100).toFixed(2)}` : ''}`, after: `${(p.after[0] / 100).toFixed(2)}${p.after.at(-1) !== p.after[0] ? ` … ${(p.after.at(-1) / 100).toFixed(2)}` : ''}` });
    if (!apply) {
      // Checking only reads: no transaction, no locks.
      const rows = await LoanSchedule.findAll({ where: { loanId: id }, order: [['instalmentNo', 'ASC']] });
      const p = plan(rows);
      if (p) out.changed.push(describe(rows, p));
      else out.unchanged += 1;
      continue;
    }
    const result = await sequelize.transaction(async (transaction) => {
      const loan = await findForUpdate(Loan, { id }, { transaction });
      const rows = await LoanSchedule.findAll({ where: { loanId: id }, order: [['instalmentNo', 'ASC']], transaction });
      const p = plan(rows);
      if (!p) return null;
      const summary = describe(rows, p);

      const oldPrincipalPaid = rows.reduce((a, r) => a + r.principalPaid, 0);
      // New dues; then re-apply what has been paid, exactly as a reversal does.
      for (const c of p.changes) Object.assign(c.row, { principalDue: c.principalDue, interestDue: c.interestDue });
      for (const row of rows) {
        FIELDS.forEach((f) => (row[f] = 0));
        row.paidDate = null;
      }
      const repayments = await Repayment.findAll({ where: { loanId: id, reversed: false, isRecovery: false }, order: [['paymentDate', 'ASC'], ['id', 'ASC']], transaction });
      const oldSplits = repayments.map(repaymentSplit);
      const migratedPaid = loan.terms?.migration?.amountPaid ?? 0;
      if (migratedPaid > 0) {
        const base = allocatePayment(migratedPaid, rows.map((r) => ({ ...toEngine(r), penaltyDue: 0 })), loan.terms.allocationOrder);
        const byNo = new Map(base.instalments.map((x) => [x.instalmentNo, x]));
        for (const row of rows) {
          for (const f of FIELDS) if (f !== 'penaltyPaid') row[f] = byNo.get(row.instalmentNo)[f];
          if (instalmentOutstanding(toEngine(row)) === 0) row.paidDate = loan.terms.migration.importedOn;
        }
      }
      await RepaymentAllocation.destroy({ where: { repaymentId: repayments.map((r) => r.id).length ? repayments.map((r) => r.id) : [0] }, transaction });
      const byNo = new Map(rows.map((r) => [r.instalmentNo, r]));
      for (const r of repayments) {
        const res = allocatePayment(r.amount, rows.map(toEngine), loan.terms.allocationOrder);
        for (const u of res.instalments) {
          const row = byNo.get(u.instalmentNo);
          FIELDS.forEach((f) => (row[f] = u[f]));
          if (instalmentOutstanding(u) === 0 && !row.paidDate) row.paidDate = r.paymentDate;
        }
        await RepaymentAllocation.bulkCreate(res.allocations.map((a) => ({ repaymentId: r.id, scheduleId: byNo.get(a.instalmentNo).id, instalmentNo: a.instalmentNo, component: a.component, amount: a.amount })), { transaction });
        await r.update({ principalPaid: res.totals.PRINCIPAL, interestPaid: res.totals.INTEREST, chargesPaid: res.totals.CHARGES, penaltyPaid: res.totals.PENALTY }, { transaction });
      }
      for (const row of rows) {
        if (instalmentOutstanding(toEngine(row)) > 0) row.paidDate = null;
        await row.save({ transaction });
      }
      const diff = { PRINCIPAL: 0, INTEREST: 0, CHARGES: 0, PENALTY: 0 };
      repayments.forEach((r, i) => Object.entries(repaymentSplit(r)).forEach(([k, v]) => (diff[k] += v - oldSplits[i][k])));
      await postReallocation(loan, diff, { date: today(), userId }, transaction);
      // Principal still owed on the amount brought over: what's left of the change after this app's repayments.
      const dBroughtOver = oldPrincipalPaid - rows.reduce((a, r) => a + r.principalPaid, 0) + diff.PRINCIPAL;
      if (migratedPaid > 0 && dBroughtOver) {
        const side = (account, amount) => (amount > 0 ? { account, debit: amount } : { account, credit: -amount });
        await postJournal({
          date: today(), branchId: loan.branchId, sourceType: 'LOAN_CORRECTION', sourceId: loan.id, narration: `Loan ${loan.loanNo}: equal instalments, principal brought over corrected`,
          lines: [side(await systemAccount('LOAN_PORTFOLIO', transaction), dBroughtOver), side(await systemAccount('OPENING_BALANCE', transaction), -dBroughtOver)], userId, approvedBy: userId,
        }, transaction);
      }
      await refreshLoan(loan, today(), transaction, rows);
      return summary;
    });
    if (result) out.changed.push(result);
    else out.unchanged += 1;
  }
  log(`${apply ? 'Recalculated' : 'Would recalculate'} ${out.changed.length} of ${out.checked} running flat loans (${out.unchanged} already equal${out.skipped.length ? `, ${out.skipped.length} skipped` : ''}).`);
  for (const c of out.changed) log(`  ${c.loanNo}: ${c.instalments} instalments, ${c.before} → ${c.after}`);
  for (const s of out.skipped) log(`  ${s.loanNo}: skipped (${s.reason})`);
  return out;
}
