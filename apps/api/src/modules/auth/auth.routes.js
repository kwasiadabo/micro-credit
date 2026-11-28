import { Router } from 'express';
import argon2 from 'argon2';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { passwordProblem } from '@mc/shared';
import env from '../../config/env.js';
import { authenticate, signToken } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler, ok } from '../../lib/response.js';
import { AppError, badRequest, unauthorized } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { Branch, User } from '../../models/index.js';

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

const profile = async (id) => User.findByPk(id, { include: [{ model: Branch, as: 'branch', attributes: ['id', 'code', 'name'] }] });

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
      const failed = (user.failedLoginCount ?? 0) + 1;
      const lockNow = failed >= MAX_FAILED_LOGINS;
      await user.update({ failedLoginCount: lockNow ? 0 : failed, lockedUntil: lockNow ? new Date(now.getTime() + LOCK_MINUTES * 60_000) : user.lockedUntil });
      await audit(req, lockNow ? 'auth.account_locked' : 'auth.login_failed', 'User', user.id, { attempts: failed, reason: user.active ? 'bad_password' : 'disabled' });
      if (lockNow) throw locked();
      throw unauthorized('Username or password is incorrect'); // same message for disabled accounts: no enumeration
    }

    // Transparently upgrade hashes created with weaker parameters.
    const patch = { lastLoginAt: now, failedLoginCount: 0, lockedUntil: null };
    if (argon2.needsRehash(user.passwordHash)) patch.passwordHash = await argon2.hash(req.body.password);
    await user.update(patch);
    req.user = user;
    await audit(req, 'auth.login', 'User', user.id);
    ok(res, { token: signToken(user), user: await profile(user.id) });
  }),
);

router.get('/me', authenticate, asyncHandler(async (req, res) => ok(res, await profile(req.user.id))));

/** Sign out: revokes every token issued to this user (all devices). */
router.post(
  '/logout',
  authenticate,
  asyncHandler(async (req, res) => {
    await User.increment('sessionVersion', { where: { id: req.user.id } });
    await audit(req, 'auth.logout', 'User', req.user.id);
    ok(res, { signedOut: true });
  }),
);

router.post(
  '/change-password',
  authenticate,
  validate({ body: z.object({ currentPassword: z.string().min(1).max(256), newPassword: z.string().min(1).max(256) }) }),
  asyncHandler(async (req, res) => {
    const user = await User.scope('withPassword').findByPk(req.user.id);
    if (!(await argon2.verify(user.passwordHash, req.body.currentPassword).catch(() => false))) throw badRequest('Current password is incorrect');
    const problem = passwordProblem(req.body.newPassword, { email: user.email });
    if (problem) throw badRequest(problem);
    if (await argon2.verify(user.passwordHash, req.body.newPassword).catch(() => false)) throw badRequest('Choose a password different from your current one');
    await user.update({ passwordHash: await argon2.hash(req.body.newPassword), passwordChangedAt: new Date(), sessionVersion: user.sessionVersion + 1 });
    await audit(req, 'auth.change_password', 'User', user.id);
    // Other devices are signed out; this one gets a fresh token.
    ok(res, { changed: true, token: signToken(user) });
  }),
);

export default router;
