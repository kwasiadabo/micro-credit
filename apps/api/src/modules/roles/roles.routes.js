/**
 * Roles: the six built-in roles (editable, not removable) and any the company creates. Each role has a reach
 * (company / branch / own customers) and a list of permissions. Changes apply to everyone holding the role at
 * their next request; users whose role changes are signed out so their screens reload with the new menu.
 */
import { Router } from 'express';
import { Op } from 'sequelize';
import { z } from 'zod';
import { ADMIN_LOCKED_PERMISSIONS, PERMISSIONS, ROLE_SCOPES, defaultPermissions, uniqueCode, codeFromName, withBusinessView } from '@mc/shared';
import { requirePermission } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler, created, ok } from '../../lib/response.js';
import { badRequest, conflict, forbidden, notFound } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { idParam, optionalString } from '../../lib/schemas.js';
import { sequelize, Role, User } from '../../models/index.js';
import { assertReach, invalidateRoles, loadRoles } from '../../lib/roles.js';

const router = Router();
const ALL = Object.keys(PERMISSIONS);
const body = z.object({
  name: z.string().trim().min(2).max(60),
  code: z.string().trim().toUpperCase().regex(/^[A-Z][A-Z0-9_]{1,19}$/, 'Use capital letters, digits and _').optional().nullable(),
  description: optionalString(255),
  scope: z.enum(ROLE_SCOPES),
  permissions: z.array(z.enum(ALL)).max(ALL.length),
  active: z.boolean().optional(),
  requireLocation: z.boolean().optional(),
});

/** Every role, with how many users hold it. */
router.get('/', asyncHandler(async (_req, res) => {
  await loadRoles({ force: true });
  const counts = new Map((await User.findAll({ attributes: ['role', [sequelize.fn('COUNT', sequelize.col('id')), 'n']], where: { active: true }, group: ['role'], raw: true })).map((r) => [r.role, Number(r.n)]));
  const roles = await Role.findAll({ order: [['isSystem', 'DESC'], ['name', 'ASC']] });
  ok(res, roles.map((r) => ({ ...r.get({ plain: true }), users: counts.get(r.code) ?? 0 })));
}));

/** Some active role must still be able to manage users and roles, or nobody could fix a mistake. */
async function assertSomeoneCanAdminister(transaction) {
  const roles = await Role.findAll({ where: { active: true }, transaction });
  const holders = roles.filter((r) => ADMIN_LOCKED_PERMISSIONS.every((p) => (r.permissions ?? []).includes(p))).map((r) => r.code);
  const users = holders.length ? await User.count({ where: { role: holders, active: true }, transaction }) : 0;
  if (!users) throw conflict('At least one active user must keep a role that can manage users and roles', 'LOCKOUT');
}

/** Nobody gives a role more than they hold themselves (an IT administrator cannot make a role that sees the money). */
function assertHeld(user, permissions) {
  const missing = permissions.filter((p) => !(user.permissions ?? []).includes(p));
  if (missing.length) throw forbidden(`You can only give a role what your own role may do (not: ${missing.join(', ')})`);
}

router.post('/', requirePermission('roles.manage'), validate({ body }), asyncHandler(async (req, res) => {
  assertHeld(req.user, withBusinessView(req.body.permissions));
  assertReach(req.user, req.body.scope ?? 'BRANCH', 'That role');
  const taken = (await Role.findAll({ attributes: ['code'], raw: true })).map((r) => r.code);
  const code = req.body.code || uniqueCode(codeFromName(req.body.name, { max: 12 }) || 'ROLE', taken);
  if (taken.includes(code)) throw conflict(`Role code ${code} is already used`, 'DUPLICATE_CODE');
  const role = await Role.create({ ...req.body, permissions: withBusinessView(req.body.permissions), code, isSystem: false, active: req.body.active ?? true });
  invalidateRoles();
  await audit(req, 'role.create', 'Role', role.id, { code, permissions: role.permissions, scope: role.scope });
  created(res, role);
}));

router.put('/:id', requirePermission('roles.manage'), validate({ params: idParam, body: body.partial() }), asyncHandler(async (req, res) => {
  const result = await sequelize.transaction(async (transaction) => {
    const role = await Role.findByPk(req.params.id, { transaction });
    if (!role) throw notFound('Role');
    const { code, ...patch } = req.body; // the code is stored on users and never changes
    if (patch.permissions) patch.permissions = withBusinessView(patch.permissions); // business duties come with seeing the records
    const adding = (patch.permissions ?? []).filter((p) => !(role.permissions ?? []).includes(p));
    // The Administrator role is changed only by administrators; your own role you may only narrow (take permissions away).
    if (role.code === 'ADMIN' && req.user.role !== 'ADMIN') throw forbidden('Only an administrator can change the Administrator role');
    // Every administrator is on the Administrator role, so an administrator may give it back what it has as installed;
    // otherwise a permission taken away by mistake could never be restored.
    const restoring = role.code === 'ADMIN' && req.user.role === 'ADMIN' ? adding.filter((p) => defaultPermissions('ADMIN').includes(p)) : [];
    const beyond = adding.filter((p) => !restoring.includes(p));
    if (role.code === req.user.role) {
      const widened = beyond.length || ['scope', 'requireLocation', 'active'].some((k) => patch[k] !== undefined && patch[k] !== role[k]);
      if (widened) throw forbidden('You can only take permissions away from your own role: ask another administrator for anything else');
    }
    assertHeld(req.user, beyond);
    if (patch.scope !== undefined && patch.scope !== role.scope) assertReach(req.user, patch.scope, 'That role');
    if (role.isSystem && patch.active === false) throw badRequest('Built-in roles can be changed but not switched off');
    if (patch.active === false && (await User.count({ where: { role: role.code, active: true }, transaction }))) throw conflict('Move the users on this role to another role first', 'IN_USE');
    // You can't take user and role management away from your own role.
    if (role.code === req.user.role && patch.permissions && ADMIN_LOCKED_PERMISSIONS.some((p) => (role.permissions ?? []).includes(p) && !patch.permissions.includes(p))) {
      throw badRequest('You cannot remove user or role management from your own role');
    }
    const before = { permissions: role.permissions, scope: role.scope, requireLocation: role.requireLocation };
    await role.update(patch, { transaction });
    await assertSomeoneCanAdminister(transaction);
    const added = (role.permissions ?? []).filter((p) => !(before.permissions ?? []).includes(p));
    const removed = (before.permissions ?? []).filter((p) => !(role.permissions ?? []).includes(p));
    // People on the role pick up the change on their next request; sign them out so their menus reload.
    if (added.length || removed.length || before.scope !== role.scope) {
      await User.increment('sessionVersion', { where: { role: role.code, id: { [Op.ne]: req.user.id } }, transaction });
    }
    await audit(req, 'role.update', 'Role', role.id, { code: role.code, added, removed, scope: before.scope !== role.scope ? `${before.scope} → ${role.scope}` : undefined, requireLocation: before.requireLocation !== role.requireLocation ? role.requireLocation : undefined, name: patch.name }, transaction);
    return role;
  });
  invalidateRoles();
  ok(res, result);
}));

router.delete('/:id', requirePermission('roles.manage'), validate({ params: idParam }), asyncHandler(async (req, res) => {
  const role = await Role.findByPk(req.params.id);
  if (!role) throw notFound('Role');
  if (role.isSystem) throw badRequest('Built-in roles cannot be removed');
  if (await User.count({ where: { role: role.code } })) throw conflict('Users still hold this role: move them to another role first', 'IN_USE');
  await role.destroy();
  invalidateRoles();
  await audit(req, 'role.delete', 'Role', role.id, { code: role.code });
  ok(res, { deleted: true });
}));

export default router;
