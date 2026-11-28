/**
 * Instalment state as stored on LoanSchedule rows (all amounts in minor units):
 * { instalmentNo, dueDate, principalDue, interestDue, chargesDue, penaltyDue,
 *   principalPaid, interestPaid, chargesPaid, penaltyPaid }
 */

export const COMPONENTS = ['PENALTY', 'CHARGES', 'INTEREST', 'PRINCIPAL'];
export const DEFAULT_ALLOCATION_ORDER = ['PENALTY', 'CHARGES', 'INTEREST', 'PRINCIPAL'];

const FIELDS = {
  PRINCIPAL: ['principalDue', 'principalPaid'],
  INTEREST: ['interestDue', 'interestPaid'],
  CHARGES: ['chargesDue', 'chargesPaid'],
  PENALTY: ['penaltyDue', 'penaltyPaid'],
};

export function componentOutstanding(inst, component) {
  const [due, paid] = FIELDS[component];
  return Math.max(0, (inst[due] ?? 0) - (inst[paid] ?? 0));
}

export function instalmentOutstanding(inst) {
  return COMPONENTS.reduce((t, c) => t + componentOutstanding(inst, c), 0);
}

export function validateOrder(order) {
  if (!Array.isArray(order) || order.length !== 4 || COMPONENTS.some((c) => !order.includes(c))) {
    throw new RangeError(`Allocation order must contain each of ${COMPONENTS.join(', ')} exactly once`);
  }
  return order;
}

/**
 * Allocate a payment across instalments, oldest instalment first; inside each instalment the
 * components are paid in `order`. Money beyond the current dues flows on to future instalments
 * (prepayment). Anything left once the loan is fully paid is returned as `unallocated`.
 *
 * Pure: returns new instalment objects, never mutates the input.
 */
export function allocatePayment(amount, instalments, order = DEFAULT_ALLOCATION_ORDER) {
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new RangeError('Payment amount must be a positive amount');
  validateOrder(order);
  let remaining = amount;
  const allocations = [];
  const updated = [...instalments]
    .map((i) => ({ ...i }))
    .sort((a, b) => (a.dueDate === b.dueDate ? a.instalmentNo - b.instalmentNo : a.dueDate < b.dueDate ? -1 : 1));

  for (const inst of updated) {
    if (remaining === 0) break;
    for (const component of order) {
      if (remaining === 0) break;
      const owed = componentOutstanding(inst, component);
      if (owed === 0) continue;
      const pay = Math.min(owed, remaining);
      inst[FIELDS[component][1]] = (inst[FIELDS[component][1]] ?? 0) + pay;
      remaining -= pay;
      allocations.push({ instalmentNo: inst.instalmentNo, component, amount: pay });
    }
  }

  return { allocations, instalments: updated, unallocated: remaining, totals: totalsByComponent(allocations) };
}

export function totalsByComponent(allocations) {
  const t = { PRINCIPAL: 0, INTEREST: 0, CHARGES: 0, PENALTY: 0 };
  for (const a of allocations) t[a.component] += a.amount;
  return t;
}

/** Status of one instalment as of a date. */
export function instalmentStatus(inst, asOf) {
  const outstanding = instalmentOutstanding(inst);
  if (outstanding === 0) return 'PAID';
  if (inst.dueDate < asOf) return 'OVERDUE';
  const paid = (inst.principalPaid ?? 0) + (inst.interestPaid ?? 0) + (inst.chargesPaid ?? 0) + (inst.penaltyPaid ?? 0);
  return paid > 0 ? 'PARTIAL' : 'PENDING';
}
