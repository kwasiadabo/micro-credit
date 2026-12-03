import { Router } from 'express';
import argon2 from 'argon2';
import { z } from 'zod';
import { passwordProblem, companyWide } from '@mc/shared';
import { requirePermission } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler, created, ok } from '../../lib/response.js';
import { badRequest, notFound } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { idParam, optionalString } from '../../lib/schemas.js';
import { loadRoles, portfolioRoleCodes, roleOf } from '../../lib/roles.js';
import { Branch, User } from '../../models/index.js';

const router = Router();
const include = [{ model: Branch, as: 'branch', attributes: ['id', 'code', 'name'] }];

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
    ok(res, await User.findAll({ where, include, order: [['name', 'ASC']] }));
  }),
);

router.post(
  '/',
  requirePermission('users.manage'),
  validate({ body: body.required({ password: true }) }),
  asyncHandler(async (req, res) => {
    await checkRole(req.body);
    const { password, ...data } = req.body;
    const problem = passwordProblem(password, { email: data.email });
    if (problem) throw badRequest(problem);
    const user = await User.create({ ...data, mustChangePassword: data.mustChangePassword ?? true, passwordHash: await argon2.hash(password), passwordChangedAt: new Date() });
    await audit(req, 'user.create', 'User', user.id, { email: user.email, role: user.role });
    created(res, await User.findByPk(user.id, { include }));
  }),
);

router.put(
  '/:id',
  requirePermission('users.manage'),
  validate({ params: idParam, body: body.partial() }),
  asyncHandler(async (req, res) => {
    const user = await User.findByPk(req.params.id);
    if (!user) throw notFound('User');
    const { password, ...data } = req.body;
    await checkRole({ role: data.role ?? user.role, branchId: data.branchId === undefined ? user.branchId : data.branchId });
    if (user.id === req.user.id && (data.active === false || (data.role && !roleOf(data.role).permissions?.includes('users.manage')))) {
      throw badRequest('You cannot disable your own account or give yourself a role that cannot manage users');
    }
    if (password) {
      const problem = passwordProblem(password, { email: data.email ?? user.email });
      if (problem) throw badRequest(problem);
      Object.assign(data, { passwordHash: await argon2.hash(password), passwordChangedAt: new Date(), failedLoginCount: 0, lockedUntil: null, mustChangePassword: data.mustChangePassword ?? true });
    }
    // Anything that changes who the person is or what they may do signs them out everywhere.
    const revoke = !!password || (data.role && data.role !== user.role) || (data.active === false && user.active) || (data.branchId !== undefined && data.branchId !== user.branchId) || (data.email && data.email !== user.email);
    await user.update(data);
    if (revoke) await User.increment('sessionVersion', { where: { id: user.id } });
    const { passwordHash, ...logged } = data;
    await audit(req, 'user.update', 'User', user.id, { ...logged, passwordChanged: !!password, sessionsRevoked: revoke });
    ok(res, await User.findByPk(user.id, { include }));
  }),
);

router.post(
  '/:id/unlock',
  requirePermission('users.manage'),
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const user = await User.findByPk(req.params.id);
    if (!user) throw notFound('User');
    await user.update({ failedLoginCount: 0, lockedUntil: null });
    await audit(req, 'user.unlock', 'User', user.id);
    ok(res, await User.findByPk(user.id, { include }));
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
    await user.update({ totpEnabled: false, totpSecret: null, totpRecoveryCodes: null, totpEnabledAt: null, totpLastStep: 0, sessionVersion: user.sessionVersion + 1 });
    await audit(req, 'user.reset_two_step', 'User', user.id);
    ok(res, await User.findByPk(user.id, { include }));
  }),
);

export default router;
