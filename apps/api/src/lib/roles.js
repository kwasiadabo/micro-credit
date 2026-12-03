/**
 * Role registry: what each role may do and how far it reaches, read from the Roles table and cached.
 * The six built-in roles are created from the code's defaults the first time (and keep any later edits).
 */
import { DEFAULT_ROLE_SCOPE, ROLE_LABELS, ROLES, defaultPermissions } from '@mc/shared';
import { Role } from '../models/index.js';

let cache = null; // Map code -> { code, name, scope, permissions, isSystem, active }
let loadedAt = 0;
const TTL = 60_000; // other API processes pick up changes within a minute

export async function ensureBuiltInRoles() {
  const existing = new Set((await Role.findAll({ attributes: ['code'], raw: true })).map((r) => r.code));
  for (const code of ROLES) {
    if (!existing.has(code)) await Role.create({ code, name: ROLE_LABELS[code], scope: DEFAULT_ROLE_SCOPE[code], permissions: defaultPermissions(code), isSystem: true, active: true }).catch(() => {});
  }
}

export async function loadRoles({ force = false } = {}) {
  if (cache && !force && Date.now() - loadedAt < TTL) return cache;
  await ensureBuiltInRoles();
  const rows = await Role.findAll({ order: [['isSystem', 'DESC'], ['name', 'ASC']] });
  cache = new Map(rows.map((r) => [r.code, { code: r.code, name: r.name, scope: r.scope, permissions: r.permissions ?? [], isSystem: r.isSystem, active: r.active, description: r.description }]));
  loadedAt = Date.now();
  return cache;
}

export const invalidateRoles = () => { cache = null; };

/** The role of a code (from the last load); an unknown or inactive role grants nothing. */
export function roleOf(code) {
  const r = cache?.get(code);
  if (r?.active) return r;
  return { code, name: code, scope: DEFAULT_ROLE_SCOPE[code] ?? 'BRANCH', permissions: [], active: false };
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
  return Object.assign(user, { permissions: r.permissions, scope: r.scope, roleName: r.name });
}
