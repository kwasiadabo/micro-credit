import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../../middleware/validate.js';
import { isoDate, optionalString } from '../../lib/schemas.js';
import { today } from '../../lib/time.js';
import { Backup, RestoreTest } from '../../models/index.js';
import env from '../../config/env.js';
import { requirePermission } from '../../middleware/auth.js';
import { asyncHandler, created, ok } from '../../lib/response.js';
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

/**
 * Record a restore test: a backup restored on a test server and checked (record counts, the trial balance, a
 * sample of documents). Business continuity rules ask for proof that backups can actually be restored.
 */
router.post(
  '/restore-tests',
  validate({
    body: z.object({
      backupId: z.coerce.number().int().positive().optional().nullable(),
      backupStamp: optionalString(20),
      testedOn: isoDate,
      result: z.enum(['PASSED', 'FAILED']),
      environment: z.string().trim().min(2).max(150),
      minutes: z.coerce.number().int().min(0).max(10_000).optional().nullable(),
      checks: z.string().trim().min(5, 'Say what was checked after the restore').max(1000),
      notes: optionalString(1000),
    }),
  }),
  asyncHandler(async (req, res) => {
    const b = req.body;
    if (b.testedOn > today()) throw badRequest('The test date cannot be in the future');
    if (b.backupId && !(await Backup.findByPk(b.backupId))) throw badRequest('Backup not found');
    if (!b.backupId && !b.backupStamp) throw badRequest('Choose the backup that was restored');
    const t = await RestoreTest.create({ ...b, recordedBy: req.user.id });
    await audit(req, 'backup.restore_test', 'RestoreTest', t.id, { result: t.result, testedOn: t.testedOn, backupId: t.backupId, backupStamp: t.backupStamp });
    created(res, t);
  }),
);

export default router;
