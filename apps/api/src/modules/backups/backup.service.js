/**
 * Automatic backups, run by the worker (nightly at BACKUP_CRON, or when an administrator asks for one).
 *
 *   1. SQL Server writes a full, checksummed backup of the database into BACKUP_SQL_DIR (the folder as SQL
 *      Server sees it). The app's database login owns the database, which is enough to back it up.
 *   2. The worker finds the same file in BACKUP_DIR (the same folder, mounted into the worker) and adds an
 *      archive of the uploaded files (customer documents and photos, vouchers, the logo).
 *   3. If an S3-compatible bucket is set up (BACKUP_S3_*), both files are copied off the server and the copy's
 *      size is checked against the original.
 *   4. Old files are removed: on the server after BACKUP_KEEP_DAYS, in the bucket after BACKUP_S3_KEEP_DAYS.
 *
 * File names match deploy/backup.sh and deploy/restore.sh: <DB_NAME>-<stamp>.bak and uploads-<stamp>.tar.gz.
 * Every run is recorded in Backups, so the administrators' page and banner show whether backups are working.
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { Op, Sequelize } from 'sequelize';
import tedious from 'tedious';
import { DeleteObjectsCommand, HeadObjectCommand, ListObjectsV2Command, S3Client } from '@aws-sdk/client-s3';
import { Upload } from '@aws-sdk/lib-storage';
import env from '../../config/env.js';
import logger from '../../lib/logger.js';
import { Backup, User } from '../../models/index.js';

const HOUR = 3_600_000;
/** A backup is overdue when none has succeeded for this long (a day plus a margin for a slow night). */
export const STALE_HOURS = 26;
/** A run still marked RUNNING after this long was interrupted (worker restarted, server lost power). */
const STUCK_HOURS = 6;

export const offsiteConfigured = () => Boolean(env.BACKUP_S3_BUCKET && env.BACKUP_S3_ACCESS_KEY_ID && env.BACKUP_S3_SECRET_ACCESS_KEY);

let s3;
const s3Client = () =>
  (s3 ??= new S3Client({
    region: env.BACKUP_S3_REGION,
    ...(env.BACKUP_S3_ENDPOINT && { endpoint: env.BACKUP_S3_ENDPOINT }),
    forcePathStyle: env.BACKUP_S3_FORCE_PATH_STYLE,
    credentials: { accessKeyId: env.BACKUP_S3_ACCESS_KEY_ID, secretAccessKey: env.BACKUP_S3_SECRET_ACCESS_KEY },
  }));

/** Its own connection with no request time limit: a large database can take minutes to back up. */
let backupDb;
const db = () =>
  (backupDb ??= new Sequelize(env.DB_NAME, env.DB_USER, env.DB_PASSWORD, {
    dialect: 'mssql',
    dialectModule: tedious,
    host: env.DB_HOST,
    port: env.DB_PORT,
    logging: false,
    pool: { max: 1, min: 0, idle: 10_000 },
    dialectOptions: { options: { encrypt: env.DB_ENCRYPT, trustServerCertificate: env.DB_TRUST_SERVER_CERT, useUTC: true, requestTimeout: 0 } },
  }));

/** 20261208-011500 in business time, as in the file names. */
export function stampOf(at = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: env.TZ_BUSINESS, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(at).map((x) => [x.type, x.value]));
  return `${p.year}${p.month}${p.day}-${p.hour}${p.minute}${p.second}`;
}

const sqlString = (s) => s.replaceAll("'", "''");
const sqlName = (s) => `[${s.replaceAll(']', ']]')}]`;
const describe = (err) => (err?.original?.message ?? err?.message ?? String(err)).slice(0, 900);

async function backupDatabase(file) {
  const target = `${env.BACKUP_SQL_DIR.replace(/\/+$/, '')}/${file}`;
  await db().query(`BACKUP DATABASE ${sqlName(env.DB_NAME)} TO DISK = N'${sqlString(target)}' WITH INIT, CHECKSUM, NAME = N'SikaDesk ${sqlString(file)}'`);
  const local = path.join(env.BACKUP_DIR, file);
  try {
    const st = await fsp.stat(local);
    await (await fsp.open(local, 'r')).close(); // readable by the worker, not just listed
    return st.size;
  } catch (err) {
    if (err.code === 'ENOENT') throw new Error(`SQL Server wrote the backup to ${target}, but the worker cannot find it in ${env.BACKUP_DIR}. BACKUP_SQL_DIR and BACKUP_DIR must be the same folder (one volume mounted into both containers).`);
    if (err.code === 'EACCES') throw new Error(`The worker cannot read ${local}. The backup folder must belong to group 1000 with the setgid bit (chmod 2770); see the deployment guide.`);
    throw err;
  }
}

async function archiveUploads(file) {
  const from = path.resolve(env.UPLOAD_DIR);
  if (!fs.existsSync(from)) await fsp.mkdir(from, { recursive: true });
  const out = path.join(env.BACKUP_DIR, file);
  await new Promise((resolve, reject) => {
    const tar = spawn('tar', ['-czf', out, '-C', from, '.'], { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    tar.stderr.on('data', (d) => { stderr += d; });
    tar.on('error', reject);
    tar.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`Archiving the uploaded files failed: ${stderr.trim() || `tar exited with ${code}`}`))));
  });
  return (await fsp.stat(out)).size;
}

async function copyOffsite(file, size) {
  const Key = `${env.BACKUP_S3_PREFIX}${file}`;
  await new Upload({ client: s3Client(), params: { Bucket: env.BACKUP_S3_BUCKET, Key, Body: fs.createReadStream(path.join(env.BACKUP_DIR, file)) }, queueSize: 2, partSize: 16 * 1024 * 1024 }).done();
  const head = await s3Client().send(new HeadObjectCommand({ Bucket: env.BACKUP_S3_BUCKET, Key }));
  if (Number(head.ContentLength) !== size) throw new Error(`The copy of ${file} in the bucket is ${head.ContentLength} bytes, not ${size}`);
  return Key;
}

const ours = (name) => new RegExp(`^(${env.DB_NAME.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}-\\d{8}-\\d{6}\\.bak|uploads-\\d{8}-\\d{6}\\.tar\\.gz)$`).test(name);

/** Delete this app's backup files on the server older than BACKUP_KEEP_DAYS. */
export async function pruneLocal(now = Date.now()) {
  const cutoff = now - env.BACKUP_KEEP_DAYS * 24 * HOUR;
  let removed = 0;
  for (const name of await fsp.readdir(env.BACKUP_DIR)) {
    if (!ours(name)) continue;
    const full = path.join(env.BACKUP_DIR, name);
    const st = await fsp.stat(full);
    if (st.mtimeMs < cutoff) {
      await fsp.unlink(full);
      removed += 1;
    }
  }
  return removed;
}

/** Delete this app's backups in the bucket older than BACKUP_S3_KEEP_DAYS (0 = keep them all). */
export async function pruneRemote(now = Date.now()) {
  if (!offsiteConfigured() || env.BACKUP_S3_KEEP_DAYS === 0) return 0;
  const cutoff = now - env.BACKUP_S3_KEEP_DAYS * 24 * HOUR;
  const old = [];
  let ContinuationToken;
  do {
    const page = await s3Client().send(new ListObjectsV2Command({ Bucket: env.BACKUP_S3_BUCKET, Prefix: env.BACKUP_S3_PREFIX, ContinuationToken }));
    for (const o of page.Contents ?? []) if (ours(o.Key.slice(env.BACKUP_S3_PREFIX.length)) && new Date(o.LastModified).getTime() < cutoff) old.push({ Key: o.Key });
    ContinuationToken = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (ContinuationToken);
  for (let i = 0; i < old.length; i += 1000) await s3Client().send(new DeleteObjectsCommand({ Bucket: env.BACKUP_S3_BUCKET, Delete: { Objects: old.slice(i, i + 1000), Quiet: true } }));
  return old.length;
}

/** Marks runs that never finished (the worker was stopped mid-way) as failed. */
async function closeStuckRuns() {
  await Backup.update(
    { status: 'FAILED', finishedAt: new Date(), error: 'Interrupted: the run did not finish (the worker or server stopped).' },
    { where: { status: 'RUNNING', startedAt: { [Op.lt]: new Date(Date.now() - STUCK_HOURS * HOUR) } } },
  );
}

export async function backupRunning() {
  await closeStuckRuns();
  return Backup.findOne({ where: { status: 'RUNNING' }, order: [['id', 'DESC']] });
}

/** One full backup. Never throws: the outcome is recorded on the Backup row, which is returned. */
export async function runBackup({ trigger = 'SCHEDULED', userId = null } = {}) {
  if (await backupRunning()) {
    logger.warn('backup skipped: another backup is still running');
    return null;
  }
  const stamp = stampOf();
  const run = await Backup.create({ trigger, requestedBy: userId, status: 'RUNNING', startedAt: new Date(), stamp, offsite: offsiteConfigured() ? 'PENDING' : 'OFF' });
  const dbFile = `${env.DB_NAME}-${stamp}.bak`;
  const uploadsFile = `uploads-${stamp}.tar.gz`;
  try {
    await fsp.mkdir(env.BACKUP_DIR, { recursive: true }).catch(() => {});
    const dbBytes = await backupDatabase(dbFile);
    await run.update({ dbFile, dbBytes });
    const uploadsBytes = await archiveUploads(uploadsFile);
    await run.update({ uploadsFile, uploadsBytes });
    if (offsiteConfigured()) {
      try {
        const keys = [await copyOffsite(dbFile, dbBytes), await copyOffsite(uploadsFile, uploadsBytes)];
        await run.update({ offsite: 'OK', offsiteDetail: `Copied to ${env.BACKUP_S3_BUCKET}: ${keys.join(', ')}` });
      } catch (err) {
        logger.error({ err }, 'backup: copy off the server failed');
        await run.update({ offsite: 'FAILED', offsiteDetail: `Copy off the server failed: ${describe(err)}`.slice(0, 500) });
      }
    }
    await run.update({ status: 'OK', finishedAt: new Date() });
    logger.info({ stamp, dbBytes, uploadsBytes, offsite: run.offsite }, 'backup complete');
  } catch (err) {
    logger.error({ err }, 'backup failed');
    await run.update({ status: 'FAILED', finishedAt: new Date(), error: describe(err), ...(run.offsite === 'PENDING' && { offsite: 'OFF' }) });
  }
  // Tidy up whatever the outcome; a failure here does not undo a good backup.
  await pruneLocal().catch((err) => logger.warn({ err }, 'backup: could not remove old files on the server'));
  await pruneRemote().catch((err) => logger.warn({ err }, 'backup: could not remove old copies in the bucket'));
  return run.reload();
}

/** "Every day at 01:15" from a six-field cron like "0 15 1 * * *"; otherwise the cron itself. */
export function scheduleText(cron = env.BACKUP_CRON) {
  const f = cron.trim().split(/\s+/);
  const [, min, hour, dom, mon, dow] = f.length === 6 ? f : ['0', ...f];
  if (/^\d+$/.test(min) && /^\d+$/.test(hour) && dom === '*' && mon === '*' && dow === '*') return `Every day at ${hour.padStart(2, '0')}:${min.padStart(2, '0')}`;
  return `Cron: ${cron}`;
}

/** What the administrators' page and the warning banner show. */
export async function backupStatus() {
  await closeStuckRuns();
  const [lastOk, last, running, recent] = await Promise.all([
    Backup.findOne({ where: { status: 'OK' }, order: [['id', 'DESC']] }),
    Backup.findOne({ where: { status: { [Op.ne]: 'RUNNING' } }, order: [['id', 'DESC']] }),
    Backup.findOne({ where: { status: 'RUNNING' }, order: [['id', 'DESC']] }),
    Backup.findAll({ order: [['id', 'DESC']], limit: 30, include: [{ model: User, as: 'requester', attributes: ['id', 'name'] }] }),
  ]);
  const problems = [];
  if (!env.BACKUP_ENABLED) problems.push('Automatic backups are switched off on the server (BACKUP_ENABLED).');
  else if (!lastOk) problems.push('No backup has succeeded yet.');
  else if (Date.now() - new Date(lastOk.finishedAt).getTime() > STALE_HOURS * HOUR) problems.push(`No backup has succeeded in the last ${STALE_HOURS} hours.`);
  if (env.BACKUP_ENABLED && last?.status === 'FAILED') problems.push('The last backup failed.');
  if (env.BACKUP_ENABLED && !offsiteConfigured()) problems.push('Backups are not being copied off the server.');
  else if (env.BACKUP_ENABLED && last?.status === 'OK' && last.offsite === 'FAILED') problems.push('The last copy off the server failed.');
  let endpointHost = 'Amazon S3';
  try { if (env.BACKUP_S3_ENDPOINT) endpointHost = new URL(env.BACKUP_S3_ENDPOINT).host; } catch { /* shown as set */ }
  return {
    enabled: env.BACKUP_ENABLED,
    schedule: scheduleText(),
    keepDays: env.BACKUP_KEEP_DAYS,
    offsite: { configured: offsiteConfigured(), bucket: env.BACKUP_S3_BUCKET ?? null, prefix: env.BACKUP_S3_PREFIX, endpoint: endpointHost, keepDays: env.BACKUP_S3_KEEP_DAYS },
    healthy: problems.length === 0,
    problems,
    running: running ? { id: running.id, startedAt: running.startedAt, trigger: running.trigger } : null,
    lastOk,
    last,
    recent,
  };
}
