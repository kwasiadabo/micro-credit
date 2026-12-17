/**
 * Signed-in sessions. Each sign-in starts a UserSession; its random id travels in the token, so one session (one
 * device) can be ended without signing the person out everywhere. A session left unused for the idle timeout
 * (compliance settings, 15 minutes by default) ends by itself.
 *
 * "Unused" means the person did nothing: the web app sends X-Idle-Ms, the time since the last key press, click or
 * touch, with every request, so screens that refresh themselves do not keep an abandoned session open.
 */
import crypto from 'node:crypto';
import { Op } from 'sequelize';
import { DEFAULT_COMPLIANCE_SETTINGS } from '@mc/shared';
import { UserSession } from '../models/index.js';
import { requestOrigin } from './device.js';

const TOUCH_MS = 30_000; // record activity at most this often
let cached = null;

/** The idle timeout in minutes (0 = none), cached briefly: it is read on every request. */
export async function idleMinutes() {
  if (cached && cached.until > Date.now()) return cached.value;
  const { complianceSettings } = await import('../modules/compliance/settings.js');
  const value = Number((await complianceSettings()).idleTimeoutMinutes ?? DEFAULT_COMPLIANCE_SETTINGS.idleTimeoutMinutes) || 0;
  cached = { value, until: Date.now() + 30_000 };
  return value;
}
export const forgetIdleSetting = () => { cached = null; };

export async function startSession(user, req) {
  const { device, userAgent } = requestOrigin(req);
  return UserSession.create({ sid: crypto.randomUUID(), userId: user.id, sv: user.sessionVersion ?? 0, device, userAgent, ip: req.ip ?? null, lastSeenAt: new Date() });
}

/** When the person last did something, from the X-Idle-Ms header (never in the future, never before `floor`). */
function activityAt(req, now) {
  const idle = Number(req.headers['x-idle-ms']);
  return Number.isFinite(idle) && idle > 0 ? new Date(now.getTime() - Math.min(idle, 7 * 86_400_000)) : now;
}

/**
 * Check the session behind a request. Returns `{ session }` or `{ problem, code }` when it has ended: signed out,
 * revoked, replaced by a sign-out everywhere, or idle too long (then it is ended here).
 */
export async function checkSession(sid, user, req) {
  const s = sid ? await UserSession.findOne({ where: { sid } }) : null;
  if (!s || s.userId !== user.id) return { problem: 'Your session has expired. Please sign in again.', code: 'SESSION_ENDED' };
  if (s.endedAt) return { problem: s.endedReason === 'IDLE' ? 'You were signed out after a period of inactivity. Please sign in again.' : 'This session was ended. Please sign in again.', code: s.endedReason === 'IDLE' ? 'SESSION_IDLE' : 'SESSION_ENDED' };
  if (s.sv !== user.sessionVersion) {
    await s.update({ endedAt: new Date(), endedReason: 'SIGNED_OUT_ALL' });
    return { problem: 'You have been signed out. Please sign in again.', code: 'SESSION_ENDED' };
  }
  const now = new Date();
  const minutes = await idleMinutes();
  if (minutes > 0 && now - s.lastSeenAt > minutes * 60_000) {
    await s.update({ endedAt: now, endedReason: 'IDLE' });
    return { problem: 'You were signed out after a period of inactivity. Please sign in again.', code: 'SESSION_IDLE' };
  }
  const active = activityAt(req, now);
  if (active - s.lastSeenAt > TOUCH_MS) await UserSession.update({ lastSeenAt: active }, { where: { id: s.id, endedAt: null } });
  return { session: s };
}

/** End sessions: one (`id`), or all of a user's still open. */
export async function endSessions({ userId, id, reason, by = null }) {
  const [n] = await UserSession.update({ endedAt: new Date(), endedReason: reason, endedBy: by }, { where: { userId, endedAt: null, ...(id && { id }) } });
  return n;
}

/** A user's open sessions (idle ones past the timeout are shown as ended). */
export async function openSessions(userId, sessionVersion, currentId = null) {
  const minutes = await idleMinutes();
  const rows = await UserSession.findAll({
    where: { userId, endedAt: null, sv: sessionVersion, ...(minutes > 0 && { lastSeenAt: { [Op.gt]: new Date(Date.now() - minutes * 60_000) } }) },
    attributes: ['id', 'device', 'userAgent', 'ip', 'createdAt', 'lastSeenAt'],
    order: [['lastSeenAt', 'DESC']],
  });
  return rows.map((r) => ({ ...r.get({ plain: true }), current: r.id === currentId }));
}
