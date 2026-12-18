/** Operations settings (SMS, approval limits, settlement, commission): saved values over the defaults. */
import { DEFAULT_OPS_SETTINGS, companyWide } from '@mc/shared';
import { forbidden, conflict } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { bookSettings } from '../accounting/gl.service.js';
import { today } from '../../lib/time.js';

const merge = (base, over) => {
  if (!over || typeof over !== 'object' || Array.isArray(over)) return over ?? base;
  const out = { ...base };
  for (const [k, v] of Object.entries(over)) out[k] = base && typeof base[k] === 'object' && base[k] !== null && !Array.isArray(base[k]) ? merge(base[k], v) : v;
  return out;
};

export async function opsSettings(transaction) {
  const s = await bookSettings(transaction);
  return merge(structuredClone(DEFAULT_OPS_SETTINGS), s.opsSettings ?? {});
}

export async function updateOpsSettings(req, patch) {
  const s = await bookSettings();
  const next = merge(await opsSettings(), patch);
  // Per-product and per-branch ceilings are replaced as a whole, so one can be removed.
  for (const k of ['productLimits', 'branchLimits']) if (patch?.approvals?.[k]) next.approvals[k] = patch.approvals[k];
  // Days count towards the collection block only from when it was switched on, so switching it on doesn't stop
  // every officer at once over old days nobody took an account for.
  if (patch?.collections && Object.hasOwn(patch.collections, 'blockAfterDays')) {
    const was = (await opsSettings()).collections;
    if (next.collections.blockAfterDays == null) next.collections.blockSince = null;
    else if (was.blockAfterDays == null || !was.blockSince) next.collections.blockSince = today();
    else next.collections.blockSince = was.blockSince;
  }
  await s.update({ opsSettings: next });
  await audit(req, 'ops.settings', 'Setting', 1, patch);
  return next;
}

const ghs = (m) => `GH₵${(m / 100).toLocaleString('en-GH', { minimumFractionDigits: 2 })}`;

/**
 * Amount-based approval. Returns { complete, approvals }: `complete` false means this was the first of the
 * two approvals a committee loan needs. Throws when the amount is above the approver's own limit, or (for an
 * approver outside head office) above the ceiling set for the loan's product or branch.
 */
export async function recordApproval(user, amount, approvals = [], transaction, notes, { productId, branchId } = {}) {
  const { approvals: rules } = await opsSettings(transaction);
  // Every role that approves loans needs a limit (blank in the settings = no limit); a role without one can't approve.
  if (!Object.hasOwn(rules.limits ?? {}, user.role)) throw forbidden(`No approval limit is set for the ${user.roleName ?? user.role} role. An administrator sets it under Operations settings → Approval limits.`);
  const limit = rules.limits[user.role];
  if (limit != null && amount > limit) throw forbidden(`Loans above ${ghs(limit)} need approval by head office (your limit as ${(user.roleName ?? user.role.replace('_', ' ')).toLowerCase()})`);
  if (!companyWide(user)) {
    const productLimit = productId != null ? rules.productLimits?.[productId] : null;
    if (productLimit != null && amount > productLimit) throw forbidden(`Loans of this product above ${ghs(productLimit)} need approval by head office`);
    const branchLimit = branchId != null ? rules.branchLimits?.[branchId] : null;
    if (branchLimit != null && amount > branchLimit) throw forbidden(`Loans in this branch above ${ghs(branchLimit)} need approval by head office`);
  }
  const list = [...(approvals ?? [])];
  if (list.some((a) => a.userId === user.id)) throw conflict('You have already approved this loan; a second, different approver is needed', 'ALREADY_APPROVED');
  list.push({ userId: user.id, name: user.name ?? null, role: user.role, at: new Date().toISOString(), notes: notes ?? null });
  const needed = rules.committeeFrom != null && amount >= rules.committeeFrom ? 2 : 1;
  return { complete: list.length >= needed, approvals: list, needed };
}

/** Operations settings → approverCannotDisburse: whoever approved the loan (alone or on the committee) may not pay it out. */
export async function assertNotApprover(user, loan, transaction) {
  const { approvals: rules } = await opsSettings(transaction);
  if (!rules.approverCannotDisburse) return;
  if (loan.approvedBy === user.id || (loan.approvals ?? []).some((a) => a.userId === user.id)) {
    throw forbidden('You approved this loan, so someone else must pay it out (Operations settings)');
  }
}

/** Operations settings → restructureHeadOfficeFrom: large restructures are done by head office only. */
export async function assertRestructureAllowed(user, principalLeft, transaction) {
  const { approvals: rules } = await opsSettings(transaction);
  const from = rules.restructureHeadOfficeFrom;
  if (from != null && principalLeft >= from && !companyWide(user)) {
    throw forbidden(`Restructuring a loan with ${ghs(from)} or more principal left is done by head office`);
  }
}
