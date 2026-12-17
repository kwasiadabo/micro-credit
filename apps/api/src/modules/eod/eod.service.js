import { accruePenalty, FEATURES, sum } from '@mc/shared';
import logger from '../../lib/logger.js';
import { findForUpdate } from '../../lib/locking.js';
import { today } from '../../lib/time.js';
import { sequelize, Account, EodRun, Loan, LoanSchedule } from '../../models/index.js';
import { getSettings } from '../calendar/calendar.service.js';
import { post } from '../accounts/ledger.service.js';
import { refreshLoan, toEngine } from '../loans/loans.service.js';

/**
 * End-of-day processing for a business date (default: today).
 * For every active loan, in its own transaction:
 *   1. accrue late-payment penalties on overdue instalments (idempotent via penaltyLastDate)
 *   2. post accrued penalties to the loan account
 *   3. recompute instalment statuses, outstanding, arrears, DPD, PAR bucket and defaulter flag
 * Safe to re-run for the same date: nothing is double-charged.
 */
export async function runEod({ asOf = today(), userId = null } = {}) {
  const [run] = await EodRun.findOrCreate({
    where: { runDate: asOf },
    defaults: { runDate: asOf, status: 'RUNNING', startedAt: new Date(), triggeredBy: userId },
  });
  await run.update({ status: 'RUNNING', startedAt: new Date(), finishedAt: null, error: null, triggeredBy: userId });

  let loansProcessed = 0;
  let penaltiesAccrued = 0;
  let newDefaulters = 0;
  try {
    const loans = await Loan.findAll({ where: { status: 'ACTIVE' }, attributes: ['id'], raw: true });
    for (const { id } of loans) {
      const r = await sequelize.transaction(async (transaction) => {
        const loan = await findForUpdate(Loan, { id }, { transaction });
        if (loan.status !== 'ACTIVE') return { penalty: 0, becameDefaulted: false };
        const rows = await LoanSchedule.findAll({ where: { loanId: id }, order: [['instalmentNo', 'ASC']], transaction });
        const rule = loan.terms?.penalty;
        const accrued = [];
        for (const row of rows) {
          if (row.dueDate >= asOf) continue;
          const { amount, lastDate } = accruePenalty(toEngine(row), rule, asOf);
          if (amount > 0) {
            row.penaltyDue += amount;
            accrued.push(amount);
          }
          if (lastDate && lastDate !== row.penaltyLastDate && (amount > 0 || rule?.mode === 'PERCENT_DAILY')) {
            row.penaltyLastDate = lastDate;
          }
          if (row.changed()) await row.save({ transaction });
        }
        const penalty = sum(accrued);
        if (penalty > 0) {
          const account = await findForUpdate(Account, { id: loan.accountId }, { transaction });
          await post(account, { loanId: loan.id, txnDate: asOf, type: 'PENALTY', direction: 'DEBIT', amount: penalty, reference: loan.loanNo, narration: 'Late payment penalty', userId }, transaction);
        }
        const { becameDefaulted } = await refreshLoan(loan, asOf, transaction, rows);
        return { penalty, becameDefaulted };
      });
      loansProcessed += 1;
      penaltiesAccrued += r.penalty;
      if (r.becameDefaulted) newDefaulters += 1;
    }
    const settings = await getSettings();
    if (!settings.lastEodDate || settings.lastEodDate < asOf) await settings.update({ lastEodDate: asOf });
    // Promises to pay whose date has passed: kept or broken.
    const { checkPromises } = await import('../followup/followup.service.js');
    await checkPromises(asOf);
    // Susu cycles that ended: the company's commission.
    if (FEATURES.susu) {
      const { susuCommission } = await import('../savings/savings.service.js');
      await susuCommission(asOf);
    }
    // Investments: interest and maturities falling due, rollovers, maturity reminders.
    const { processDue } = await import('../investments/investments.service.js');
    await processDue({ asOf, userId });
    // Credit product changes scheduled for today or earlier.
    const { applyDueVersions } = await import('../products/versions.service.js');
    await applyDueVersions().catch((err) => logger.error({ err, asOf }, 'scheduled product changes failed'));
    // Transaction monitoring: patterns for compliance to review (structuring, large repayments, shared phones ...).
    const { runMonitoring } = await import('../compliance/monitoring.service.js');
    await runMonitoring({ asOf }).catch((err) => logger.error({ err, asOf }, 'transaction monitoring failed'));
    // Staff accounts not used for the inactivity period are switched off.
    const { disableInactiveUsers } = await import('../users/inactive.service.js');
    await disableInactiveUsers().catch((err) => logger.error({ err, asOf }, 'switching off unused accounts failed'));
    // Audit log: seal the day's entries into the hash chain.
    const { sealAuditLog } = await import('../../lib/audit-chain.js');
    await sealAuditLog().catch((err) => logger.error({ err, asOf }, 'audit seal failed'));
    await run.update({ status: 'COMPLETED', finishedAt: new Date(), loansProcessed, penaltiesAccrued, newDefaulters });
    logger.info({ asOf, loansProcessed, penaltiesAccrued, newDefaulters }, 'end of day completed');
  } catch (err) {
    await run.update({ status: 'FAILED', finishedAt: new Date(), loansProcessed, penaltiesAccrued, newDefaulters, error: String(err.stack ?? err) });
    logger.error({ err, asOf }, 'end of day failed');
    throw err;
  }
  return run;
}
