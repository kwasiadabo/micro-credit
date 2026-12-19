import { Op } from 'sequelize';
import { AGEING_BUCKETS, addDays, addMonths, ageingBucket, daysBetween, sum } from '@mc/shared';
import { today } from '../../lib/time.js';
import { scopeWhere } from '../../middleware/auth.js';
import { Branch, CreditProduct, Customer, Loan, LoanSchedule, Repayment, User } from '../../models/index.js';
import { REPORTS } from '../reports/reports.service.js';
import { arrearsList } from '../arrears/arrears.service.js';
import { bookAsOf, pipelineOn } from '../loans/book-asof.service.js';

const pct = (a, b) => (b > 0 ? Math.round((a / b) * 10000) / 100 : 0);
const change = (now, before) => (before > 0 ? Math.round(((now - before) / before) * 1000) / 10 : null);

/**
 * Named periods and their like-for-like comparison:
 *   month       1st of this month → today      vs the same days last month
 *   last-month  the whole previous month       vs the month before it
 *   quarter     quarter start → today          vs the same span of the previous quarter
 *   year        1 Jan → today                  vs the same span last year
 */
export function resolvePeriod(period = 'month', asOf = today()) {
  const monthStart = `${asOf.slice(0, 8)}01`;
  const m = Number(asOf.slice(5, 7));
  let from = monthStart;
  let to = asOf;
  let back = 1; // months to shift for the comparison period
  if (period === 'last-month') {
    from = addMonths(monthStart, -1);
    to = addDays(monthStart, -1);
  } else if (period === 'quarter') {
    from = `${asOf.slice(0, 4)}-${String(Math.floor((m - 1) / 3) * 3 + 1).padStart(2, '0')}-01`;
    back = 3;
  } else if (period === 'year') {
    from = `${asOf.slice(0, 4)}-01-01`;
    back = 12;
  }
  const prevFrom = addMonths(from, -back);
  const prevTo = period === 'last-month' ? addDays(from, -1) : addMonths(to, -back);
  return { period, from, to, prevFrom, prevTo };
}

/**
 * Management overview: loans given, collections, officer performance, arrears and defaulters.
 * `date` (default today) is the day the period ends on; for an earlier day the officers' books, arrears and
 * defaulters are as they stood at the end of it (unpaid penalties left out).
 */
export async function overview(user, { period = 'month', branchId, date } = {}) {
  const asOf = date ?? today();
  const past = asOf < today();
  const p = resolvePeriod(period, asOf);
  const scope = { ...scopeWhere(user) };
  if (branchId && !scope.branchId) scope.branchId = branchId;
  const f = { from: p.from, to: p.to, branchId };

  // --- Loans given -----------------------------------------------------------------------------
  const productInc = { model: CreditProduct, as: 'product', attributes: ['id', 'code', 'name'] };
  const branchInc = { model: Branch, as: 'branch', attributes: ['id', 'name'] };
  const given = await Loan.findAll({ where: { ...scope, disbursementDate: { [Op.between]: [p.from, p.to] } }, include: [productInc, branchInc], attributes: ['id', 'principal', 'netDisbursement', 'productId', 'branchId', 'disbursementDate'] });
  const prevGiven = await Loan.findAll({ where: { ...scope, disbursementDate: { [Op.between]: [p.prevFrom, p.prevTo] } }, attributes: ['principal'] });
  const groupSum = (list, key, label) => {
    const m = new Map();
    for (const l of list) {
      const k = key(l);
      const g = m.get(k) ?? { name: label(l), count: 0, amount: 0 };
      g.count += 1;
      g.amount += l.principal;
      m.set(k, g);
    }
    return [...m.values()].sort((a, b) => b.amount - a.amount);
  };
  const amount = sum(given.map((l) => l.principal));
  const prevAmount = sum(prevGiven.map((l) => l.principal));
  const loansGiven = {
    count: given.length,
    amount,
    net: sum(given.map((l) => l.netDisbursement)),
    avg: given.length ? Math.round(amount / given.length) : 0,
    prevCount: prevGiven.length,
    prevAmount,
    amountChange: change(amount, prevAmount),
    countChange: change(given.length, prevGiven.length),
    byProduct: groupSum(given, (l) => l.productId, (l) => l.product?.name ?? '—'),
    byBranch: groupSum(given, (l) => l.branchId, (l) => l.branch?.name ?? '—'),
  };
  const pipe = await pipelineOn(asOf, scope);
  loansGiven.pending = pipe.pending;
  loansGiven.awaitingDisbursement = pipe.approved;

  // --- Collections (period) ---------------------------------------------------------------------
  const coll = await REPORTS['officer-collections'].run(user, { ...f, groupBy: 'officer' });
  const prevCash = Number(
    (await Repayment.sum('amount', { where: { reversed: false, paymentDate: { [Op.between]: [p.prevFrom, p.prevTo] } }, include: [{ model: Loan, as: 'loan', where: scope, attributes: [], required: true }] })) ?? 0,
  );
  // Day by day (or month by month for long periods): expected instalments vs cash received.
  const byMonth = daysBetween(p.from, p.to) > 62;
  const bucket = (d) => (byMonth ? d.slice(0, 7) : d);
  const series = new Map();
  for (let d = p.from; d <= p.to; d = byMonth ? addMonths(`${d.slice(0, 8)}01`, 1) : addDays(d, 1)) series.set(bucket(d), { label: bucket(d), expected: 0, collected: 0 });
  const dueRows = await LoanSchedule.findAll({ where: { dueDate: { [Op.between]: [p.from, p.to] } }, attributes: ['dueDate', 'principalDue', 'interestDue', 'chargesDue'], include: [{ model: Loan, as: 'loan', where: { ...scope, status: { [Op.in]: ['ACTIVE', 'CLOSED', 'WRITTEN_OFF'] } }, attributes: [], required: true }] });
  for (const r of dueRows) {
    const s = series.get(bucket(r.dueDate));
    if (s) s.expected += r.principalDue + r.interestDue + r.chargesDue;
  }
  const cashRows = await Repayment.findAll({ where: { reversed: false, paymentDate: { [Op.between]: [p.from, p.to] } }, attributes: ['paymentDate', 'amount'], include: [{ model: Loan, as: 'loan', where: scope, attributes: [], required: true }] });
  for (const r of cashRows) {
    const s = series.get(bucket(r.paymentDate));
    if (s) s.collected += r.amount;
  }
  const collections = {
    expected: coll.totals.expected ?? 0,
    collectedOnDue: coll.totals.collectedOnDue ?? 0,
    shortfall: coll.totals.shortfall ?? 0,
    rate: coll.totals.rate ?? 0,
    onTimeRate: coll.totals.onTimeRate ?? 0,
    arrearsRecovered: coll.totals.arrearsRecovered ?? 0,
    cash: coll.totals.cash ?? 0,
    prevCash,
    cashChange: change(coll.totals.cash ?? 0, prevCash),
    granularity: byMonth ? 'month' : 'day',
    series: [...series.values()],
  };

  // --- The book on the day: today's loans, or rebuilt for an earlier day --------------------------
  const book = past
    ? (await bookAsOf(asOf, scope, { include: [{ model: Customer, as: 'customer', attributes: ['id', 'firstName', 'lastName'] }, { model: User, as: 'officer', attributes: ['name'] }] }))
        .filter((b) => b.pos.outstanding.total - b.pos.outstanding.penalty > 0)
    : null;

  // --- Officer performance (book quality + period collections, side by side) --------------------
  const port = await REPORTS['officer-portfolio'].run(user, { ...f, groupBy: 'officer' });
  if (book) {
    // The book columns as they stood on the day; what was given in the period stays from the report.
    const byOfficer = new Map();
    for (const { loan, pos, arrearsExPenalty, defaulted } of book) {
      const k = loan.officer?.name ?? 'Unassigned';
      const o = byOfficer.get(k) ?? byOfficer.set(k, { active: 0, portfolio: 0, arrears: 0, par30Amt: 0, defaulters: 0 }).get(k);
      o.active += 1;
      o.portfolio += pos.outstanding.principal;
      o.arrears += arrearsExPenalty;
      if (pos.daysPastDue > 30) o.par30Amt += pos.outstanding.principal;
      if (defaulted) o.defaulters += 1;
    }
    for (const r of port.rows) Object.assign(r, { active: 0, portfolio: 0, arrears: 0, par30: 0, defaulters: 0 });
    for (const [k, o] of byOfficer) {
      let r = port.rows.find((x) => x.group === k);
      if (!r) port.rows.push((r = { group: k, disbursedCount: 0, disbursed: 0 }));
      Object.assign(r, { active: o.active, portfolio: o.portfolio, arrears: o.arrears, par30: pct(o.par30Amt, o.portfolio), defaulters: o.defaulters });
    }
  }
  const collBy = new Map(coll.rows.map((r) => [r.group, r]));
  const officers = port.rows
    .map((r) => {
      const c = collBy.get(r.group);
      return {
        officer: r.group,
        activeLoans: r.active,
        portfolio: r.portfolio,
        disbursedCount: r.disbursedCount,
        disbursed: r.disbursed,
        arrears: r.arrears,
        par30: r.par30,
        defaulters: r.defaulters,
        expected: c?.expected ?? 0,
        collected: c?.cash ?? 0,
        collectionRate: c ? c.rate : null,
        onTimeRate: c ? c.onTimeRate : null,
      };
    })
    .sort((a, b) => b.portfolio - a.portfolio);

  // --- Arrears & defaulters (on the day) -----------------------------------------------------------
  const arr = book ? arrearsOn(book, asOf) : await arrearsList(user, { branchId });
  const defaultRows = arr.rows.filter((r) => r.isDefaulted);
  const newDefaulters = await Loan.findAll({
    where: { ...scope, isDefaulted: true, status: 'ACTIVE', defaultedDate: { [Op.between]: [p.from, p.to] } },
    attributes: ['id'],
  });
  const top = (rows) =>
    rows.slice(0, 5).map((r) => ({ loanId: r.loanId, loanNo: r.loanNo, customer: r.customer, officer: r.officer, daysPastDue: r.daysPastDue, arrears: r.arrears, outstanding: r.outstanding }));
  const portfolio = book ? sum(book.map((b) => b.pos.outstanding.principal)) : sum((await Loan.findAll({ where: { ...scope, status: 'ACTIVE' }, attributes: ['principalOutstanding'] })).map((l) => l.principalOutstanding));

  return {
    ...p,
    asOf,
    past,
    loansGiven,
    collections,
    officers,
    arrears: {
      loans: arr.totals.loans,
      amount: arr.totals.arrears,
      principal: arr.totals.arrearsPrincipal,
      penalty: arr.totals.arrearsPenalty,
      shareOfPortfolio: pct(arr.totals.arrearsPrincipal, portfolio),
      buckets: arr.buckets,
      top: top([...arr.rows].sort((a, b) => b.arrears - a.arrears)),
    },
    defaulters: {
      count: defaultRows.length,
      outstanding: sum(defaultRows.map((r) => r.outstanding)),
      arrears: sum(defaultRows.map((r) => r.arrears)),
      newInPeriod: newDefaulters.length,
      top: top(defaultRows),
    },
  };
}


/** The arrears list's summary, worked out from a rebuilt book (see bookAsOf) instead of today's loans. */
function arrearsOn(book, asOf) {
  const rows = book
    .filter((b) => b.arrearsExPenalty > 0)
    .map(({ loan, pos, arrearsExPenalty, defaulted }) => ({
      loanId: loan.id,
      loanNo: loan.loanNo,
      customerId: loan.customerId,
      customer: [loan.customer?.firstName, loan.customer?.lastName].filter(Boolean).join(' '),
      officer: loan.officer?.name ?? 'Unassigned',
      daysPastDue: pos.daysPastDue,
      bucket: ageingBucket(pos.daysPastDue),
      arrears: arrearsExPenalty,
      arrearsPrincipal: pos.arrears.principal,
      arrearsPenalty: 0,
      outstanding: pos.outstanding.total - pos.outstanding.penalty,
      isDefaulted: defaulted,
    }))
    .sort((a, b) => b.daysPastDue - a.daysPastDue);
  const buckets = AGEING_BUCKETS.map((b) => {
    const list = rows.filter((r) => r.bucket === b.key);
    return { key: b.key, label: b.label, loans: list.length, arrears: sum(list.map((r) => r.arrears)), outstanding: sum(list.map((r) => r.outstanding)) };
  });
  return { asOf, rows, buckets, totals: { loans: rows.length, arrears: sum(rows.map((r) => r.arrears)), arrearsPrincipal: sum(rows.map((r) => r.arrearsPrincipal)), arrearsPenalty: 0 } };
}
