import { Op } from 'sequelize';
import { daysBetween, instalmentOutstanding, sum } from '@mc/shared';
import { today } from '../../lib/time.js';
import { scopeWhere } from '../../middleware/auth.js';
import {
  Branch, CreditProduct, Customer, Loan, LoanSchedule, Repayment, RepaymentAllocation, User,
} from '../../models/index.js';
import { toEngine } from '../loans/loans.service.js';

const name = (c) => [c.firstName, c.lastName].filter(Boolean).join(' ');

/**
 * Daily collection sheet for a business date (default today).
 *
 * The position is rebuilt "as at the start of the day": current outstanding on each instalment plus
 * everything allocated to it by repayments dated on/after that day. So for today the sheet still shows
 * the full amount expected after customers start paying, and for a past date it shows what was
 * expected then. Penalties accrued after that date are included (they cannot be unwound).
 *
 * Per loan: dueToday (instalments falling due that day), arrears (earlier instalments still unpaid),
 * toCollect = dueToday + arrears, collected (repayments dated that day), remaining = toCollect - collected.
 */
export async function collectionSheet(user, { date = today(), branchId, officerId, productId } = {}) {
  const where = { status: { [Op.in]: ['ACTIVE', 'CLOSED'] }, disbursementDate: { [Op.lte]: date }, ...scopeWhere(user) };
  if (branchId && !where.branchId) where.branchId = branchId;
  if (officerId && !where.officerId) where.officerId = officerId;
  if (productId) where.productId = productId;

  const loans = await Loan.findAll({
    where,
    include: [
      { model: Customer, as: 'customer', attributes: ['id', 'customerNo', 'firstName', 'lastName', 'phone', 'altPhone', 'businessName', 'businessAddress', 'address', 'city'] },
      { model: CreditProduct, as: 'product', attributes: ['id', 'code', 'name'] },
      { model: Branch, as: 'branch', attributes: ['id', 'name'] },
      { model: User, as: 'officer', attributes: ['id', 'name'] },
      { model: LoanSchedule, as: 'schedule', where: { dueDate: { [Op.lte]: date } }, required: false },
    ],
  });
  if (!loans.length) return emptySheet(date);
  const loanIds = loans.map((l) => l.id);

  // Money allocated on/after `date` is added back to rebuild the start-of-day position.
  const allocations = await RepaymentAllocation.findAll({
    attributes: ['scheduleId', 'amount'],
    include: [{ model: Repayment, as: 'repayment', attributes: [], required: true, where: { loanId: loanIds, reversed: false, paymentDate: { [Op.gte]: date } } }],
    raw: true,
  });
  const addBack = new Map();
  for (const a of allocations) addBack.set(a.scheduleId, (addBack.get(a.scheduleId) ?? 0) + Number(a.amount));

  const payments = await Repayment.findAll({ where: { loanId: loanIds, reversed: false, paymentDate: date }, attributes: ['loanId', 'amount'], raw: true });
  const collectedBy = new Map();
  for (const p of payments) collectedBy.set(p.loanId, (collectedBy.get(p.loanId) ?? 0) + Number(p.amount));

  const rows = [];
  for (const l of loans) {
    let dueToday = 0;
    let arrears = 0;
    let oldest = null;
    let instalmentNo = null;
    for (const s of l.schedule ?? []) {
      const owed = instalmentOutstanding(toEngine(s)) + (addBack.get(s.id) ?? 0);
      if (owed <= 0) continue;
      if (s.dueDate === date) {
        dueToday += owed;
        instalmentNo = s.instalmentNo;
      } else {
        arrears += owed;
        if (!oldest || s.dueDate < oldest) oldest = s.dueDate;
      }
    }
    const collected = collectedBy.get(l.id) ?? 0;
    const toCollect = dueToday + arrears;
    if (toCollect === 0 && collected === 0) continue;
    rows.push({
      loanId: l.id,
      loanNo: l.loanNo,
      customerId: l.customer.id,
      customerNo: l.customer.customerNo,
      customer: name(l.customer),
      phone: [l.customer.phone, l.customer.altPhone].filter(Boolean).join(' / '),
      location: l.customer.businessAddress || l.customer.address || l.customer.city || '',
      business: l.customer.businessName ?? '',
      branch: l.branch?.name,
      officerId: l.officerId,
      officer: l.officer?.name ?? 'Unassigned',
      product: l.product?.code,
      frequency: l.frequency,
      instalmentNo,
      dueToday,
      arrears,
      daysPastDue: oldest ? daysBetween(oldest, date) : 0,
      toCollect,
      collected,
      remaining: Math.max(0, toCollect - collected),
    });
  }
  rows.sort((a, b) => a.officer.localeCompare(b.officer) || b.daysPastDue - a.daysPastDue || a.customer.localeCompare(b.customer));

  const totals = summarise(rows);
  const byOfficer = new Map();
  for (const r of rows) {
    if (!byOfficer.has(r.officer)) byOfficer.set(r.officer, []);
    byOfficer.get(r.officer).push(r);
  }
  return {
    date,
    rows,
    totals,
    officers: [...byOfficer].map(([officer, list]) => ({ officer, ...summarise(list) })),
  };
}

function summarise(rows) {
  const t = {
    customers: new Set(rows.filter((r) => r.toCollect > 0).map((r) => r.customerId)).size, // people who owe that day
    loans: rows.length,
    dueToday: sum(rows.map((r) => r.dueToday)),
    arrears: sum(rows.map((r) => r.arrears)),
    toCollect: sum(rows.map((r) => r.toCollect)),
    collected: sum(rows.map((r) => r.collected)),
    remaining: sum(rows.map((r) => r.remaining)),
    paidInFull: rows.filter((r) => r.toCollect > 0 && r.remaining === 0).length,
  };
  // Rate counts only money against what was due (early payments on loans with nothing due don't inflate it).
  const againstDue = sum(rows.map((r) => Math.min(r.collected, r.toCollect)));
  t.collectionRate = t.toCollect > 0 ? Math.round((againstDue / t.toCollect) * 10000) / 100 : 0;
  return t;
}

const emptySheet = (date) => ({ date, rows: [], totals: summarise([]), officers: [] });
