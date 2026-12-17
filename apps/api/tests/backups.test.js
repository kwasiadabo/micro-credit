/**
 * Backups, for real: SQL Server writes the database backup into the shared folder (docker-compose.yml mounts
 * ./backups into it), the files are archived, copied to an S3-compatible bucket and checked, and old files are
 * removed. The bucket is a local MinIO (127.0.0.1:9100); without it the copy-off-the-server checks are skipped.
 */
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CreateBucketCommand, DeleteObjectsCommand, GetObjectCommand, HeadObjectCommand, ListObjectsV2Command, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import env from '../src/config/env.js';
import { Backup } from '../src/models/index.js';
import { pruneLocal, pruneRemote, runBackup, stampOf } from '../src/modules/backups/backup.service.js';
import { as, login } from './helpers.js';
import { decryptFile, sha256File } from '../src/lib/backup-crypto.js';

const DIR = path.resolve(import.meta.dirname, '../../../backups');
const S3 = { endpoint: 'http://127.0.0.1:9100', bucket: 'sikadesk-test', key: 'sikadesk' + 'test', secret: 'sikadesk' + 'test-secret-123' };
const s3 = new S3Client({ region: 'auto', endpoint: S3.endpoint, forcePathStyle: true, credentials: { accessKeyId: S3.key, secretAccessKey: S3.secret } });
let admin, manager, minio = false;
const made = new Set();

const useOffsite = (on) => Object.assign(env, on
  ? { BACKUP_S3_ENDPOINT: S3.endpoint, BACKUP_S3_BUCKET: S3.bucket, BACKUP_S3_ACCESS_KEY_ID: S3.key, BACKUP_S3_SECRET_ACCESS_KEY: S3.secret, BACKUP_S3_FORCE_PATH_STYLE: true, BACKUP_S3_PREFIX: 'test/' }
  : { BACKUP_S3_BUCKET: undefined, BACKUP_S3_ACCESS_KEY_ID: undefined, BACKUP_S3_SECRET_ACCESS_KEY: undefined });
const track = (b) => { if (b?.dbFile) made.add(b.dbFile); if (b?.uploadsFile) made.add(b.uploadsFile); return b; };

beforeAll(async () => {
  Object.assign(env, { BACKUP_ENCRYPTION_KEY: undefined, BACKUP_ENABLED: false, BACKUP_DIR: DIR, BACKUP_SQL_DIR: '/var/opt/mssql/backup', BACKUP_KEEP_DAYS: 14, BACKUP_S3_KEEP_DAYS: 90 });
  useOffsite(false);
  admin = as(await login('admin@microcredit.local', 'Admin@12345'));
  const branchId = (await admin.post('/branches', { name: 'Backup Branch' })).body.data.id;
  await admin.post('/users', { mustChangePassword: false, name: 'Bk Manager', email: 'bk.manager@test.local', role: 'BRANCH_MANAGER', branchId, password: 'Backup-pass-2026!' });
  manager = as(await login('bk.manager@test.local', 'Backup-pass-2026!'));
  try {
    await s3.send(new CreateBucketCommand({ Bucket: S3.bucket })).catch((e) => { if (!/BucketAlready/.test(e.name)) throw e; });
    minio = true;
  } catch { minio = false; }
});

afterAll(async () => {
  for (const f of made) fs.rmSync(path.join(DIR, f), { force: true });
  if (minio) {
    const all = (await s3.send(new ListObjectsV2Command({ Bucket: S3.bucket }))).Contents ?? [];
    if (all.length) await s3.send(new DeleteObjectsCommand({ Bucket: S3.bucket, Delete: { Objects: all.map((o) => ({ Key: o.Key })) } }));
  }
});

describe('backups', () => {
  it('are for administrators only', async () => {
    expect((await manager.get('/backups')).status).toBe(403);
    expect((await manager.post('/backups/run')).status).toBe(403);
    expect((await admin.get('/backups')).status).toBe(200);
  });

  it('when switched off, say so and refuse Back up now', async () => {
    const s = (await admin.get('/backups')).body.data;
    expect(s).toMatchObject({ enabled: false, healthy: false });
    expect(s.problems[0]).toMatch(/switched off/);
    expect((await admin.post('/backups/run')).status).toBe(400);
  });

  it('back up the database and uploaded files into the shared folder', async () => {
    env.BACKUP_ENABLED = true;
    const r = await admin.post('/backups/run');
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const b = track(r.body.data.backup);
    expect(b, b.error).toMatchObject({ status: 'OK', trigger: 'MANUAL', offsite: 'OFF' });
    expect(b.dbFile).toBe(`${env.DB_NAME}-${b.stamp}.bak`);
    expect(fs.statSync(path.join(DIR, b.dbFile)).size).toBe(b.dbBytes);
    expect(b.dbBytes).toBeGreaterThan(1_000_000);
    expect(fs.statSync(path.join(DIR, b.uploadsFile)).size).toBe(b.uploadsBytes);
    // Working, but not copied off the server: still a warning.
    expect(b.dbSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(b.uploadsSha256).toMatch(/^[0-9a-f]{64}$/);
    // No restore test yet: a warning until one is recorded.
    expect((await admin.get('/backups/health')).body.data.problems).toContain(`No successful restore test in the last 90 days: restore a backup on a test server and record it.`);
    expect((await admin.post('/backups/restore-tests', { backupId: b.id, testedOn: '2099-01-01', result: 'PASSED', environment: 'Test VM', checks: 'Counts match' })).status).toBe(400);
    expect((await manager.post('/backups/restore-tests', { backupId: b.id, testedOn: b.stamp.replace(/^(\d{4})(\d{2})(\d{2}).*/, '$1-$2-$3'), result: 'PASSED', environment: 'Test VM', checks: 'Counts match' })).status).toBe(403);
    const t = await admin.post('/backups/restore-tests', { backupId: b.id, testedOn: b.stamp.replace(/^(\d{4})(\d{2})(\d{2}).*/, '$1-$2-$3'), result: 'PASSED', environment: 'Test VM', minutes: 12, checks: 'Customer and loan counts match; trial balance agrees' });
    expect(t.status, JSON.stringify(t.body)).toBe(201);
    const s = (await admin.get('/backups/health')).body.data;
    expect(s.healthy).toBe(false);
    expect(s.problems).toEqual(['Backups are not being copied off the server.']);
    expect((await admin.get('/backups')).body.data.restoreTests[0]).toMatchObject({ result: 'PASSED', environment: 'Test VM' });
    expect((await admin.get('/audit?action=backup.request')).body.data.length).toBeGreaterThan(0);
  });

  it('copy both files off the server and check them; then all is well', async (ctx) => {
    if (!minio) ctx.skip();
    useOffsite(true);
    // Not encrypted: a warning.
    let b = track(await runBackup({ trigger: 'SCHEDULED' }));
    expect(b, `${b.error} ${b.offsiteDetail}`).toMatchObject({ status: 'OK', offsite: 'OK', encrypted: false });
    for (const [file, size] of [[b.dbFile, b.dbBytes], [b.uploadsFile, b.uploadsBytes]]) {
      const head = await s3.send(new HeadObjectCommand({ Bucket: S3.bucket, Key: `test/${file}` }));
      expect(Number(head.ContentLength)).toBe(size);
    }
    expect((await admin.get('/backups')).body.data.problems).toEqual(['Copies off the server are not encrypted (set BACKUP_ENCRYPTION_KEY).']);
    // Encrypted: the bucket holds only .enc files, which decrypt to the original (same SHA-256).
    env.BACKUP_ENCRYPTION_KEY = 'test-backup-key-'.repeat(3);
    b = track(await runBackup({ trigger: 'SCHEDULED' }));
    expect(b, `${b.error} ${b.offsiteDetail}`).toMatchObject({ status: 'OK', offsite: 'OK', encrypted: true });
    expect(fs.existsSync(path.join(DIR, `${b.dbFile}.enc`))).toBe(false); // only the copy travels encrypted
    const obj = await s3.send(new GetObjectCommand({ Bucket: S3.bucket, Key: `test/${b.uploadsFile}.enc` }));
    const enc = path.join(DIR, `check-${b.stamp}.enc`);
    const out = path.join(DIR, `check-${b.stamp}.tar.gz`);
    made.add(path.basename(enc)); made.add(path.basename(out));
    fs.writeFileSync(enc, Buffer.from(await obj.Body.transformToByteArray()));
    await decryptFile(enc, out, env.BACKUP_ENCRYPTION_KEY);
    expect(await sha256File(out)).toBe(b.uploadsSha256);
    const s = (await admin.get('/backups')).body.data;
    expect(s).toMatchObject({ healthy: true, problems: [], offsite: { configured: true, bucket: S3.bucket, endpoint: '127.0.0.1:9100' } });
    expect(JSON.stringify(s)).not.toContain(S3.secret); // the keys never leave the server
  });

  it('record a failed copy off the server without losing the backup', async (ctx) => {
    if (!minio) ctx.skip();
    env.BACKUP_S3_BUCKET = 'no-such-bucket-sikadesk';
    const b = track(await runBackup());
    expect(b).toMatchObject({ status: 'OK', offsite: 'FAILED' });
    expect(b.offsiteDetail).toMatch(/Copy off the server failed/);
    expect((await admin.get('/backups/health')).body.data.problems).toContain('The last copy off the server failed.');
    useOffsite(true);
  });

  it('explain a failure: the worker cannot see the folder SQL Server wrote to', async () => {
    const real = env.BACKUP_DIR;
    env.BACKUP_DIR = path.join(DIR, 'not-the-shared-folder');
    const b = await runBackup();
    env.BACKUP_DIR = real;
    fs.rmSync(path.join(DIR, 'not-the-shared-folder'), { recursive: true, force: true });
    made.add(`${env.DB_NAME}-${b.stamp}.bak`);
    expect(b.status).toBe('FAILED');
    expect(b.error).toMatch(/cannot find it in .*not-the-shared-folder.*must be the same folder/);
    expect((await admin.get('/backups/health')).body.data.problems).toContain('The last backup failed.');
  });

  it('never run two at once, and close a run that was interrupted', async () => {
    const stuck = await Backup.create({ trigger: 'SCHEDULED', status: 'RUNNING', startedAt: new Date(), stamp: stampOf() });
    expect((await admin.post('/backups/run')).status).toBe(409);
    expect(await runBackup()).toBeNull();
    await stuck.update({ startedAt: new Date(Date.now() - 7 * 3_600_000) });
    expect((await admin.get('/backups')).body.data.running).toBeNull();
    expect((await stuck.reload()).status).toBe('FAILED');
    expect(stuck.error).toMatch(/Interrupted/);
  });

  it('remove old files on the server and in the bucket, and nothing else', async (ctx) => {
    const old = `${env.DB_NAME}-20200101-011500.bak`;
    const keep = `${env.DB_NAME}-${stampOf()}.bak`;
    const other = 'notes-from-the-admin.txt';
    for (const f of [old, keep, other]) { fs.writeFileSync(path.join(DIR, f), 'x'); made.add(f); }
    const twentyDaysAgo = new Date(Date.now() - 20 * 86_400_000);
    fs.utimesSync(path.join(DIR, old), twentyDaysAgo, twentyDaysAgo);
    fs.utimesSync(path.join(DIR, other), twentyDaysAgo, twentyDaysAgo);
    expect(await pruneLocal()).toBeGreaterThanOrEqual(1);
    expect(fs.existsSync(path.join(DIR, old))).toBe(false);
    expect(fs.existsSync(path.join(DIR, keep))).toBe(true);
    expect(fs.existsSync(path.join(DIR, other))).toBe(true); // not ours: left alone

    if (!minio) ctx.skip();
    await s3.send(new PutObjectCommand({ Bucket: S3.bucket, Key: 'test/someone-elses-file.txt', Body: 'x' }));
    const before = (await s3.send(new ListObjectsV2Command({ Bucket: S3.bucket, Prefix: 'test/' }))).Contents.map((o) => o.Key);
    expect(await pruneRemote(Date.now())).toBe(0); // nothing is 90 days old yet
    expect(await pruneRemote(Date.now() + 100 * 86_400_000)).toBe(before.length - 1); // 100 days on: all ours go
    const after = (await s3.send(new ListObjectsV2Command({ Bucket: S3.bucket, Prefix: 'test/' }))).Contents.map((o) => o.Key);
    expect(after).toEqual(['test/someone-elses-file.txt']);
  });
});
