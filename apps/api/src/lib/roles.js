/**
 * Role registry: what each role may do and how far it reaches, read from the Roles table and cached.
 * The six built-in roles are created from the code's defaults the first time (and keep any later edits).
 */
import { ADMIN_LOCKED_PERMISSIONS, DEFAULT_ROLE_SCOPE, PERMISSIONS, ROLE_LABELS, ROLES, defaultPermissions } from '@mc/shared';
import { Role, Setting } from '../models/index.js';
import { forbidden } from './errors.js';

let cache = null; // Map code -> { code, name, scope, permissions, isSystem, active }
let loadedAt = 0;
const TTL = 60_000; // other API processes pick up changes within a minute

export async function ensureBuiltInRoles() {
  const existing = new Set((await Role.findAll({ attributes: ['code'], raw: true })).map((r) => r.code));
  for (const code of ROLES) {
    if (!existing.has(code)) await Role.create({ code, name: ROLE_LABELS[code], scope: DEFAULT_ROLE_SCOPE[code], permissions: defaultPermissions(code), isSystem: true, active: true, requireLocation: DEFAULT_ROLE_SCOPE[code] === 'PORTFOLIO' }).catch(() => {});
  }
  await grantNewPermissions();
}

/**
 * A permission added in a newer version goes to the built-in roles that have it by default. Settings.knownPermissions
 * remembers what has been handed out, so a permission an administrator later takes away is not given back.
 */
async function grantNewPermissions() {
  const settings = await Setting.findByPk(1);
  if (!settings) return;
  const all = Object.keys(PERMISSIONS);
  const known = settings.knownPermissions;
  if (!known) {
    // First run of this version: everything the roles were given so far counts as handed out.
    await settings.update({ knownPermissions: all.filter((p) => !LATER_PERMISSIONS.includes(p)) });
    return grantNewPermissions();
  }
  const fresh = all.filter((p) => !known.includes(p));
  if (!fresh.length) return;
  for (const role of await Role.findAll()) {
    // Built-in roles get a new permission by their defaults; a permission that only splits up what everyone could
    // already do (EVERYONE_HAD) goes to every role, custom ones included, so nobody loses access by an upgrade.
    const has = role.permissions ?? [];
    const add = fresh.filter((p) => (role.isSystem ? PERMISSIONS[p].includes(role.code) : EVERYONE_HAD.includes(p) || (SPLIT_FROM[p] && has.includes(SPLIT_FROM[p]))) && !has.includes(p));
    if (add.length) await role.update({ permissions: [...(role.permissions ?? []), ...add] });
  }
  await settings.update({ knownPermissions: all });
}

/** Permissions introduced after roles moved into the database (v15); newest last. */
const LATER_PERMISSIONS = ['loans.correct', 'sms.broadcast', 'collections.account', 'expenses.record', 'vendor.due', 'employees.view', 'employees.manage'];
/** Permissions split off an older one: a custom role that had the older one gets the new one too. */
const SPLIT_FROM = { 'employees.view': 'payroll.view', 'employees.manage': 'payroll.manage' };
/** Permissions over things every signed-in user could do before they existed. */
const EVERYONE_HAD = ['business.view'];

export async function loadRoles({ force = false } = {}) {
  if (cache && !force && Date.now() - loadedAt < TTL) return cache;
  await ensureBuiltInRoles();
  const rows = await Role.findAll({ order: [['isSystem', 'DESC'], ['name', 'ASC']] });
  cache = new Map(rows.map((r) => [r.code, { code: r.code, name: r.name, scope: r.scope, permissions: r.permissions ?? [], isSystem: r.isSystem, active: r.active, description: r.description, requireLocation: !!r.requireLocation }]));
  loadedAt = Date.now();
  return cache;
}

export const invalidateRoles = () => { cache = null; };

/** The role of a code (from the last load); an unknown or inactive role grants nothing. */
export function roleOf(code) {
  const r = cache?.get(code);
  if (r?.active) return r;
  return { code, name: code, scope: DEFAULT_ROLE_SCOPE[code] ?? 'BRANCH', permissions: [], active: false, requireLocation: false };
}

/** Codes of the roles that hold their own portfolio of customers (loan-officer style). */
export async function portfolioRoleCodes() {
  const roles = await loadRoles();
  return [...roles.values()].filter((r) => r.active && r.scope === 'PORTFOLIO').map((r) => r.code);
}

/** Codes of the active roles holding a permission. */
export async function roleCodesWith(permission) {
  const roles = await loadRoles();
  return [...roles.values()].filter((r) => r.active && r.permissions.includes(permission)).map((r) => r.code);
}

/** Adds the role's permissions, reach and name to a user object (plain). */
export async function withRole(user) {
  await loadRoles();
  const r = roleOf(user.role);
  return Object.assign(user, { permissions: r.permissions, scope: r.scope, roleName: r.name, requireLocation: r.requireLocation });
}

/** Roles that can change who may do what: the Administrator, and any role that manages users or roles. */
export function isPrivilegedRole(code) {
  return code === 'ADMIN' || ADMIN_LOCKED_PERMISSIONS.some((p) => roleOf(code).permissions.includes(p));
}

/**
 * Nobody can hand out more than they hold: the role given must not carry a permission the giver lacks, and only an
 * administrator gives the Administrator role (so an IT administrator cannot make anyone, or themselves, an administrator).
 */
export async function assertMayGrantRole(actor, code) {
  await loadRoles();
  if (code === 'ADMIN' && actor.role !== 'ADMIN') throw forbidden('Only an administrator can give someone the Administrator role');
  assertReach(actor, roleOf(code).scope, `The ${roleOf(code).name} role`);
  const missing = roleOf(code).permissions.filter((p) => !(actor.permissions ?? []).includes(p));
  if (missing.length) throw forbidden(`You cannot give the ${roleOf(code).name} role: it may do things your own role cannot (${missing.join(', ')})`);
}

/** How far each reach goes: a role's own customers, its branch, or the whole company. */
export const REACH_RANK = { PORTFOLIO: 0, BRANCH: 1, COMPANY: 2 };
const REACH_WORDS = { PORTFOLIO: 'their own customers', BRANCH: 'their branch', COMPANY: 'the whole company' };

/** Nobody hands out a wider reach than their own: a branch-level user manager cannot give a role that sees every branch. */
export function assertReach(actor, scope, what) {
  const mine = actor.scope ?? 'BRANCH';
  if ((REACH_RANK[scope] ?? 0) > (REACH_RANK[mine] ?? 0)) throw forbidden(`${what} reaches ${REACH_WORDS[scope] ?? scope}, wider than your own role (${REACH_WORDS[mine] ?? mine}): ask an administrator`);
}

/** Only an administrator may change the password, two-step sign-in, lock or access of an account that manages others. */
export async function assertMayManageAccount(actor, target) {
  await loadRoles();
  if (actor.id !== target.id && actor.role !== 'ADMIN' && isPrivilegedRole(target.role)) {
    throw forbidden('Only an administrator can change the sign-in or access of an administrator or another user manager');
  }
}
