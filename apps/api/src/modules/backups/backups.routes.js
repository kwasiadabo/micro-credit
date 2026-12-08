import { Router } from 'express';
import env from '../../config/env.js';
import { requirePermission } from '../../middleware/auth.js';
import { asyncHandler, ok } from '../../lib/response.js';
import { badRequest, conflict } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { BACKUP_QUEUE, queue } from '../../lib/queue.js';
import { backupRunning, backupStatus, runBackup } from './backup.service.js';

const router = Router();
router.use(requirePermission('backups.manage'));

/** Settings (never the storage keys), the last good backup, problems to warn about, and the last 30 runs. */
router.get('/', asyncHandler(async (_req, res) => ok(res, await backupStatus())));

/** Just enough for the warning banner. */
router.get('/health', asyncHandler(async (_req, res) => {
  const s = await backupStatus();
  ok(res, { healthy: s.healthy, problems: s.problems, lastOkAt: s.lastOk?.finishedAt ?? null, running: !!s.running });
}));

/** Back up now: the worker takes it straight away (tests run it in-process). */
router.post('/run', asyncHandler(async (req, res) => {
  if (!env.BACKUP_ENABLED) throw badRequest('Backups are switched off on the server (BACKUP_ENABLED). Ask whoever runs the server to turn them on.');
  if (await backupRunning()) throw conflict('A backup is already running. It will appear in the list when it finishes.', 'BACKUP_RUNNING');
  await audit(req, 'backup.request', 'Backup', null, {});
  if (env.isTest) return ok(res, { queued: false, backup: await runBackup({ trigger: 'MANUAL', userId: req.user.id }) });
  await queue(BACKUP_QUEUE).add('backup', { trigger: 'MANUAL', userId: req.user.id }, { jobId: `backup-manual-${Date.now()}`, removeOnComplete: 50, removeOnFail: 50 });
  ok(res, { queued: true });
}));

export default router;
