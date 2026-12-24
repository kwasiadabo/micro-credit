/**
 * Background worker: runs end-of-day processing on a schedule (EOD_CRON, default 23:30 daily,
 * Africa/Accra). BullMQ's repeatable job guarantees one run per tick even with several workers.
 */
import { Queue, Worker } from 'bullmq';
import IORedis from 'ioredis';
import env from './config/env.js';
import logger from './lib/logger.js';
import { sequelize } from './models/index.js';
import { runEod } from './modules/eod/eod.service.js';
import { dailyReminders, dispatch } from './modules/sms/sms.service.js';
import { pollPending } from './modules/momo/momo.service.js';
import { payrollDaily } from './modules/finance/payroll.service.js';
import { holidayGreetings } from './modules/sms/holiday.service.js';
import { checkStartedPayments, vendorDaily } from './modules/vendor/vendor.service.js';
import { purgeIdempotencyKeys } from './middleware/idempotency.js';
import { runBackup } from './modules/backups/backup.service.js';
import { BACKUP_QUEUE } from './lib/queue.js';
import { sealAuditLog } from './lib/audit-chain.js';
import { eveningAccountsAlert } from './modules/collections/accounts.service.js';
import { morningReview } from './modules/audit/daily-review.js';

const connection = new IORedis(env.REDIS_URL, { maxRetriesPerRequest: null });
const queue = new Queue('eod', { connection });

await sequelize.authenticate();
await queue.upsertJobScheduler('daily-eod', { pattern: env.EOD_CRON, tz: env.TZ_BUSINESS }, { name: 'run-eod', opts: { attempts: 3, backoff: { type: 'exponential', delay: 60_000 } } });

// Every minute: send queued text messages, check pending MTN MoMo transactions and recent Paystack payments, and (once,
// at the evening time in Operations settings) text managers the loan officers yet to account for the day. Daily at 07:00: reminders.
await queue.upsertJobScheduler('every-minute', { pattern: '0 * * * * *', tz: env.TZ_BUSINESS }, { name: 'minute' });
await queue.upsertJobScheduler('daily-reminders', { pattern: '0 0 7 * * *', tz: env.TZ_BUSINESS }, { name: 'reminders' });
// Daily at 08:00: on a public holiday, greet customers (once per holiday). If the worker was down at 08:00 and
// starts later in the day (before 20:00), it greets on start-up instead.
await queue.upsertJobScheduler('holiday-greetings', { pattern: '0 0 8 * * *', tz: env.TZ_BUSINESS }, { name: 'holiday-greetings' });
const hourNow = Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hour12: false, timeZone: env.TZ_BUSINESS }).format(new Date()));
if (hourNow >= 8 && hourNow < 20) await queue.add('holiday-greetings', {}, { jobId: `holiday-greetings-startup-${Date.now()}` });

const worker = new Worker(
  'eod',
  async (job) => {
    if (job.name === 'minute') return { sms: await dispatch(), momo: await pollPending(), paystack: await checkStartedPayments().catch((err) => logger.error({ err }, 'Paystack check failed')), audit: await sealAuditLog().catch((err) => logger.error({ err }, 'audit seal failed')), accounts: await eveningAccountsAlert().catch((err) => logger.error({ err }, 'daily accounts alert failed')) };
    if (job.name === 'holiday-greetings') return holidayGreetings();
    if (job.name === 'reminders') {
      const r = await dailyReminders();
      // Payroll: prepared on its day each month; alerts to the people who approve and pay it.
      await payrollDaily().catch((err) => logger.error({ err }, 'payroll schedule failed'));
      // Software vendor: raise last month's bill on the 1st and remind the administrators.
      await vendorDaily().catch((err) => logger.error({ err }, 'vendor bill job failed'));
      await morningReview().catch((err) => logger.error({ err }, 'morning review text failed'));
      await purgeIdempotencyKeys().catch((err) => logger.error({ err }, 'idempotency key purge failed'));
      await dispatch();
      return r;
    }
    return runEod();
  },
  { connection, concurrency: 1 },
);
// Backups: nightly at BACKUP_CRON, or when an administrator clicks "Back up now". Their own queue and worker,
// so a long backup never holds up text messages or end of day.
const backupQueue = new Queue(BACKUP_QUEUE, { connection });
if (env.BACKUP_ENABLED) await backupQueue.upsertJobScheduler('daily-backup', { pattern: env.BACKUP_CRON, tz: env.TZ_BUSINESS }, { name: 'backup', data: { trigger: 'SCHEDULED' } });
else await backupQueue.removeJobScheduler('daily-backup');
const backupWorker = new Worker(BACKUP_QUEUE, async (job) => {
  const run = await runBackup({ trigger: job.data?.trigger ?? 'SCHEDULED', userId: job.data?.userId ?? null });
  return run && { id: run.id, status: run.status, offsite: run.offsite };
}, { connection, concurrency: 1, lockDuration: 10 * 60_000 });
backupWorker.on('failed', (job, err) => logger.error({ jobId: job?.id, err }, 'backup job failed'));

worker.on('completed', (job, run) => logger.info({ jobId: job.id, runDate: run?.runDate }, 'EOD job completed'));
worker.on('failed', (job, err) => logger.error({ jobId: job?.id, err }, 'EOD job failed'));
logger.info({ cron: env.EOD_CRON, tz: env.TZ_BUSINESS, backups: env.BACKUP_ENABLED ? env.BACKUP_CRON : 'off' }, 'EOD worker started');

const shutdown = async () => {
  await worker.close();
  await backupWorker.close();
  await queue.close();
  await backupQueue.close();
  await connection.quit();
  await sequelize.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
