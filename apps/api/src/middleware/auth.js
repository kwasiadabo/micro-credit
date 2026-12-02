import jwt from 'jsonwebtoken';
import { can } from '@mc/shared';
import env from '../config/env.js';
import { forbidden, unauthorized } from '../lib/errors.js';
import { User } from '../models/index.js';

/*
 * Stateless JWT sessions with server-side revocation:
 *  - HS256 pinned on both sign and verify (no "alg: none" / algorithm confusion), issuer + audience checked
 *  - every token carries the user's sessionVersion; bumping it (logout, password/role change,
 *    deactivation, admin reset) instantly invalidates all of that user's tokens
 *  - tokens are accepted only in the Authorization header — never in URLs, which end up in logs
 *  - role and branch are always read fresh from the database, never trusted from the token
 */
const JWT_OPTS = { algorithm: 'HS256', issuer: 'ftg-microcredit-api', audience: 'ftg-microcredit-web' };

export function signToken(user) {
  return jwt.sign({ sub: String(user.id), sv: user.sessionVersion ?? 0 }, env.JWT_SECRET, { ...JWT_OPTS, expiresIn: env.JWT_EXPIRES_IN });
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
    if ((payload.sv ?? -1) !== user.sessionVersion) throw unauthorized('You have been signed out. Please sign in again.');
    const plain = user.get({ plain: true });
    delete plain.sessionVersion;
    req.user = plain;
    next();
  } catch (err) {
    next(err);
  }
}

export const requirePermission = (permission) => (req, _res, next) =>
  can(req.user?.role, permission) ? next() : next(forbidden());

/**
 * Data scope for the current user:
 *  ADMIN, AUDITOR                -> everything
 *  BRANCH_MANAGER, CASHIER       -> their branch
 *  LOAN_OFFICER                  -> customers/loans assigned to them
 */
export function scopeWhere(user, { branchField = 'branchId', officerField = 'officerId' } = {}) {
  if (['ADMIN', 'ACCOUNTANT', 'AUDITOR'].includes(user.role)) return {};
  if (user.role === 'LOAN_OFFICER' && officerField) return { [officerField]: user.id };
  return { [branchField]: user.branchId ?? -1 };
}

export function assertInScope(user, record, opts) {
  const where = scopeWhere(user, opts);
  for (const [k, v] of Object.entries(where)) if (record[k] !== v) throw forbidden('This record is outside your branch or portfolio');
}

/** Staff below manager may only record transactions dated within the last few days (anti-fraud). */
export const BACKDATE_DAYS = 3;
export function assertBackdateAllowed(user, isoDate, today, label = 'Date') {
  if (['ADMIN', 'BRANCH_MANAGER'].includes(user.role)) return;
  const limit = new Date(Date.parse(`${today}T00:00:00Z`) - BACKDATE_DAYS * 86_400_000).toISOString().slice(0, 10);
  if (isoDate < limit) throw forbidden(`${label} more than ${BACKDATE_DAYS} days in the past needs a branch manager`);
}
