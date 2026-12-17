import { Op } from 'sequelize';
import { AGEING_BUCKETS, ageingBucket, loanPosition, PAR_BUCKETS, sum } from '@mc/shared';
import { today } from '../../lib/time.js';
import { scopeWhere } from '../../middleware/auth.js';
import { LOAN_CUSTOMER_FIELDS, wordsWhere } from '../../lib/search.js';
import { Branch, CreditProduct, Customer, Guarantor, Loan, LoanSchedule, Repayment, User } from '../../models/index.js';
import { toEngine } from '../loans/loans.service.js';

const BUCKET_LABEL = Object.fromEntries([...PAR_BUCKETS, ...AGEING_BUCKETS].map((b) => [b.key, b.label]));

/** How many running loans in the user's reach are in arrears now (same rule as the list), for the menu badge. */
export async function arrearsCount(user, asOf = today()) {
  const rows = await LoanSchedule.findAll({
    attributes: ['loanId'],
    where: { dueDate: { [Op.lt]: asOf }, status: { [Op.ne]: 'PAID' } },
    include: [{ model: Loan, as: 'loan', attributes: [], where: { status: 'ACTIVE', ...scopeWhere(user) }, required: true }],
    group: ['loanId'],
    raw: true,
  });
  return rows.length;
}

/**
 * Every active loan with at least one instalment past its due date and not fully paid, as of `asOf`
 * (default today). Computed live from the schedule, so it is current even before end of day runs.
 * Filters: branchId, officerId, productId, minDpd, maxDpd, bucket (PAR_1_30 | PAR_31_60 | PAR_61_90 | PAR_91_180 | PAR_180_PLUS,
 * or PAR_90_PLUS for both of the last two).
 */
export async function arrearsList(user, f = {}) {
  const asOf = f.asOf ?? today();
  const where = { status: 'ACTIVE', ...scopeWhere(user) };
  if (f.branchId && !where.branchId) where.branchId = f.branchId;
  if (f.officerId && !where.officerId) where.officerId = f.officerId;
  if (f.productId) where.productId = f.productId;

  // Only loans with an unpaid instalment already due.
  const overdue = await LoanSchedule.findAll({
    attributes: ['loanId'],
    where: { dueDate: { [Op.lt]: asOf }, status: { [Op.ne]: 'PAID' } },
    include: [{ model: Loan, as: 'loan', attributes: [], where, required: true }],
    group: ['loanId'],
    raw: true,
  });
  const ids = overdue.map((o) => o.loanId);
  if (!ids.length) return summarise([], asOf);

  // The report's search box: customer name, number, phone or loan number.
  const words = wordsWhere(f.q, LOAN_CUSTOMER_FIELDS);
  const loans = await Loan.findAll({
    where: { id: ids, ...(words ?? {}) },
    subQuery: false,
    include: [
      { model: Customer, as: 'customer', attributes: ['id', 'customerNo', 'firstName', 'lastName', 'phone', 'altPhone', 'businessName', 'businessAddress', 'address', 'city'] },
      { model: CreditProduct, as: 'product', attributes: ['id', 'code', 'name'] },
      { model: Branch, as: 'branch', attributes: ['id', 'name'] },
      { model: User, as: 'officer', attributes: ['id', 'name'] },
      { model: Guarantor, as: 'guarantor', attributes: ['name', 'phone'] },
      { model: LoanSchedule, as: 'schedule' },
    ],
  });
  const lastPayments = await Repayment.findAll({ where: { loanId: ids, reversed: false }, attributes: ['loanId', 'paymentDate', 'amount', 'id'], order: [['paymentDate', 'DESC'], ['id', 'DESC']], raw: true });
  const lastBy = new Map();
  for (const p of lastPayments) if (!lastBy.has(p.loanId)) lastBy.set(p.loanId, p);

  let rows = loans.map((l) => {
    const pos = loanPosition(l.schedule.map(toEngine), asOf);
    const last = lastBy.get(l.id);
    const c = l.customer;
    return {
      loanId: l.id,
      loanNo: l.loanNo,
      customerId: c.id,
      customerNo: c.customerNo,
      customer: [c.firstName, c.lastName].filter(Boolean).join(' '),
      phone: [c.phone, c.altPhone].filter(Boolean).join(' / '),
      location: c.businessAddress || c.address || c.city || '',
      guarantor: l.guarantor ? `${l.guarantor.name} ${l.guarantor.phone}` : '',
      branch: l.branch?.name,
      officerId: l.officerId,
      officer: l.officer?.name ?? 'Unassigned',
      product: l.product?.code,
      frequency: l.frequency,
      disbursed: l.disbursementDate,
      principal: l.principal,
      missed: pos.overdueInstalments,
      oldestDue: pos.oldestArrearsDate,
      daysPastDue: pos.daysPastDue,
      bucket: ageingBucket(pos.daysPastDue), // collections ageing: over 90 days split into 91–180 and over 180
      parBucket: pos.parBucket,
      bucketLabel: BUCKET_LABEL[ageingBucket(pos.daysPastDue)],
      arrearsPrincipal: pos.arrears.principal,
      arrearsInterest: pos.arrears.interest,
      arrearsCharges: pos.arrears.charges,
      arrearsPenalty: pos.arrears.penalty,
      arrears: pos.arrears.total,
      outstanding: pos.outstanding.total,
      lastPaidDate: last?.paymentDate ?? null,
      lastPaidAmount: last ? Number(last.amount) : null,
      isDefaulted: l.isDefaulted,
    };
  });
  rows = rows.filter(
    (r) =>
      r.arrears > 0 &&
      (f.minDpd == null || r.daysPastDue >= f.minDpd) &&
      (f.maxDpd == null || r.daysPastDue <= f.maxDpd) &&
      (!f.bucket || r.bucket === f.bucket || r.parBucket === f.bucket),
  );
  rows.sort((a, b) => b.daysPastDue - a.daysPastDue || b.arrears - a.arrears);
  return summarise(rows, asOf);
}

function summarise(rows, asOf) {
  const buckets = AGEING_BUCKETS.map((b) => {
    const list = rows.filter((r) => r.bucket === b.key);
    return { key: b.key, label: b.label, loans: list.length, arrears: sum(list.map((r) => r.arrears)), outstanding: sum(list.map((r) => r.outstanding)) };
  });
  return {
    asOf,
    rows,
    buckets,
    totals: {
      loans: rows.length,
      customers: new Set(rows.map((r) => r.customerId)).size,
      arrears: sum(rows.map((r) => r.arrears)),
      arrearsPrincipal: sum(rows.map((r) => r.arrearsPrincipal)),
      arrearsInterest: sum(rows.map((r) => r.arrearsInterest)),
      arrearsCharges: sum(rows.map((r) => r.arrearsCharges)),
      arrearsPenalty: sum(rows.map((r) => r.arrearsPenalty)),
      outstanding: sum(rows.map((r) => r.outstanding)),
    },
  };
}
