import { GroupLoan, Loan } from '../../models/index.js';

/**
 * A group loan's status follows its member loans:
 *   any PENDING → PENDING; any APPROVED → APPROVED; any ACTIVE → ACTIVE;
 *   all REJECTED → REJECTED; otherwise finished: CLOSED (or WRITTEN_OFF if no member repaid in full).
 */
export function groupStatusFrom(statuses) {
  const has = (s) => statuses.includes(s);
  if (!statuses.length) return 'REJECTED';
  if (has('PENDING')) return 'PENDING';
  if (has('APPROVED')) return 'APPROVED';
  if (has('ACTIVE')) return 'ACTIVE';
  if (statuses.every((s) => s === 'REJECTED')) return 'REJECTED';
  return has('CLOSED') ? 'CLOSED' : 'WRITTEN_OFF';
}

export async function syncGroupLoanStatus(groupLoanId, transaction) {
  const loans = await Loan.findAll({ where: { groupLoanId }, attributes: ['status'], transaction });
  const status = groupStatusFrom(loans.map((l) => l.status));
  await GroupLoan.update({ status }, { where: { id: groupLoanId }, transaction });
  return status;
}
