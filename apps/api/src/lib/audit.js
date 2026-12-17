import { AuditLog } from '../models/index.js';
import { requestOrigin } from './device.js';

export function audit(req, action, entityType, entityId, details, transaction) {
  return AuditLog.create(
    { userId: req.user?.id ?? null, action, entityType, entityId: entityId == null ? null : String(entityId), details, ip: req.ip, ...requestOrigin(req) },
    { transaction },
  );
}

const SECRET = /password|secret|token|apikey|api_key|pin$/i;
const plain = (v) => (v instanceof Date ? v.toISOString() : v && typeof v === 'object' ? JSON.stringify(v) : v ?? null);
/**
 * What an edit changes, for the audit trail: `{ field: { from, to } }` for each field of `patch` whose value
 * differs from `before` (a model instance or object). Secrets are recorded as changed, never their values.
 */
export function changes(before, patch) {
  const was = typeof before?.get === 'function' ? before.get({ plain: true }) : before ?? {};
  const out = {};
  for (const [k, v] of Object.entries(patch ?? {})) {
    if (v === undefined) continue;
    const from = plain(was[k]);
    const to = plain(v);
    if (String(from ?? '') === String(to ?? '')) continue;
    out[k] = SECRET.test(k) ? { from: '***', to: '***' } : { from, to };
  }
  return out;
}
