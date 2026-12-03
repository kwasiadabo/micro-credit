/** Operations settings (SMS, approval limits, settlement, commission): saved values over the defaults. */
import { DEFAULT_OPS_SETTINGS } from '@mc/shared';
import { forbidden, conflict } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { bookSettings } from '../accounting/gl.service.js';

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
  await s.update({ opsSettings: next });
  await audit(req, 'ops.settings', 'Setting', 1, patch);
  return next;
}

const ghs = (m) => `GH₵${(m / 100).toLocaleString('en-GH', { minimumFractionDigits: 2 })}`;

/**
 * Amount-based approval. Returns { complete, approvals }: `complete` false means this was the first of the
 * two approvals a committee loan needs. Throws when the amount is above the approver's own limit.
 */
export async function recordApproval(user, amount, approvals = [], transaction, notes) {
  const { approvals: rules } = await opsSettings(transaction);
  // Every role that approves loans needs a limit (blank in the settings = no limit); a role without one can't approve.
  if (!Object.hasOwn(rules.limits ?? {}, user.role)) throw forbidden(`No approval limit is set for the ${user.roleName ?? user.role} role. An administrator sets it under Operations settings → Approval limits.`);
  const limit = rules.limits[user.role];
  if (limit != null && amount > limit) throw forbidden(`Loans above ${ghs(limit)} need approval by head office (your limit as ${(user.roleName ?? user.role.replace('_', ' ')).toLowerCase()})`);
  const list = [...(approvals ?? [])];
  if (list.some((a) => a.userId === user.id)) throw conflict('You have already approved this loan; a second, different approver is needed', 'ALREADY_APPROVED');
  list.push({ userId: user.id, name: user.name ?? null, role: user.role, at: new Date().toISOString(), notes: notes ?? null });
  const needed = rules.committeeFrom != null && amount >= rules.committeeFrom ? 2 : 1;
  return { complete: list.length >= needed, approvals: list, needed };
}
