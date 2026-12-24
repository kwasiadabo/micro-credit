import { Router } from 'express';
import argon2 from 'argon2';
import { z } from 'zod';
import { passwordProblem, companyWide, can } from '@mc/shared';
import { requirePermission } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler, created, ok } from '../../lib/response.js';
import { badRequest, forbidden, notFound } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { endSessions, openSessions } from '../../lib/sessions.js';
import { idParam, optionalString } from '../../lib/schemas.js';
import { today } from '../../lib/time.js';
import { assertMayGrantRole, assertMayManageAccount, loadRoles, portfolioRoleCodes } from '../../lib/roles.js';
import { sequelize, Branch, Employee, User } from '../../models/index.js';
import { employedWhere, needsEmployment } from '../../lib/employment.js';

const router = Router();
const include = [
  { model: Branch, as: 'branch', attributes: ['id', 'code', 'name'] },
  { model: Employee, as: 'employee', attributes: ['id', 'staffNo', 'firstName', 'lastName', 'position', 'active', 'endDate'] },
];

/** Whether the account may be used now: administrators always; anyone else only as an active employee. */
function withStatus(u) {
  const plain = u.get({ plain: true });
  const e = plain.employee;
  plain.employed = !!e && e.active && (!e.endDate || e.endDate >= today());
  plain.canSignIn = plain.active && (!needsEmployment(plain.role) || plain.employed);
  return plain;
}

/**
 * Tie the account to its employee record. Everyone but administrators must be an active employee; an employee
 * has at most one account. Choosing another employee releases the previous one.
 */
async function linkEmployee(user, employeeId, transaction) {
  if (employeeId === undefined) return;
  const current = await Employee.findOne({ where: { userId: user.id }, transaction });
  if (employeeId === null) {
    if (needsEmployment(user.role)) throw badRequest('Choose the employee this account is for: only administrators may be without one');
    if (current) await current.update({ userId: null }, { transaction });
    return;
  }
  const e = await Employee.findOne({ where: { id: employeeId, ...employedWhere() }, transaction });
  if (!e) throw badRequest('Choose an active employee of the company');
  if (e.userId && e.userId !== user.id) throw badRequest(`${e.firstName} ${e.lastName} already has an account`);
  if (current && current.id !== e.id) await current.update({ userId: null }, { transaction });
  await e.update({ userId: user.id }, { transaction });
}

/** Refuse an account that would need an employee and has none (or whose employee has left). */
async function assertEmployed(user, transaction) {
  if (!user.active || !needsEmployment(user.role)) return;
  if (!(await Employee.findOne({ where: { userId: user.id, ...employedWhere() }, transaction }))) {
    throw badRequest('Choose the employee this account is for: apart from administrators, only active employees of the company can use the app');
  }
}

const body = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().toLowerCase().email(),
  phone: optionalString(40),
  role: z.string().trim().toUpperCase().min(2).max(20),
  branchId: z.coerce.number().int().positive().nullable().optional(),
  active: z.boolean().optional(),
  password: z.string().min(1).max(128).optional(),
  // A password given by an administrator must be replaced by the user's own at the next sign-in (default yes).
  mustChangePassword: z.boolean().optional(),
  // The employee the account is for (required for every role but Administrator).
  employeeId: z.coerce.number().int().positive().nullable().optional(),
});

async function checkRole(data) {
  if (!data.role) return;
  const roles = await loadRoles();
  const r = roles.get(data.role);
  if (!r || !r.active) throw badRequest('Choose an active role');
  if (r.scope !== 'COMPANY' && !data.branchId) throw badRequest('Branch is required for this role');
}

// Officer list is needed by anyone assigning customers/loans.
router.get(
  '/',
  validate({ query: z.object({ role: z.string().max(20).optional(), portfolio: z.enum(['true']).optional(), branchId: z.coerce.number().int().optional(), active: z.enum(['true', 'false']).optional() }) }),
  asyncHandler(async (req, res) => {
    const { role, branchId, active, portfolio } = req.validatedQuery;
    const where = {};
    if (role) where.role = role;
    if (portfolio) where.role = await portfolioRoleCodes(); // staff who can be given customers (loan-officer style)
    if (branchId) where.branchId = branchId;
    if (active) where.active = active === 'true';
    if (!companyWide(req.user)) where.branchId = req.user.branchId;
    const rows = (await User.findAll({ where, include, order: [['name', 'ASC']] })).map(withStatus);
    // Pickers only need who's who. Contact details and sign-in status (locks, two-step) stay with user managers,
    // so the list can't be used to plan phishing or lockouts. Payroll still sees emails to link pay to accounts.
    if (can(req.user, 'users.manage')) return ok(res, rows);
    const withEmail = can(req.user, 'payroll.manage');
    ok(res, rows.map((u) => ({
      id: u.id, name: u.name, role: u.role, branchId: u.branchId, branch: u.branch, active: u.active,
      employee: u.employee ? { id: u.employee.id } : null,
      ...(withEmail && { email: u.email }),
    })));
  }),
);

// Active employees an account can be made for (those already holding one say whose it is).
router.get(
  '/employees',
  requirePermission('users.manage'),
  asyncHandler(async (_req, res) => {
    const rows = await Employee.findAll({
      where: employedWhere(),
      attributes: ['id', 'staffNo', 'firstName', 'lastName', 'position', 'email', 'phone', 'branchId', 'userId'],
      order: [['firstName', 'ASC'], ['lastName', 'ASC']],
    });
    ok(res, rows);
  }),
);

router.post(
  '/',
  requirePermission('users.manage'),
  validate({ body: body.required({ password: true }) }),
  asyncHandler(async (req, res) => {
    await checkRole(req.body);
    await assertMayGrantRole(req.user, req.body.role);
    const { password, employeeId, ...data } = req.body;
    const problem = passwordProblem(password, { email: data.email });
    if (problem) throw badRequest(problem);
    if (needsEmployment(data.role) && !employeeId) throw badRequest('Choose the employee this account is for: apart from administrators, only active employees of the company can use the app');
    const user = await sequelize.transaction(async (transaction) => {
      const u = await User.create({ ...data, mustChangePassword: data.mustChangePassword ?? true, passwordHash: await argon2.hash(password), passwordChangedAt: new Date() }, { transaction });
      await linkEmployee(u, employeeId ?? undefined, transaction);
      await audit(req, 'user.create', 'User', u.id, { email: u.email, role: u.role, employeeId }, transaction);
      return u;
    });
    created(res, withStatus(await User.findByPk(user.id, { include })));
  }),
);

router.put(
  '/:id',
  requirePermission('users.manage'),
  validate({ params: idParam, body: body.partial() }),
  asyncHandler(async (req, res) => {
    const user = await User.findByPk(req.params.id);
    if (!user) throw notFound('User');
    const { password, employeeId, ...data } = req.body;
    await checkRole({ role: data.role ?? user.role, branchId: data.branchId === undefined ? user.branchId : data.branchId });
    if (user.id === req.user.id && data.active === false) throw badRequest('You cannot disable your own account');
    const roleChanged = !!data.role && data.role !== user.role;
    if (roleChanged && user.id === req.user.id) throw forbidden('You cannot change your own role: ask another administrator');
    if (roleChanged) await assertMayGrantRole(req.user, data.role);
    // Who signs in to an administrator's or user manager's account, and what it may do, stays with administrators.
    if (password || roleChanged || (data.active === false && user.active) || (data.email && data.email !== user.email)) await assertMayManageAccount(req.user, user);
    if (password) {
      const problem = passwordProblem(password, { email: data.email ?? user.email });
      if (problem) throw badRequest(problem);
      Object.assign(data, { passwordHash: await argon2.hash(password), passwordChangedAt: new Date(), failedLoginCount: 0, lockedUntil: null, mustChangePassword: data.mustChangePassword ?? true });
    }
    // Anything that changes who the person is or what they may do signs them out everywhere.
    if (data.active === false && user.active) Object.assign(data, { deactivatedAt: new Date(), deactivatedReason: 'MANUAL' });
    if (data.active === true && !user.active) Object.assign(data, { deactivatedAt: null, deactivatedReason: null });
    const revoke = !!password || (data.role && data.role !== user.role) || (data.active === false && user.active) || (data.branchId !== undefined && data.branchId !== user.branchId) || (data.email && data.email !== user.email);
    await sequelize.transaction(async (transaction) => {
      await user.update(data, { transaction });
      await linkEmployee(user, employeeId, transaction);
      await assertEmployed(user, transaction);
      if (revoke) await User.increment('sessionVersion', { where: { id: user.id }, transaction });
      const { passwordHash, ...logged } = data;
      await audit(req, 'user.update', 'User', user.id, { ...logged, ...(employeeId !== undefined && { employeeId }), passwordChanged: !!password, sessionsRevoked: revoke }, transaction);
    });
    ok(res, withStatus(await User.findByPk(user.id, { include })));
  }),
);

router.post(
  '/:id/unlock',
  requirePermission('users.manage'),
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const user = await User.findByPk(req.params.id);
    if (!user) throw notFound('User');
    await assertMayManageAccount(req.user, user);
    await user.update({ failedLoginCount: 0, lockedUntil: null });
    await audit(req, 'user.unlock', 'User', user.id);
    ok(res, withStatus(await User.findByPk(user.id, { include })));
  }),
);

/** Record that the access review was done: who has which logins and roles was checked and corrected. */
router.post(
  '/access-review',
  requirePermission('users.manage'),
  validate({ body: z.object({ notes: z.string().trim().min(5, 'Say what was checked and changed').max(1000) }) }),
  asyncHandler(async (req, res) => {
    const active = await User.count({ where: { active: true } });
    const log = await audit(req, 'access.review', 'User', null, { notes: req.body.notes, activeUsers: active });
    ok(res, { reviewedAt: log.createdAt, activeUsers: active });
  }),
);

/** Where the user is signed in now. */
router.get(
  '/:id/sessions',
  requirePermission('users.manage'),
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const user = await User.scope('withSession').findByPk(req.params.id);
    if (!user) throw notFound('User');
    ok(res, await openSessions(user.id, user.sessionVersion, req.user.id === user.id ? req.sessionId : null));
  }),
);

/** End one of the user's sessions, or (no session id) all of them. */
router.delete(
  '/:id/sessions/:sessionId?',
  requirePermission('users.manage'),
  validate({ params: z.object({ id: z.coerce.number().int().positive(), sessionId: z.coerce.number().int().positive().optional() }) }),
  asyncHandler(async (req, res) => {
    const user = await User.scope('withSession').findByPk(req.params.id);
    if (!user) throw notFound('User');
    // Signing an administrator out is changing their access too: only an administrator may (yourself excepted).
    await assertMayManageAccount(req.user, user);
    const { sessionId } = req.params;
    if (!sessionId) await User.increment('sessionVersion', { where: { id: user.id } });
    const n = await endSessions({ userId: user.id, id: sessionId ? Number(sessionId) : undefined, reason: sessionId ? 'REVOKED' : 'SIGNED_OUT_ALL', by: req.user.id });
    if (sessionId && !n) throw notFound('Session');
    await audit(req, 'user.sessions_end', 'User', user.id, { sessionId: sessionId ?? 'all', ended: n });
    ok(res, { ended: n });
  }),
);

/** Lost phone: remove the user's two-step sign-in so they set it up again; signs them out everywhere. */
router.post(
  '/:id/reset-two-step',
  requirePermission('users.manage'),
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const user = await User.scope('withSession').findByPk(req.params.id);
    if (!user) throw notFound('User');
    if (user.id === req.user.id) throw badRequest('Ask another administrator to reset your own two-step sign-in');
    await assertMayManageAccount(req.user, user);
    await user.update({ totpEnabled: false, totpSecret: null, totpRecoveryCodes: null, totpEnabledAt: null, totpLastStep: 0, sessionVersion: user.sessionVersion + 1 });
    await audit(req, 'user.reset_two_step', 'User', user.id);
    ok(res, withStatus(await User.findByPk(user.id, { include })));
  }),
);

export default router;
