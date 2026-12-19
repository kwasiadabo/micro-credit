import { Router } from 'express';
import { Op } from 'sequelize';
import { addDays, sum } from '@mc/shared';
import { requirePermission, scopeWhere } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { z } from 'zod';
import { overview } from './overview.service.js';
import { asyncHandler, ok } from '../../lib/response.js';
import { today } from '../../lib/time.js';
import { isoDate } from '../../lib/schemas.js';
import { bookAsOf, pipelineOn } from '../loans/book-asof.service.js';
import { Branch, Customer, Guarantor, Loan, LoanSchedule, Repayment, User } from '../../models/index.js';
import { getSettings } from '../calendar/calendar.service.js';

const router = Router();

const BOOK_INCLUDE = [
  { model: Customer, as: 'customer', attributes: ['firstName', 'lastName', 'phone'] },
  { model: User, as: 'officer', attributes: ['name'] },
  { model: Branch, as: 'branch', attributes: ['name'] },
  { model: Guarantor, as: 'guarantor', attributes: ['name', 'phone'] },
];

/** The defaulters on a past day, longest overdue first, shaped like the Defaulters list report's rows. */
async function defaultersOn(book, d) {
  const rows = book.filter((b) => b.defaulted).sort((a, b) => b.pos.daysPastDue - a.pos.daysPastDue);
  const ids = rows.map((b) => b.loan.id);
  const last = new Map();
  for (let i = 0; i < ids.length; i += 1000) {
    const paid = await Repayment.findAll({ where: { loanId: ids.slice(i, i + 1000), reversed: false, paymentDate: { [Op.lte]: d } }, attributes: ['loanId', 'paymentDate'], raw: true });
    for (const p of paid) if (!last.has(p.loanId) || p.paymentDate > last.get(p.loanId)) last.set(p.loanId, p.paymentDate);
  }
  return rows.map(({ loan, pos, arrearsExPenalty }) => ({
    loanId: loan.id,
    loanNo: loan.loanNo,
    customer: [loan.customer?.firstName, loan.customer?.lastName].filter(Boolean).join(' '),
    phone: loan.customer?.phone,
    officer: loan.officer?.name,
    branch: loan.branch?.name,
    dpd: pos.daysPastDue,
    arrears: arrearsExPenalty,
    outstanding: pos.outstanding.total - pos.outstanding.penalty,
    lastPayment: last.get(loan.id) ?? null,
    guarantor: loan.guarantor ? `${loan.guarantor.name} ${loan.guarantor.phone ?? ''}`.trim() : '',
  }));
}
const pastDay = isoDate.refine((v) => v <= today(), 'Choose today or an earlier date');

/**
 * The dashboard's figures for a day: today (the default) from the loans' current position, or the end of an
 * earlier day, with the loan book rebuilt as it stood then (see bookAsOf). Unpaid penalties are left out of a past
 * day's arrears and balances, since when they were charged is not kept.
 */
router.get(
  '/',
  validate({ query: z.object({ date: pastDay.optional() }) }),
  asyncHandler(async (req, res) => {
    const scope = scopeWhere(req.user);
    const d = req.validatedQuery.date ?? today();
    const past = d < today();
    const endOfDay = new Date(`${d}T23:59:59.999Z`); // Accra keeps GMT all year
    const monthStart = `${d.slice(0, 8)}01`;
    const book = past ? (await bookAsOf(d, scope, { include: BOOK_INCLUDE })).filter((b) => b.pos.outstanding.total - b.pos.outstanding.penalty > 0) : [];
    const active = past
      ? book.map(({ pos, arrearsExPenalty, defaulted }) => ({
          principalOutstanding: pos.outstanding.principal,
          totalOutstanding: pos.outstanding.total - pos.outstanding.penalty,
          arrearsAmount: arrearsExPenalty,
          daysPastDue: pos.daysPastDue,
          parBucket: pos.parBucket,
          isDefaulted: defaulted,
        }))
      : await Loan.findAll({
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
    const disbursedMonth = await Loan.findAll({ where: { ...scope, disbursementDate: { [Op.between]: [monthStart, d] } }, attributes: ['principal'] });
    const { pending, approved } = await pipelineOn(d, scope);
    const customers = await Customer.count({ where: { ...scopeWhere(req.user), ...(past && { createdAt: { [Op.lte]: endOfDay } }) }, distinct: true, col: 'id' });

    // 6-month trend: disbursed vs collected per month.
    const start = `${addDays(monthStart, -150).slice(0, 8)}01`;
    const disb = await Loan.findAll({ where: { ...scope, disbursementDate: { [Op.between]: [start, d] } }, attributes: ['disbursementDate', 'principal'] });
    const reps = await Repayment.findAll({
      where: { paymentDate: { [Op.between]: [start, d] }, reversed: false },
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
      past,
      ...(past && { defaultersList: await defaultersOn(book, d) }),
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
  validate({ query: z.object({ period: z.enum(['month', 'last-month', 'quarter', 'year']).default('month'), branchId: z.coerce.number().int().positive().optional(), date: pastDay.optional() }) }),
  asyncHandler(async (req, res) => ok(res, await overview(req.user, req.validatedQuery))),
);

export default router;
