/**
 * Idempotency: a save sent twice is done once.
 *
 * The web app sends an `Idempotency-Key` header with every save (one key per attempt the user makes). The first
 * request with a key is done as usual and its answer kept; the same key again (a double click, a slow network, a
 * retry) gets that same answer back, marked `Idempotent-Replayed: true`, and changes nothing: no second payment, no
 * second receipt number. While the first is still being done a repeat is refused (409 ALREADY_PROCESSING); the same
 * key with a different request is refused (422). Server errors (5xx) are not kept, so a retry can still succeed.
 * Keys are per user and kept for 2 days (see purgeIdempotencyKeys).
 */
import crypto from 'node:crypto';
import { Op, UniqueConstraintError } from 'sequelize';
import { IdempotencyKey } from '../models/index.js';
import { AppError, conflict } from '../lib/errors.js';
import logger from '../lib/logger.js';

const WRITES = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const KEY = /^[A-Za-z0-9_:.-]{8,80}$/;
const KEEP_DAYS = 2;

const hashOf = (req) => crypto.createHash('sha256').update(`${req.method} ${req.originalUrl}\n${JSON.stringify(req.body ?? null)}`).digest('hex');

export function idempotency(req, res, next) {
  const key = req.get('Idempotency-Key');
  if (!key || !WRITES.has(req.method) || !req.user) return next();
  if (!KEY.test(key)) return next(new AppError(400, 'BAD_IDEMPOTENCY_KEY', 'Idempotency-Key must be 8 to 80 letters, digits or - _ : .'));
  run(req, res, next, key).catch(next);
}

async function run(req, res, next, key) {
  const bodyHash = hashOf(req);
  let row;
  try {
    row = await IdempotencyKey.create({ userId: req.user.id, idemKey: key, method: req.method, path: req.originalUrl.slice(0, 300), bodyHash });
  } catch (err) {
    if (!(err instanceof UniqueConstraintError)) throw err;
    const first = await IdempotencyKey.findOne({ where: { userId: req.user.id, idemKey: key } });
    if (!first) throw conflict('This is already being saved. Wait a moment and look again.', 'ALREADY_PROCESSING');
    if (first.bodyHash !== bodyHash) throw new AppError(422, 'IDEMPOTENCY_MISMATCH', 'This save key was already used for something else. Try again.');
    if (first.statusCode == null) throw conflict('This is already being saved. Wait a moment and look again.', 'ALREADY_PROCESSING');
    res.set('Idempotent-Replayed', 'true');
    return res.status(first.statusCode).json(first.response ? JSON.parse(first.response) : null);
  }

  // Keep the answer before it goes out, so a repeat arriving the moment after gets it too.
  let kept = false;
  const json = res.json.bind(res);
  res.json = (body) => {
    if (res.statusCode >= 500) return json(body);
    kept = true;
    row.update({ statusCode: res.statusCode, response: JSON.stringify(body) })
      .catch((err) => { kept = false; logger.error({ err, key }, 'idempotency: could not keep the answer'); })
      .finally(() => json(body));
    return res;
  };
  // A server error, an answer that isn't JSON or a dropped connection: forget the key so it can be tried again.
  res.on('close', () => {
    if (!kept) row.destroy().catch((err) => logger.error({ err, key }, 'idempotency: could not release the key'));
  });
  next();
}

/** Forget keys older than KEEP_DAYS (run daily). */
export const purgeIdempotencyKeys = () => IdempotencyKey.destroy({ where: { createdAt: { [Op.lt]: new Date(Date.now() - KEEP_DAYS * 86_400_000) } } });
