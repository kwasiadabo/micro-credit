#!/usr/bin/env node
/**
 * Decrypt a backup copied off the server (…bak.enc or …tar.gz.enc) before restoring it with deploy/restore.sh.
 *   BACKUP_ENCRYPTION_KEY=… node scripts/decrypt-backup.js backups/SikaDesk-20270101-011500.bak.enc
 * Writes the file without ".enc" next to it. A wrong key, or a damaged or altered file, is refused.
 */
import { decryptFile, sha256File } from '../src/lib/backup-crypto.js';

const [src, dst = src?.replace(/\.enc$/, '')] = process.argv.slice(2);
const key = process.env.BACKUP_ENCRYPTION_KEY;
if (!src || !src.endsWith('.enc')) { console.error('usage: node scripts/decrypt-backup.js <file.enc> [out]'); process.exit(1); }
if (!key) { console.error('Set BACKUP_ENCRYPTION_KEY to the key the backup was encrypted with.'); process.exit(1); }
try {
  await decryptFile(src, dst, key);
  console.log(`✓ ${dst}\n  SHA-256 ${await sha256File(dst)} (compare with the backup's record on the Backups page)`);
} catch (err) {
  console.error(`✗ ${err.message}`);
  process.exit(1);
}
