import { Router } from 'express';
import { Op } from 'sequelize';
import { addDays, sum } from '@mc/shared';
import { requirePermission, scopeWhere } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { z } from 'zod';
import { overview } from './overview.service.js';
import { asyncHandler, ok } from '../../lib/response.js';
import { today } from '../../lib/time.js';
import { Customer, Loan, LoanSchedule, Repayment } from '../../models/index.js';
import { getSettings } from '../calendar/calendar.service.js';

const router = Router();

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const scope = scopeWhere(req.user);
    const d = today();
    const monthStart = `${d.slice(0, 8)}01`;
    const active = await Loan.findAll({
      where: { ...scope, status: 'ACTIVE' },
      attributes: ['id', 'principalOutstanding', 'totalOutstanding', 'arrearsAmount', 'daysPastDue', 'parBucket', 'isDefaulted'],
    });
    const portfolio = sum(active.map((l) => l.principalOutstanding));
    const par30 = sum(active.filter((l) => l.daysPastDue > 30).map((l) => l.principalOutstanding));

    const dueToday = await LoanSchedule.findAll({
      where: { dueDate: d },
      include: [{ model: Loan, as: 'loan', where: { ...scope, status: { [Op.in]: ['ACTIVE', 'CLOSED'] } }, attributes: [], required: true }],
    });
    const collectedToday = await Repayment.sum('amount', {
      where: { paymentDate: d, reversed: false },
      include: [{ model: Loan, as: 'loan', where: scope, attributes: [], required: true }],
    });
    const disbursedMonth = await Loan.findAll({ where: { ...scope, disbursementDate: { [Op.gte]: monthStart } }, attributes: ['principal'] });
    const pending = await Loan.count({ where: { ...scope, status: 'PENDING' } });
    const approved = await Loan.count({ where: { ...scope, status: 'APPROVED' } });
    const customers = await Customer.count({ where: scopeWhere(req.user), distinct: true, col: 'id' });

    // 6-month trend: disbursed vs collected per month.
    const start = `${addDays(monthStart, -150).slice(0, 8)}01`;
    const disb = await Loan.findAll({ where: { ...scope, disbursementDate: { [Op.gte]: start } }, attributes: ['disbursementDate', 'principal'] });
    const reps = await Repayment.findAll({
      where: { paymentDate: { [Op.gte]: start }, reversed: false },
      attributes: ['paymentDate', 'amount'],
      include: [{ model: Loan, as: 'loan', where: scope, attributes: [], required: true }],
    });
    const months = [];
    for (let m = new Date(`${start}T00:00:00Z`); m.toISOString().slice(0, 7) <= d.slice(0, 7); m.setUTCMonth(m.getUTCMonth() + 1)) {
      const key = m.toISOString().slice(0, 7);
      months.push({
        month: key,
        disbursed: sum(disb.filter((l) => l.disbursementDate.startsWith(key)).map((l) => l.principal)),
        collected: sum(reps.filter((r) => r.paymentDate.startsWith(key)).map((r) => r.amount)),
      });
    }

    const buckets = {};
    for (const l of active) buckets[l.parBucket] = (buckets[l.parBucket] ?? 0) + l.principalOutstanding;
    const settings = await getSettings();

    ok(res, {
      asOf: d,
      lastEodDate: settings.lastEodDate,
      activeLoans: active.length,
      customers,
      portfolio,
      totalOutstanding: sum(active.map((l) => l.totalOutstanding)),
      arrears: sum(active.map((l) => l.arrearsAmount)),
      par30Pct: portfolio ? Math.round((par30 / portfolio) * 10000) / 100 : 0,
      defaulters: active.filter((l) => l.isDefaulted).length,
      expectedToday: sum(dueToday.map((i) => i.principalDue + i.interestDue + i.chargesDue)),
      collectedToday: Number(collectedToday ?? 0),
      disbursedThisMonth: sum(disbursedMonth.map((l) => l.principal)),
      disbursedThisMonthCount: disbursedMonth.length,
      pendingApprovals: pending,
      awaitingDisbursement: approved,
      trend: months,
      parBuckets: buckets,
    });
  }),
);

router.get(
  '/overview',
  requirePermission('reports.view'),
  validate({ query: z.object({ period: z.enum(['month', 'last-month', 'quarter', 'year']).default('month'), branchId: z.coerce.number().int().positive().optional() }) }),
  asyncHandler(async (req, res) => ok(res, await overview(req.user, req.validatedQuery))),
);

export default router;
