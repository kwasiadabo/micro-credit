/**
 * Queues the API hands work to the worker through (Redis / BullMQ). Opened on first use, so an API that
 * never queues anything never connects.
 */
import { Queue } from 'bullmq';
import IORedis from 'ioredis';
import env from '../config/env.js';

let connection;
const queues = new Map();

export function queue(name) {
  connection ??= new IORedis(env.REDIS_URL, { maxRetriesPerRequest: null });
  if (!queues.has(name)) queues.set(name, new Queue(name, { connection }));
  return queues.get(name);
}

/** Backups run on their own queue so a long one never holds up text messages or end of day. */
export const BACKUP_QUEUE = 'backup';
