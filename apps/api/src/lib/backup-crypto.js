/**
 * Encryption of backup files sent off the server: AES-256-GCM with a key derived from BACKUP_ENCRYPTION_KEY.
 * File layout: "SKDBAK1\0" (8 bytes) | IV (12) | ciphertext | GCM tag (16). The tag proves the file was neither
 * damaged nor altered. Decrypt with `node scripts/decrypt-backup.js <file.enc> <out>` (needs the same key).
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';

const MAGIC = Buffer.from('SKDBAK1\0');
const IV = 12;
const TAG = 16;

export const backupKey = (secret) => crypto.createHash('sha256').update(String(secret)).digest();

export async function sha256File(file) {
  const h = crypto.createHash('sha256');
  await pipeline(fs.createReadStream(file), h);
  return h.digest('hex');
}

export async function encryptFile(src, dst, secret) {
  const iv = crypto.randomBytes(IV);
  const cipher = crypto.createCipheriv('aes-256-gcm', backupKey(secret), iv);
  const out = fs.createWriteStream(dst);
  out.write(Buffer.concat([MAGIC, iv]));
  await pipeline(fs.createReadStream(src), cipher, out, { end: false });
  await new Promise((resolve, reject) => out.end(cipher.getAuthTag(), (err) => (err ? reject(err) : resolve())));
  return (await fsp.stat(dst)).size;
}

export async function decryptFile(src, dst, secret) {
  const { size } = await fsp.stat(src);
  if (size < MAGIC.length + IV + TAG) throw new Error('Not an encrypted backup (too short)');
  const fh = await fsp.open(src, 'r');
  const head = Buffer.alloc(MAGIC.length + IV);
  const tag = Buffer.alloc(TAG);
  await fh.read(head, 0, head.length, 0);
  await fh.read(tag, 0, TAG, size - TAG);
  await fh.close();
  if (!head.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error('Not an encrypted SikaDesk backup');
  const decipher = crypto.createDecipheriv('aes-256-gcm', backupKey(secret), head.subarray(MAGIC.length));
  decipher.setAuthTag(tag);
  try {
    await pipeline(fs.createReadStream(src, { start: head.length, end: size - TAG - 1 }), decipher, fs.createWriteStream(dst));
  } catch (err) {
    await fsp.rm(dst, { force: true });
    throw new Error(`Could not decrypt: wrong key, or the file was damaged or altered (${err.message})`);
  }
}
