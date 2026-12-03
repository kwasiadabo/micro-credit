import { AuditLog } from '../models/index.js';
import { requestOrigin } from './device.js';

export function audit(req, action, entityType, entityId, details, transaction) {
  return AuditLog.create(
    { userId: req.user?.id ?? null, action, entityType, entityId: entityId == null ? null : String(entityId), details, ip: req.ip, ...requestOrigin(req) },
    { transaction },
  );
}
