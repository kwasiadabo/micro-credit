/**
 * SMS delivery reports. When a provider accepts a message it has not yet reached the phone: the network may still
 * refuse it (an unapproved sender ID, a switched-off or wrong number). Nalo can call us back with what happened.
 *
 *   We pass Nalo a callback address with a secret in its path (derived from JWT_SECRET, so nobody can guess it), and
 *   record the report on the message it names (by Nalo's job id, our providerRef). The report's exact shape is not
 *   documented, so the common field names are all tried; anything unreadable is logged as received.
 */
import crypto from 'node:crypto';
import env from '../../config/env.js';
import logger from '../../lib/logger.js';
import { Op } from 'sequelize';
import { msisdn } from '@mc/shared';
import { SmsMessage } from '../../models/index.js';

const token = () => crypto.createHmac('sha256', env.JWT_SECRET).update('sms-delivery-reports').digest('hex').slice(0, 32);
const PATH = '/api/v1/sms/delivery';

/** Public address the provider should call, or null when the app has no https address (e.g. a laptop). */
export function deliveryUrl() {
  const base = (env.SMS_DELIVERY_URL || env.WEB_ORIGIN || '').replace(/\/$/, '');
  if (!/^https:\/\//.test(base)) return null;
  return `${base}${PATH}/${token()}`;
}
/** The same, with the secret hidden (for the SMS check). */
export const deliveryUrlShown = () => deliveryUrl()?.replace(/[0-9a-f]{32}$/, '…');

/** A logged address with the delivery-report secret taken out (request logs must not carry it). */
export const redactDeliveryPath = (url) => (typeof url === 'string' ? url.replace(/(\/sms\/delivery\/)[^/?#]+/i, '$1[redacted]') : url);

export const validToken = (t) => typeof t === 'string' && t.length === 32 && crypto.timingSafeEqual(Buffer.from(t), Buffer.from(token()));

const pick = (o, keys) => {
  for (const k of keys) {
    const hit = Object.keys(o).find((x) => x.toLowerCase() === k);
    if (hit != null && o[hit] != null && String(o[hit]).trim() !== '') return String(o[hit]).trim();
  }
  return null;
};
const REF_KEYS = ['mid', 'job_id', 'jobid', 'message_id', 'messageid', 'msgid', 'msg_id', 'smsid', 'sms_id', 'reference', 'ref', 'id'];
const STATUS_KEYS = ['status', 'dlr_status', 'dlrstatus', 'delivery_status', 'deliverystatus', 'stat', 'state', 'dlr', 'code'];
const REASON_KEYS = ['reason', 'description', 'error', 'err', 'error_message', 'message', 'status_description', 'detail'];

const DELIVERED = /^(delivrd|delivered|delivery_?success|delivered_?to_?handset|success(ful)?)$/i;
const NOT_DELIVERED = /(undeliv|reject|expire|fail|delet|unknown|blacklist|block|invalid|err|dnd)/i;
const PHONE_KEYS = ['msisdn', 'destination', 'to', 'phone', 'recipient'];
const PENDING = /^(acceptd|accepted|enroute|pending|sent|submitted|buffered|queued)$/i;

/** What a report means: DELIVERED, NOT_DELIVERED or PENDING (null if we cannot tell: kept as OTHER, with the words). */
export function readStatus(status) {
  const s = String(status ?? '').trim();
  if (!s) return null;
  if (DELIVERED.test(s)) return 'DELIVERED';
  if (PENDING.test(s)) return 'PENDING';
  if (NOT_DELIVERED.test(s)) return 'NOT_DELIVERED';
  return null;
}

/** One report (one object), or a list of them. Returns how many messages were updated. */
export async function recordDelivery(payload) {
  const items = Array.isArray(payload) ? payload : Array.isArray(payload?.data) ? payload.data : Array.isArray(payload?.reports) ? payload.reports : [payload];
  let updated = 0;
  for (const p of items) {
    if (!p || typeof p !== 'object') continue;
    const ref = pick(p, REF_KEYS);
    const status = pick(p, STATUS_KEYS);
    const reason = pick(p, REASON_KEYS);
    const delivery = readStatus(status);
    let msg = ref && (await SmsMessage.findOne({ where: { providerRef: ref.slice(0, 120) } }));
    // Nalo's report carries its own message id ("mid"), not the job id it gave when we sent: fall back to the number,
    // the latest message sent to it in the last 3 days that has no final report yet.
    const phone = msisdn(pick(p, PHONE_KEYS));
    if (!msg && phone) {
      msg = await SmsMessage.findOne({
        where: { phone, status: 'SENT', sentAt: { [Op.gte]: new Date(Date.now() - 3 * 86_400_000) }, [Op.or]: [{ delivery: null }, { delivery: ['PENDING', 'OTHER'] }] },
        order: [['sentAt', 'DESC'], ['id', 'DESC']],
      });
    }
    if (!msg || !status) {
      logger.warn({ report: JSON.stringify(p).slice(0, 500) }, 'SMS delivery report not matched to a message');
      continue;
    }
    if (msg.delivery === 'DELIVERED' && delivery !== 'DELIVERED') continue; // a late "accepted" does not undo "delivered"
    const note = [status, reason && reason !== status ? reason : null].filter(Boolean).join(': ');
    await msg.update({ delivery: delivery ?? 'OTHER', deliveryNote: note.slice(0, 255), deliveredAt: new Date() });
    logger.info({ messageId: msg.id, jobId: ref, delivery: delivery ?? 'OTHER', note }, 'SMS delivery report');
    updated += 1;
  }
  return updated;
}
