import jwt from 'jsonwebtoken';
import { can, companyWide, portfolioOnly } from '@mc/shared';
import { withRole } from '../lib/roles.js';
import { hasFreshLocation } from '../lib/device.js';
import env from '../config/env.js';
import { AppError, forbidden, unauthorized } from '../lib/errors.js';
import { User } from '../models/index.js';
import { NOT_EMPLOYED, employeeOf, needsEmployment } from '../lib/employment.js';
import { checkSession, startSession } from '../lib/sessions.js';

/*
 * Stateless JWT sessions with server-side revocation:
 *  - HS256 pinned on both sign and verify (no "alg: none" / algorithm confusion), issuer + audience checked
 *  - every token carries the user's sessionVersion; bumping it (logout, password/role change,
 *    deactivation, admin reset) instantly invalidates all of that user's tokens
 *  - tokens are accepted only in the Authorization header — never in URLs, which end up in logs
 *  - role and branch are always read fresh from the database, never trusted from the token
 */
const JWT_OPTS = { algorithm: 'HS256', issuer: 'ftg-microcredit-api', audience: 'ftg-microcredit-web' };

/** A token for a new session of this user on the requesting device (lib/sessions.js). */
export async function signToken(user, req) {
  const session = await startSession(user, req);
  return jwt.sign({ sub: String(user.id), sv: user.sessionVersion ?? 0, sid: session.sid }, env.JWT_SECRET, { ...JWT_OPTS, expiresIn: env.JWT_EXPIRES_IN });
}

/** Short-lived ticket between the password and the code step (or the forced authenticator set-up). */
const MFA_OPTS = { algorithm: 'HS256', issuer: JWT_OPTS.issuer, audience: 'ftg-microcredit-mfa' };
export const signMfaTicket = (user) => jwt.sign({ sub: String(user.id), sv: user.sessionVersion ?? 0 }, env.JWT_SECRET, { ...MFA_OPTS, expiresIn: '10m' });
export function readMfaTicket(token) {
  try {
    const p = jwt.verify(token, env.JWT_SECRET, { algorithms: ['HS256'], issuer: MFA_OPTS.issuer, audience: MFA_OPTS.audience });
    return { sub: Number(p.sub), sv: p.sv ?? 0 };
  } catch {
    return null;
  }
}

authenticate.isAuthenticate = true; // marks where signed-in routes begin (lib/openapi.js)
export async function authenticate(req, _res, next) {
  try {
    const header = req.headers.authorization ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : null;
    if (!token) throw unauthorized();
    let payload;
    try {
      payload = jwt.verify(token, env.JWT_SECRET, { algorithms: ['HS256'], issuer: JWT_OPTS.issuer, audience: JWT_OPTS.audience });
    } catch {
      throw unauthorized('Your session has expired. Please sign in again.');
    }
    const user = await User.scope('withSession').findByPk(Number(payload.sub));
    if (!user || !user.active) throw unauthorized('Account is disabled');
    // Everyone but administrators must still be an active employee: leaving the company ends access at once.
    if (needsEmployment(user.role) && !(await employeeOf(user.id))) throw unauthorized(NOT_EMPLOYED);
    if ((payload.sv ?? -1) !== user.sessionVersion) throw unauthorized('You have been signed out. Please sign in again.');
    const s = await checkSession(payload.sid, user, req);
    if (!s.session) throw new AppError(401, s.code, s.problem);
    const plain = user.get({ plain: true });
    delete plain.sessionVersion;
    // A password set by someone else: only the sign-in endpoints (profile, change password, sign out) until it's replaced.
    if (plain.mustChangePassword && !req.originalUrl.startsWith('/api/v1/auth/')) {
      throw new AppError(403, 'PASSWORD_CHANGE_REQUIRED', 'Choose your own password before continuing');
    }
    req.user = await withRole(plain); // permissions, reach and role name from the role's current settings
    req.sessionId = s.session.id;
    // Field roles: no change without a recent position from the device (reading is still allowed).
    if (req.user.requireLocation && !['GET', 'HEAD', 'OPTIONS'].includes(req.method) && !req.originalUrl.startsWith('/api/v1/auth/') && !hasFreshLocation(req)) {
      throw new AppError(428, 'LOCATION_REQUIRED', 'Turn on location on this device: your role must share where each action is done');
    }
    next();
  } catch (err) {
    next(err);
  }
}

// Each carries the permissions it checks, for the API description (lib/openapi.js).
export const requirePermission = (permission) => Object.assign((req, _res, next) => (can(req.user, permission) ? next() : next(forbidden())), { permissions: [permission] });
export const requireAnyPermission = (permissions) => Object.assign((req, _res, next) => (permissions.some((p) => can(req.user, p)) ? next() : next(forbidden())), { permissions });

/**
 * Data scope for the current user, from their role's reach:
 *  COMPANY    -> everything
 *  BRANCH     -> their branch
 *  PORTFOLIO  -> customers/loans assigned to them
 */
export function scopeWhere(user, { branchField = 'branchId', officerField = 'officerId' } = {}) {
  if (companyWide(user)) return {};
  if (portfolioOnly(user) && officerField) return { [officerField]: user.id };
  return { [branchField]: user.branchId ?? -1 };
}

export function assertInScope(user, record, opts) {
  const where = scopeWhere(user, opts);
  for (const [k, v] of Object.entries(where)) if (record[k] !== v) throw forbidden('This record is outside your branch or portfolio');
}

/** Staff below manager may only record transactions dated within the last few days (anti-fraud). */
export const BACKDATE_DAYS = 3;
export function assertBackdateAllowed(user, isoDate, today, label = 'Date') {
  if (can(user, 'transactions.backdate')) return;
  const limit = new Date(Date.parse(`${today}T00:00:00Z`) - BACKDATE_DAYS * 86_400_000).toISOString().slice(0, 10);
  if (isoDate < limit) throw forbidden(`${label} more than ${BACKDATE_DAYS} days in the past needs a branch manager`);
}
