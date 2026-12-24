import { Router } from 'express';
import argon2 from 'argon2';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { QueryTypes } from 'sequelize';
import { passwordProblem } from '@mc/shared';
import env from '../../config/env.js';
import { authenticate, readMfaTicket, signMfaTicket, signToken } from '../../middleware/auth.js';
import { complianceSettings } from '../compliance/settings.js';
import { withRole } from '../../lib/roles.js';
import { matchRecoveryCode, newRecoveryCodes, newSecret, openSecret, otpauthUrl, sealSecret, verifyCode } from '../../lib/totp.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler, ok } from '../../lib/response.js';
import { AppError, badRequest, forbidden, notFound, unauthorized } from '../../lib/errors.js';
import { idParam } from '../../lib/schemas.js';
import { endSessions, openSessions } from '../../lib/sessions.js';
import { audit } from '../../lib/audit.js';
import { Branch, User } from '../../models/index.js';
import { NOT_EMPLOYED, mayUseApp } from '../../lib/employment.js';

const router = Router();

// Per-IP brake on credential stuffing; successful sign-ins don't count.
const limiter = rateLimit({ windowMs: 15 * 60_000, limit: env.isTest ? 10_000 : env.RATE_LIMIT_AUTH, skipSuccessfulRequests: true, standardHeaders: true, legacyHeaders: false });

/** Per-account lockout: 5 wrong passwords lock the account for 15 minutes (admins can unlock). */
export const MAX_FAILED_LOGINS = 5;
export const LOCK_MINUTES = 15;
const LOCKED_MESSAGE = `Too many failed sign-in attempts. Try again in ${LOCK_MINUTES} minutes or ask an administrator to unlock your account.`;
const locked = () => new AppError(429, 'ACCOUNT_LOCKED', LOCKED_MESSAGE);

// Unknown usernames get the same lockout behaviour (in memory) so responses never reveal which accounts exist.
const unknownFailures = new Map(); // username -> { count, until }

// A real Argon2id hash to verify against when the user doesn't exist, so timing matches a real check.
const DUMMY_HASH = await argon2.hash('timing-equaliser-not-a-real-password');

/**
 * One failed password, counted in a single statement: sign-ins sent at the same moment can't each read the old count
 * and slip past the limit. Returns the attempt number and whether this one locked the account.
 */
async function recordFailure(userId) {
  const [row] = await User.sequelize.query(
    `UPDATE ${User.sequelize.getQueryInterface().queryGenerator.quoteTable(User.getTableName())}
        SET failedLoginCount = CASE WHEN ISNULL(failedLoginCount, 0) + 1 >= :max THEN 0 ELSE ISNULL(failedLoginCount, 0) + 1 END,
            lockedUntil = CASE WHEN ISNULL(failedLoginCount, 0) + 1 >= :max THEN DATEADD(MINUTE, :minutes, SYSDATETIMEOFFSET()) ELSE lockedUntil END
     OUTPUT ISNULL(deleted.failedLoginCount, 0) + 1 AS failed
      WHERE id = :id`,
    { replacements: { id: userId, max: MAX_FAILED_LOGINS, minutes: LOCK_MINUTES }, type: QueryTypes.SELECT },
  );
  const failed = row?.failed ?? MAX_FAILED_LOGINS;
  return { failed, lockNow: failed >= MAX_FAILED_LOGINS };
}

const profile = async (id) => {
  const u = await User.findByPk(id, { include: [{ model: Branch, as: 'branch', attributes: ['id', 'code', 'name'] }] });
  if (u) {
    u.dataValues.mfaRequired = (await complianceSettings()).twoFactorRoles.includes(u.role);
    const r = await withRole({ role: u.role });
    Object.assign(u.dataValues, { permissions: r.permissions, scope: r.scope, roleName: r.roleName, requireLocation: r.requireLocation });
  }
  return u;
};

router.post(
  '/login',
  limiter,
  // "username" is the staff member's email address; "email" is still accepted from older clients.
  validate({ body: z.object({ username: z.string().trim().toLowerCase().min(1).max(150).optional(), email: z.string().trim().toLowerCase().max(150).optional(), password: z.string().min(1).max(256) }) }),
  asyncHandler(async (req, res) => {
    const username = req.body.username ?? req.body.email;
    if (!username) throw badRequest('Enter your username');
    const now = new Date();
    const user = await User.scope('withPassword').findOne({ where: { email: username } });

    if (!user) {
      const u = unknownFailures.get(username);
      if (u?.until && u.until > now) throw locked();
      await argon2.verify(DUMMY_HASH, req.body.password).catch(() => false);
      const count = (u?.until && u.until <= now ? 0 : u?.count ?? 0) + 1;
      unknownFailures.set(username, count >= MAX_FAILED_LOGINS ? { count: 0, until: new Date(now.getTime() + LOCK_MINUTES * 60_000) } : { count, until: null });
      if (unknownFailures.size > 10_000) unknownFailures.clear(); // bound memory
      await audit(req, 'auth.login_failed', 'User', null, { username, reason: 'unknown_user' });
      throw unauthorized('Username or password is incorrect');
    }

    if (user.lockedUntil && user.lockedUntil > now) {
      await audit(req, 'auth.login_blocked', 'User', user.id, { reason: 'locked' });
      throw locked();
    }
    const valid = await argon2.verify(user.passwordHash, req.body.password).catch(() => false);
    if (!valid || !user.active) {
      const { failed, lockNow } = await recordFailure(user.id);
      await audit(req, lockNow ? 'auth.account_locked' : 'auth.login_failed', 'User', user.id, { attempts: failed, reason: user.active ? 'bad_password' : 'disabled' });
      if (lockNow) throw locked();
      throw unauthorized('Username or password is incorrect'); // same message for disabled accounts: no enumeration
    }

    // The right password, but not (or no longer) an employee of the company: no way in, whatever else. The answer is
    // the same as for a wrong password, so a former employee can't use sign-in to test whether a password is right.
    if (!(await mayUseApp(user))) {
      await audit(req, 'auth.login_blocked', 'User', user.id, { reason: 'not_employed' });
      throw unauthorized('Username or password is incorrect');
    }

    // Transparently upgrade hashes created with weaker parameters.
    const patch = { failedLoginCount: 0, lockedUntil: null };
    if (argon2.needsRehash(user.passwordHash)) patch.passwordHash = await argon2.hash(req.body.password);
    // Two-step sign-in: the password alone only earns a short-lived ticket for the code step.
    const mustEnrol = !user.totpEnabled && (await complianceSettings()).twoFactorRoles.includes(user.role);
    if (user.totpEnabled || mustEnrol) {
      await user.update(patch);
      await audit(req, 'auth.password_ok', 'User', user.id, { next: user.totpEnabled ? 'code' : 'enrol' });
      return ok(res, { mfa: user.totpEnabled ? 'VERIFY' : 'ENROL', mfaToken: signMfaTicket(user) });
    }
    await user.update({ ...patch, lastLoginAt: now });
    req.user = user;
    await audit(req, 'auth.login', 'User', user.id);
    ok(res, { token: await signToken(user, req), user: await profile(user.id) });
  }),
);

// --- Two-step sign-in ---------------------------------------------------------------------------------
const codeLimiter = rateLimit({ windowMs: 15 * 60_000, limit: env.isTest ? 10_000 : 30, standardHeaders: true, legacyHeaders: false });

/** The user behind a sign-in ticket (code step / forced set-up) or a full session. */
async function mfaSubject(req) {
  if (req.body?.mfaToken) {
    const t = readMfaTicket(req.body.mfaToken);
    const user = t && (await User.scope('withPassword').findByPk(t.sub));
    if (!user || !user.active || user.sessionVersion !== t.sv) throw unauthorized('The sign-in has expired. Enter your password again.');
    if (!(await mayUseApp(user))) throw new AppError(403, 'NOT_EMPLOYED', NOT_EMPLOYED);
    return { user, viaTicket: true };
  }
  await new Promise((resolve, reject) => authenticate(req, null, (e) => (e ? reject(e) : resolve())));
  return { user: await User.scope('withPassword').findByPk(req.user.id), viaTicket: false };
}

/**
 * A wrong code counts towards the same lockout as a wrong password. While signing in it is a 401; from a
 * signed-in session (set-up, new codes, turning off) a 400, so the person is not signed out for a typo.
 */
async function failCode(req, user, { signedIn = false } = {}) {
  const { failed, lockNow } = await recordFailure(user.id);
  await audit(req, lockNow ? 'auth.account_locked' : 'auth.code_failed', 'User', user.id, { attempts: failed });
  if (lockNow) throw locked();
  const message = 'That code is not right. Check the time on your phone and try the newest code.';
  throw signedIn ? badRequest(message) : unauthorized(message);
}

/** A locked account can't be used to try more passwords or codes, signed in or not. */
const assertNotLocked = (user) => { if (user.lockedUntil && user.lockedUntil > new Date()) throw locked(); };

/** A wrong password from a signed-in session counts towards the lockout too (a stolen session can't guess it). */
async function failPassword(req, user, message) {
  const { failed, lockNow } = await recordFailure(user.id);
  await audit(req, lockNow ? 'auth.account_locked' : 'auth.login_failed', 'User', user.id, { attempts: failed, reason: 'wrong current password' });
  if (lockNow) throw locked();
  throw badRequest(message);
}

/** Accept an authenticator code, or a recovery code (used once). Returns what to save. */
function checkCode(user, code) {
  const secret = openSecret(user.totpSecret);
  const step = secret ? verifyCode(secret, code, user.totpLastStep ?? 0) : null;
  if (step) return { totpLastStep: step };
  const i = matchRecoveryCode(user.totpRecoveryCodes, code);
  if (i >= 0) return { totpRecoveryCodes: user.totpRecoveryCodes.map((h, j) => (j === i ? null : h)), usedRecovery: true };
  return null;
}

async function finishSignIn(req, res, user, extra = {}) {
  await user.update({ lastLoginAt: new Date(), failedLoginCount: 0 });
  req.user = user;
  await audit(req, 'auth.login', 'User', user.id, { twoStep: true, ...(extra.usedRecovery && { recoveryCode: true }) });
  ok(res, { token: await signToken(user, req), user: await profile(user.id), ...extra });
}

const codeBody = z.object({ mfaToken: z.string().max(2000).optional(), code: z.string().trim().min(6).max(20) });

/** Second step of signing in. */
router.post('/mfa/verify', codeLimiter, validate({ body: codeBody }), asyncHandler(async (req, res) => {
  const { user, viaTicket } = await mfaSubject(req);
  if (!viaTicket || !user.totpEnabled) throw badRequest('Two-step sign-in is not set up for this account');
  if (user.lockedUntil && user.lockedUntil > new Date()) throw locked();
  const ok2 = checkCode(user, req.body.code);
  if (!ok2) return failCode(req, user);
  const { usedRecovery, ...save } = ok2;
  await user.update(save);
  const left = (user.totpRecoveryCodes ?? []).filter(Boolean).length;
  await finishSignIn(req, res, user, usedRecovery ? { usedRecovery: true, recoveryCodesLeft: left } : {});
}));

/** Start setting up an authenticator: a new secret (not active until a code from it is confirmed). */
router.post('/mfa/setup', codeLimiter, validate({ body: z.object({ mfaToken: z.string().max(2000).optional() }) }), asyncHandler(async (req, res) => {
  const { user } = await mfaSubject(req);
  if (user.totpEnabled) throw badRequest('Two-step sign-in is already on. Turn it off first to move it to a new phone.');
  // Reuse a secret that was never confirmed, so repeated or simultaneous requests (double click, reload) all get
  // the same one: a new secret is only written where none is stored (or it can no longer be decrypted).
  if (!openSecret(user.totpSecret)) {
    await User.update({ totpSecret: sealSecret(newSecret()), totpLastStep: 0 }, { where: { id: user.id, totpEnabled: false, totpSecret: user.totpSecret ?? null } });
    await user.reload();
  }
  const secret = openSecret(user.totpSecret);
  const issuer = 'SikaDesk'; // name shown in the authenticator app
  ok(res, { secret: secret.match(/.{1,4}/g).join(' '), otpauthUrl: otpauthUrl(secret, user.email, issuer), account: user.email, issuer });
}));

/** Confirm the first code: two-step sign-in is on. Returns the one-time recovery codes (shown once). */
router.post('/mfa/enable', codeLimiter, validate({ body: codeBody }), asyncHandler(async (req, res) => {
  const { user, viaTicket } = await mfaSubject(req);
  if (user.totpEnabled) throw badRequest('Two-step sign-in is already on');
  assertNotLocked(user);
  const secret = openSecret(user.totpSecret);
  const step = secret && verifyCode(secret, req.body.code, 0);
  if (!step) return failCode(req, user, { signedIn: !viaTicket });
  const { codes, hashes } = newRecoveryCodes();
  await user.update({ totpEnabled: true, totpEnabledAt: new Date(), totpLastStep: step, totpRecoveryCodes: hashes });
  req.user = user;
  await audit(req, 'auth.mfa_enabled', 'User', user.id);
  if (viaTicket) return finishSignIn(req, res, user, { recoveryCodes: codes });
  ok(res, { recoveryCodes: codes });
}));

/** New recovery codes (the old ones stop working). */
router.post('/mfa/recovery-codes', authenticate, codeLimiter, validate({ body: codeBody }), asyncHandler(async (req, res) => {
  const user = await User.scope('withPassword').findByPk(req.user.id);
  if (!user.totpEnabled) throw badRequest('Two-step sign-in is not on');
  assertNotLocked(user);
  const step = verifyCode(openSecret(user.totpSecret) ?? '', req.body.code, user.totpLastStep);
  if (!step) return failCode(req, user, { signedIn: true });
  const { codes, hashes } = newRecoveryCodes();
  await user.update({ totpLastStep: step, totpRecoveryCodes: hashes });
  await audit(req, 'auth.mfa_recovery_codes', 'User', user.id);
  ok(res, { recoveryCodes: codes });
}));

/** Turn two-step sign-in off (needs the password and a code); not allowed for roles that must use it. */
router.post('/mfa/disable', authenticate, codeLimiter, validate({ body: z.object({ password: z.string().min(1).max(256), code: z.string().trim().min(6).max(20) }) }), asyncHandler(async (req, res) => {
  const user = await User.scope('withPassword').findByPk(req.user.id);
  if (!user.totpEnabled) throw badRequest('Two-step sign-in is not on');
  if ((await complianceSettings()).twoFactorRoles.includes(user.role)) throw forbidden('Your role must use two-step sign-in. To move it to a new phone, ask an administrator to reset it.');
  assertNotLocked(user);
  if (!(await argon2.verify(user.passwordHash, req.body.password).catch(() => false))) return failPassword(req, user, 'Password is incorrect');
  if (!checkCode(user, req.body.code)) return failCode(req, user, { signedIn: true });
  await user.update({ failedLoginCount: 0, totpEnabled: false, totpSecret: null, totpRecoveryCodes: null, totpEnabledAt: null, totpLastStep: 0 });
  await audit(req, 'auth.mfa_disabled', 'User', user.id);
  ok(res, { disabled: true });
}));

router.get('/me', authenticate, asyncHandler(async (req, res) => ok(res, await profile(req.user.id))));

/** Sign out of this device. */
router.post(
  '/logout',
  authenticate,
  asyncHandler(async (req, res) => {
    await endSessions({ userId: req.user.id, id: req.sessionId, reason: 'SIGNED_OUT', by: req.user.id });
    await audit(req, 'auth.logout', 'User', req.user.id);
    ok(res, { signedOut: true });
  }),
);

/** Sign out everywhere: every token issued to this user stops working. */
router.post(
  '/logout-all',
  authenticate,
  asyncHandler(async (req, res) => {
    await User.increment('sessionVersion', { where: { id: req.user.id } });
    const n = await endSessions({ userId: req.user.id, reason: 'SIGNED_OUT_ALL', by: req.user.id });
    await audit(req, 'auth.logout_all', 'User', req.user.id, { sessions: n });
    ok(res, { signedOut: true, sessions: n });
  }),
);

/** Where I am signed in: device, address, when it began and was last used. */
router.get(
  '/sessions',
  authenticate,
  asyncHandler(async (req, res) => {
    const u = await User.scope('withPassword').findByPk(req.user.id, { attributes: ['id', 'sessionVersion'] });
    ok(res, await openSessions(req.user.id, u.sessionVersion, req.sessionId));
  }),
);

/** End one of my other sessions (a device left signed in, a lost phone). */
router.delete(
  '/sessions/:id',
  authenticate,
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const n = await endSessions({ userId: req.user.id, id: req.params.id, reason: 'REVOKED', by: req.user.id });
    if (!n) throw notFound('Session');
    await audit(req, 'auth.session_end', 'UserSession', req.params.id, { userId: req.user.id });
    ok(res, { ended: true });
  }),
);

router.post(
  '/change-password',
  authenticate,
  codeLimiter,
  validate({ body: z.object({ currentPassword: z.string().min(1).max(256), newPassword: z.string().min(1).max(256) }) }),
  asyncHandler(async (req, res) => {
    const user = await User.scope('withPassword').findByPk(req.user.id);
    assertNotLocked(user);
    if (!(await argon2.verify(user.passwordHash, req.body.currentPassword).catch(() => false))) return failPassword(req, user, 'Current password is incorrect');
    const problem = passwordProblem(req.body.newPassword, { email: user.email });
    if (problem) throw badRequest(problem);
    if (await argon2.verify(user.passwordHash, req.body.newPassword).catch(() => false)) throw badRequest('Choose a password different from your current one');
    await user.update({ passwordHash: await argon2.hash(req.body.newPassword), passwordChangedAt: new Date(), sessionVersion: user.sessionVersion + 1, mustChangePassword: false, failedLoginCount: 0 });
    await audit(req, 'auth.change_password', 'User', user.id);
    // Other devices are signed out; this one gets a fresh token.
    ok(res, { changed: true, token: await signToken(user, req) });
  }),
);

export default router;
