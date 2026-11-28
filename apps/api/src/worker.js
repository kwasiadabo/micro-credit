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

const connection = new IORedis(env.REDIS_URL, { maxRetriesPerRequest: null });
const queue = new Queue('eod', { connection });

await sequelize.authenticate();
await queue.upsertJobScheduler('daily-eod', { pattern: env.EOD_CRON, tz: env.TZ_BUSINESS }, { name: 'run-eod', opts: { attempts: 3, backoff: { type: 'exponential', delay: 60_000 } } });

const worker = new Worker('eod', async () => runEod(), { connection, concurrency: 1 });
worker.on('completed', (job, run) => logger.info({ jobId: job.id, runDate: run?.runDate }, 'EOD job completed'));
worker.on('failed', (job, err) => logger.error({ jobId: job?.id, err }, 'EOD job failed'));
logger.info({ cron: env.EOD_CRON, tz: env.TZ_BUSINESS }, 'EOD worker started');

const shutdown = async () => {
  await worker.close();
  await queue.close();
  await connection.quit();
  await sequelize.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
