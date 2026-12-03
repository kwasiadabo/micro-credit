import { companyWide } from '@mc/shared';
/**
 * Arrears follow-up: every call, visit, message or promise to pay on a loan in arrears is logged, with the
 * next action date. Promises are checked each end of day: KEPT when the customer paid at least the promised
 * amount between the promise and its date, BROKEN otherwise. Managers assign loans to recovery staff.
 */
import { Op, fn, col } from 'sequelize';
import { badRequest, forbidden } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { today } from '../../lib/time.js';
import { assertInScope, scopeWhere } from '../../middleware/auth.js';
import { roleCodesWith, withRole } from '../../lib/roles.js';
import { sequelize, CollectionAction, Customer, Loan, Repayment, User } from '../../models/index.js';

export const ACTION_TYPES = ['CALL', 'VISIT', 'SMS', 'LETTER', 'NOTE', 'PROMISE'];
export const OUTCOMES = ['REACHED', 'NO_ANSWER', 'SWITCHED_OFF', 'WRONG_NUMBER', 'PROMISED', 'PAID', 'REFUSED', 'NOT_FOUND', 'TRAVELLED', 'DECEASED', 'OTHER'];

export async function logAction(req, loanId, input, { transaction } = {}) {
  const loan = await Loan.findByPk(loanId, { transaction });
  if (!loan) throw badRequest('Loan not found');
  // Recovery staff assigned to the loan may log on it even outside their own portfolio.
  if (loan.recoveryOfficerId !== req.user.id) assertInScope(req.user, loan);
  if (input.clientRef) {
    const dup = await CollectionAction.findOne({ where: { clientRef: input.clientRef }, transaction });
    if (dup) return dup; // already synced from the field app
  }
  const promise = input.type === 'PROMISE' || input.outcome === 'PROMISED';
  if (promise && (!input.promiseDate || !input.promiseAmount)) throw badRequest('A promise to pay needs the date and the amount');
  if (promise && input.promiseDate < today()) throw badRequest('The promise date cannot be in the past');
  const a = await CollectionAction.create(
    {
      loanId: loan.id, branchId: loan.branchId, type: input.type, outcome: input.outcome ?? (promise ? 'PROMISED' : null), note: input.note ?? null,
      promiseDate: promise ? input.promiseDate : null, promiseAmount: promise ? input.promiseAmount : null, promiseStatus: promise ? 'OPEN' : null,
      nextActionDate: input.nextActionDate ?? (promise ? input.promiseDate : null), latitude: input.latitude ?? null, longitude: input.longitude ?? null, clientRef: input.clientRef ?? null, createdBy: req.user.id,
    },
    { transaction },
  );
  await audit(req, 'followup.log', 'Loan', loan.id, { type: a.type, outcome: a.outcome }, transaction);
  return a;
}

/** End of day: settle promises whose date has passed. */
export async function checkPromises(asOf = today()) {
  const open = await CollectionAction.findAll({ where: { promiseStatus: 'OPEN', promiseDate: { [Op.lt]: asOf } } });
  let kept = 0;
  let broken = 0;
  for (const p of open) {
    const from = p.createdAt.toISOString().slice(0, 10);
    const paid = (await Repayment.sum('amount', { where: { loanId: p.loanId, reversed: false, isRecovery: false, paymentDate: { [Op.gte]: from, [Op.lte]: p.promiseDate } } })) || 0;
    const ok = paid >= p.promiseAmount;
    await p.update({ promiseStatus: ok ? 'KEPT' : 'BROKEN' });
    if (ok) kept += 1; else broken += 1;
  }
  return { kept, broken };
}

/**
 * The follow-up queue: active loans in arrears in the user's scope (or assigned to them), with the last
 * action, the next action date and any open promise. `due`: today = next action due today or earlier,
 * none = never followed up.
 */
export async function followupQueue(user, { due, mine, branchId, officerId, minDpd = 1 }) {
  const where = { status: 'ACTIVE', daysPastDue: { [Op.gte]: minDpd } };
  const scope = scopeWhere(user);
  if (mine) where.recoveryOfficerId = user.id;
  else if (scope.officerId) where[Op.or] = [{ officerId: user.id }, { recoveryOfficerId: user.id }]; // officer: own loans + assigned
  else {
    Object.assign(where, scope);
    if (branchId && !where.branchId) where.branchId = branchId;
    if (officerId) where.officerId = officerId;
  }
  const loans = await Loan.findAll({
    where,
    attributes: ['id', 'loanNo', 'customerId', 'branchId', 'officerId', 'recoveryOfficerId', 'arrearsAmount', 'daysPastDue', 'totalOutstanding', 'nextDueDate', 'lastRepaymentDate', 'isDefaulted'],
    include: [
      { model: Customer, as: 'customer', attributes: ['id', 'customerNo', 'firstName', 'lastName', 'phone', 'address', 'city', 'businessAddress'] },
      { model: User, as: 'officer', attributes: ['id', 'name'] },
      { model: User, as: 'recoveryOfficer', attributes: ['id', 'name'] },
    ],
    order: [['daysPastDue', 'DESC']],
    limit: 1000,
  });
  const ids = loans.map((l) => l.id);
  const last = ids.length
    ? await CollectionAction.findAll({ where: { id: { [Op.in]: sequelize.literal(`(SELECT MAX(id) FROM [CollectionActions] WHERE loanId IN (${ids.map(Number).join(',')}) GROUP BY loanId)`) } } })
    : [];
  const byLoan = new Map(last.map((a) => [a.loanId, a]));
  const promises = ids.length ? await CollectionAction.findAll({ where: { loanId: ids, promiseStatus: 'OPEN' } }) : [];
  const promiseBy = new Map(promises.map((p) => [p.loanId, p]));
  const counts = ids.length ? new Map((await CollectionAction.findAll({ attributes: ['loanId', [fn('COUNT', col('id')), 'n']], where: { loanId: ids }, group: ['loanId'], raw: true })).map((r) => [r.loanId, Number(r.n)])) : new Map();
  const t = today();
  return loans
    .map((l) => {
      const a = byLoan.get(l.id);
      return { ...l.get({ plain: true }), lastAction: a ? { type: a.type, outcome: a.outcome, note: a.note, at: a.createdAt } : null, nextActionDate: a?.nextActionDate ?? null, promise: promiseBy.get(l.id) ?? null, actions: counts.get(l.id) ?? 0 };
    })
    .filter((r) => (due === 'today' ? !r.nextActionDate || r.nextActionDate <= t : due === 'none' ? !r.actions : true))
    .sort((a, b) => (a.nextActionDate ?? '0000') .localeCompare(b.nextActionDate ?? '0000') || b.daysPastDue - a.daysPastDue);
}

export async function assignRecovery(req, loanId, { userId }) {
  const loan = await Loan.findByPk(loanId);
  if (!loan) throw badRequest('Loan not found');
  assertInScope(req.user, loan);
  if (userId) {
    const u = await User.findByPk(userId);
    if (!u || !u.active || !(await roleCodesWith('followup.log')).includes(u.role) || companyWide(await withRole(u.get({ plain: true })))) throw badRequest('Choose an active member of staff');
    if (!companyWide(req.user) && u.branchId !== loan.branchId) throw forbidden('Choose someone from the loan\'s branch');
  }
  await loan.update({ recoveryOfficerId: userId ?? null });
  await audit(req, 'followup.assign', 'Loan', loan.id, { userId });
  return loan;
}
