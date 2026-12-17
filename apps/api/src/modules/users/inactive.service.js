/**
 * Accounts nobody uses are a way in: staff accounts not signed into for the inactivity period (compliance settings,
 * 90 days by default) are switched off at end of day. Administrators are only flagged in the access review, so the
 * company is never left without one. A switched-off account is turned back on by an administrator.
 */
import { Op } from 'sequelize';
import { AuditLog, User } from '../../models/index.js';
import { complianceSettings } from '../compliance/settings.js';
import { endSessions } from '../../lib/sessions.js';

/** Users whose last sign-in (or, never signed in, their creation) is older than `days`. */
export function staleWhere(days, now = new Date()) {
  const before = new Date(now.getTime() - days * 86_400_000);
  return { [Op.or]: [{ lastLoginAt: { [Op.lt]: before } }, { lastLoginAt: null, createdAt: { [Op.lt]: before } }] };
}

export async function disableInactiveUsers({ now = new Date() } = {}) {
  const days = Number((await complianceSettings()).inactiveDisableDays) || 0;
  if (!days) return [];
  const users = await User.findAll({ where: { active: true, role: { [Op.ne]: 'ADMIN' }, ...staleWhere(days, now) }, attributes: ['id', 'name', 'email', 'lastLoginAt'] });
  for (const u of users) {
    await User.update({ active: false, deactivatedAt: now, deactivatedReason: 'INACTIVE' }, { where: { id: u.id } });
    await User.increment('sessionVersion', { where: { id: u.id } });
    await endSessions({ userId: u.id, reason: 'REVOKED' });
    await AuditLog.create({ userId: null, action: 'user.auto_disable', entityType: 'User', entityId: String(u.id), details: { days, lastLoginAt: u.lastLoginAt } });
  }
  return users.map((u) => u.id);
}
