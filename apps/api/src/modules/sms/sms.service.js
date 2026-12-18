/**
 * Text messages to customers. Messages are queued in SmsMessages (inside the business transaction, so a
 * rolled-back payment never sends a receipt) and sent by dispatch() — straight after the request and every
 * minute by the worker. The provider is chosen by SMS_PROVIDER; 'log' records them without sending.
 *
 * Provider APIs (check against each provider's current documentation when the account is opened):
 *   hubtel   GET  https://smsc.hubtel.com/v1/messages/send?clientid&clientsecret&from&to&content
 *   mnotify  POST https://api.mnotify.com/api/sms/quick?key=API_KEY   { recipient: [..], sender, message }
 *   arkesel  POST https://sms.arkesel.com/api/v2/sms/send  header api-key   { sender, message, recipients: [..] }
 */
import { Op, fn, col } from 'sequelize';
import { addDays, fillTemplate, inQuietHours, msisdn, QUIET_EVENTS, smsParts, SMS_TYPES } from '@mc/shared';
import env from '../../config/env.js';
import logger from '../../lib/logger.js';
import { deliveryUrl, deliveryUrlShown } from './delivery.js';
import { today } from '../../lib/time.js';
import { Branch, Customer, Loan, LoanSchedule, CollectionAction, SmsMessage, Setting } from '../../models/index.js';
import { opsSettings } from '../ops/settings.js';

const ghs = (m) => (Number(m ?? 0) / 100).toLocaleString('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dmy = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '');

/** Queue a message from a template. Skipped (and recorded) when SMS is off, the customer opted out or has no valid number. */
export async function queueSms({ customer, loan = null, event, values = {}, body, dedupeKey = null, createdBy = null, hold = false }, transaction) {
  const ops = await opsSettings(transaction);
  if (dedupeKey && (await SmsMessage.findOne({ where: { dedupeKey }, transaction }))) return null;
  const setting = await Setting.findByPk(1, { attributes: ['companyName', 'phone'], transaction });
  const company = setting?.companyName ?? 'FTG';
  let text;
  if (body != null) text = body.slice(0, 640);
  else {
    // {phone}: the customer's branch, else the company. The check line tells a customer who paid and got no text
    // receipt to call the office (Operations settings → Text messages).
    const branchId = customer.branchId ?? loan?.branchId ?? null;
    const phone = (branchId && (await Branch.findByPk(branchId, { attributes: ['phone'], transaction }))?.phone) || setting?.phone || '';
    const filled = { name: customer.firstName, company, phone, ...values };
    const check = ops.sms.receiptCheck;
    const line = check?.[event] && check.text && phone ? ` ${fillTemplate(check.text, filled)}` : '';
    text = (fillTemplate(ops.sms.templates[event], filled) + line).slice(0, 640);
  }
  const phone = msisdn(customer.phone);
  const skip = !ops.sms.enabled ? 'SMS is switched off' : ops.sms.types?.[event] === false ? `Company not subscribed to ${(SMS_TYPES[event]?.[0] ?? event).toLowerCase()}` : customer.smsOptOut ? 'Customer opted out of SMS' : !phone ? 'No valid mobile number' : !text.trim() ? 'Empty message' : null;
  const msg = await SmsMessage.create(
    { customerId: customer.id, loanId: loan?.id ?? null, phone: phone ?? customer.phone ?? '', event, body: text || '-', status: skip ? 'SKIPPED' : hold ? 'REVIEW' : 'QUEUED', error: skip, dedupeKey, createdBy },
    { transaction },
  );
  // Send once the business transaction is committed (never for a rolled-back payment); held messages wait for review.
  if (!skip && !hold) {
    if (transaction?.afterCommit) transaction.afterCommit(() => dispatchSoon());
    else dispatchSoon();
  }
  return msg;
}

/** Loan-related values for the templates. */
export const loanValues = (loan, extra = {}) => ({ loanNo: loan.loanNo, balance: ghs(loan.totalOutstanding), arrears: ghs(loan.arrearsAmount), days: loan.daysPastDue, ...extra });

/** The sender ID set in Operations settings → Text messages, else the server's SMS_SENDER_ID. */
let senderCache = { at: 0, value: null };
export async function senderId() {
  // Read at most every 10 s: a broadcast sends hundreds in a row.
  if (Date.now() - senderCache.at > 10_000) senderCache = { at: Date.now(), value: (await opsSettings()).sms.senderId || null };
  return senderCache.value || env.SMS_SENDER_ID;
}
/** Settings changed: the next text uses the new sender ID at once. */
export const forgetSender = () => { senderCache = { at: 0, value: null }; };

/** Nalo Solutions error codes (the API returns 1701 for a message accepted). */
const NALO_ERRORS = {
  1702: 'a required parameter was missing', 1703: 'wrong username or password', 1704: 'invalid type', 1705: 'invalid message', 1706: 'invalid destination number',
  1707: 'sender ID not approved', 1708: 'invalid dlr value', 1709: 'user validation failed', 1710: 'Nalo internal error', 1025: 'insufficient credit', 1026: 'insufficient credit (reseller)',
};

/** 233XXXXXXXXX → 0XXXXXXXXX (Nalo delivers the local form; see NALO_NUMBER_FORMAT). */
export const naloNumber = (to, format = env.NALO_NUMBER_FORMAT) => (format === 'local' && /^233\d{9}$/.test(to) ? `0${to.slice(3)}` : to);

/** Nalo Solutions: an auth key, or username and password (NALO_API picks the GET or the JSON call). */
export async function sendNalo(to, body) {
  const { status, ref, text, httpStatus } = await naloRequest(to, body);
  if (status !== '1701') throw new Error(`Nalo ${status || httpStatus}: ${NALO_ERRORS[status] ?? text.slice(0, 160)}`);
  return { providerRef: ref ? String(ref).slice(0, 120) : 'nalo' };
}

/** GET address: https://host/smsbackend/Resl_Nalo -> https://host/smsbackend/clientapi/Resl_Nalo/send-message/ */
export const naloGetUrl = (base = env.NALO_BASE_URL) => `${base.replace(/\/$/, '').replace(/\/([^/]+)$/, '/clientapi/$1')}/send-message/`;

/** One request to Nalo, with its reply as received (the SMS check shows it). */
/** 233241234567 -> 0241***567: enough to find the message, not the whole number. */
export const maskPhone = (n) => String(n ?? '').replace(/^(\d*?)(\d{4})\d{3}(\d{3})$/, (_m, a, b, c) => `${a}${b}***${c}`);

/** One request to Nalo, logged (time, reply code, job id or the network error; never the key or the text). */
async function naloRequest(to, body) {
  const started = Date.now();
  const log = { provider: 'nalo', api: env.NALO_API, to: maskPhone(naloNumber(to)) };
  try {
    const r = await naloCall(to, body);
    const fields = { ...log, http: r.httpStatus, code: r.status || null, jobId: r.ref, ms: Date.now() - started, sender: r.sender, deliveryReports: r.callback };
    if (r.status === '1701') logger.info(fields, 'Nalo accepted SMS');
    else logger.warn({ ...fields, reply: r.text.slice(0, 200) }, 'Nalo refused SMS');
    return r;
  } catch (err) {
    logger.warn({ ...log, ms: Date.now() - started, error: err.message, cause: err.cause?.code ?? err.cause?.message ?? null, host: new URL(env.NALO_API === 'json' ? env.NALO_BASE_URL : naloGetUrl()).host }, 'Nalo could not be reached');
    throw err;
  }
}

async function naloCall(to, body) {
  if (!env.NALO_AUTH_KEY && !(env.NALO_USERNAME && env.NALO_PASSWORD)) throw new Error('Nalo: set NALO_AUTH_KEY, or NALO_USERNAME and NALO_PASSWORD');
  const auth = env.NALO_AUTH_KEY ? { key: env.NALO_AUTH_KEY } : { username: env.NALO_USERNAME, password: env.NALO_PASSWORD };
  const sender = await senderId();
  const callback = deliveryUrl();
  let res;
  if (env.NALO_API === 'json') {
    res = await fetch(`${env.NALO_BASE_URL.replace(/\/$/, '')}/send-message/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...auth, msisdn: naloNumber(to), message: body, sender_id: sender, ...(callback && { callback_url: callback, dlr: 1 }) }),
      signal: AbortSignal.timeout(15_000),
    });
  } else {
    // The documented call for delivery reports: dlr=1 and callback_url (see delivery.js).
    const q = new URLSearchParams({ ...auth, type: '0', destination: naloNumber(to), dlr: '1', source: sender, message: body, ...(callback && { callback_url: callback }) });
    res = await fetch(`${naloGetUrl()}?${q}`, { signal: AbortSignal.timeout(15_000) });
  }
  const text = (await res.text()).trim();
  let status;
  let ref = null;
  try {
    const j = JSON.parse(text);
    status = String(j.status ?? j.code ?? '');
    ref = j.job_id ?? null;
  } catch {
    // Plain replies: "1701|233XXXXXXXXX|job id" when accepted, "1706:Invalid Destination" when not.
    status = text.match(/^\d{4}/)?.[0] ?? '';
    if (status === '1701') ref = text.split('|')[2]?.trim() || null;
  }
  return { status, ref, text, httpStatus: res.status, sender, callback: !!callback };
}

/** What the server is set up to send with (never the keys themselves). */
export async function smsSetup() {
  const nalo = env.SMS_PROVIDER === 'nalo';
  return {
    provider: env.SMS_PROVIDER,
    senderId: await senderId(),
    ...(nalo && {
      numberFormat: env.NALO_NUMBER_FORMAT,
      address: env.NALO_API === 'json' ? `${env.NALO_BASE_URL.replace(/\/$/, '')}/send-message/ (JSON)` : `${naloGetUrl()} (GET)`,
      credentials: env.NALO_AUTH_KEY ? 'auth key' : env.NALO_USERNAME && env.NALO_PASSWORD ? 'username and password' : 'missing',
      deliveryReports: deliveryUrlShown() ?? null,
    }),
    ...(!nalo && env.SMS_PROVIDER !== 'log' && { credentials: env.SMS_API_KEY ? 'API key set' : 'missing' }),
  };
}

/**
 * SMS check: send one text now, straight to the provider (not through the outbox), and report exactly what
 * happened — the provider's own reply, or why the request failed — along with the outbox's recent record.
 */
export async function testSms(to, body) {
  const number = msisdn(to);
  const setup = await smsSetup();
  const result = { setup, numberSentAs: null, accepted: false, reply: null, error: null, ms: 0 };
  const started = Date.now();
  if (!number) result.error = 'Not a valid Ghana mobile number';
  else if (env.SMS_PROVIDER === 'log') result.error = 'No SMS provider is set on the server (SMS_PROVIDER is "log"), so nothing is ever sent';
  else {
    try {
      if (env.SMS_PROVIDER === 'nalo') {
        result.numberSentAs = naloNumber(number);
        const r = await naloRequest(number, body);
        result.reply = `HTTP ${r.httpStatus}: ${r.text.slice(0, 300)}`;
        result.accepted = r.status === '1701';
        // Kept in the outbox, so its delivery report has a message to land on.
        if (result.accepted) await SmsMessage.create({ phone: number, event: 'TEST', body: String(body).slice(0, 640), status: 'SENT', provider: 'nalo', providerRef: r.ref ? String(r.ref).slice(0, 120) : 'nalo', sentAt: new Date(), attempts: 1 });
        if (!result.accepted) result.error = `Nalo ${r.status || r.httpStatus}: ${NALO_ERRORS[r.status] ?? 'not accepted'}`;
      } else {
        result.numberSentAs = number;
        const r = await send({ phone: number, body, event: 'TEST' });
        result.accepted = true;
        result.reply = `Accepted (${r.providerRef})`;
      }
    } catch (err) {
      // e.g. the server cannot reach the provider (no internet, DNS, firewall) or the request timed out.
      result.error = [err.message, err.cause?.code ?? err.cause?.message].filter(Boolean).join(' — ');
    }
  }
  result.ms = Date.now() - started;
  const since = addDays(today(), -7);
  const counts = await SmsMessage.findAll({ attributes: ['status', [fn('COUNT', col('id')), 'n']], where: { createdAt: { [Op.gte]: since } }, group: ['status'], raw: true });
  result.lastWeek = Object.fromEntries(counts.map((c) => [c.status, Number(c.n)]));
  result.recentProblems = (await SmsMessage.findAll({ where: { status: { [Op.in]: ['FAILED', 'QUEUED', 'SKIPPED'] }, error: { [Op.ne]: null } }, order: [['id', 'DESC']], limit: 5 })).map((m) => ({ id: m.id, at: m.createdAt, status: m.status, phone: m.phone, error: m.error, attempts: m.attempts }));
  const lastSent = await SmsMessage.findOne({ where: { status: 'SENT' }, order: [['id', 'DESC']] });
  result.lastSent = lastSent && { at: lastSent.sentAt, phone: lastSent.phone, provider: lastSent.provider, providerRef: lastSent.providerRef, delivery: lastSent.delivery, deliveryNote: lastSent.deliveryNote };
  // What the provider reported for last week's sent messages (no report: delivery is null).
  const reports = await SmsMessage.findAll({ attributes: ['delivery', [fn('COUNT', col('id')), 'n']], where: { status: 'SENT', createdAt: { [Op.gte]: since } }, group: ['delivery'], raw: true });
  result.deliveryLastWeek = Object.fromEntries(reports.map((c) => [c.delivery ?? 'NONE', Number(c.n)]));
  result.enabled = (await opsSettings()).sms.enabled;
  return result;
}

async function send(msg) {
  const to = msg.phone;
  if (env.SMS_PROVIDER === 'log') {
    logger.info({ to, event: msg.event }, 'SMS (log mode, not sent)');
    return { providerRef: 'log' };
  }
  const post = (url, body, headers = {}) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(15_000) });
  let res;
  if (env.SMS_PROVIDER === 'nalo') return sendNalo(to, msg.body);
  const sender = await senderId();
  if (env.SMS_PROVIDER === 'hubtel') {
    const q = new URLSearchParams({ clientid: env.SMS_API_KEY ?? '', clientsecret: env.SMS_API_SECRET ?? '', from: sender, to, content: msg.body });
    res = await fetch(`https://smsc.hubtel.com/v1/messages/send?${q}`, { signal: AbortSignal.timeout(15_000) });
  } else if (env.SMS_PROVIDER === 'mnotify') {
    res = await post(`https://api.mnotify.com/api/sms/quick?key=${encodeURIComponent(env.SMS_API_KEY ?? '')}`, { recipient: [to], sender, message: msg.body, is_schedule: false });
  } else {
    res = await post('https://sms.arkesel.com/api/v2/sms/send', { sender, message: msg.body, recipients: [to] }, { 'api-key': env.SMS_API_KEY ?? '' });
  }
  const text = await res.text();
  if (!res.ok) throw new Error(`${env.SMS_PROVIDER} ${res.status}: ${text.slice(0, 200)}`);
  let ref = null;
  try {
    const j = JSON.parse(text);
    ref = j.messageId ?? j.MessageId ?? j.data?.id ?? j.summary?._id ?? j.data?.[0]?.id ?? null;
  } catch { /* non-JSON success */ }
  return { providerRef: ref ? String(ref).slice(0, 120) : env.SMS_PROVIDER };
}

let current = null; // the pass sending now
let again = false; // asked to send while already sending: dispatchSoon goes round once more
/** Ghana time (GMT, no daylight saving) as HH:MM. */
const ghanaTime = (now = new Date()) => now.toISOString().slice(11, 16);

/**
 * Send queued messages (up to `limit`); failures are retried up to three times. During the quiet hours
 * (Operations settings) reminders, arrears notices and broadcasts wait; receipts and payout notices still go.
 */
export async function dispatch(opts = {}) {
  // One pass at a time. A call while one runs waits for it, then sends what is still queued (messages queued after
  // that pass looked are not left waiting, and the caller sees them sent when it returns).
  while (current) {
    again = true;
    await current.catch(() => {});
  }
  current = sendPass(opts);
  try {
    return await current;
  } finally {
    current = null;
  }
}

async function sendPass({ limit = 100, now = new Date() } = {}) {
  again = false;
  let sent = 0;
  let failed = 0;
  const quiet = inQuietHours(ghanaTime(now), (await opsSettings()).sms?.quietHours);
  const batch = await SmsMessage.findAll({ where: { status: 'QUEUED', attempts: { [Op.lt]: 3 }, ...(quiet && { event: { [Op.notIn]: QUIET_EVENTS } }) }, order: [['id', 'ASC']], limit });
  for (const m of batch) {
    // How many texts it takes (a long message is two or more), for the company's monthly allowance.
    const parts = Math.max(smsParts(m.body).parts, 1);
    try {
      const { providerRef } = await send(m);
      await m.update({ status: 'SENT', sentAt: new Date(), provider: env.SMS_PROVIDER, providerRef, attempts: m.attempts + 1, error: null, parts });
      sent += 1;
    } catch (err) {
      const attempts = m.attempts + 1;
      await m.update({ attempts, status: attempts >= 3 ? 'FAILED' : 'QUEUED', error: String(err.message).slice(0, 255), provider: env.SMS_PROVIDER });
      failed += 1;
    }
  }
  if (sent || failed) logger.info({ sent, failed, provider: env.SMS_PROVIDER }, 'SMS dispatch');
  return { sent, failed };
}

/** After a request that queued messages: send them without making the user wait. */
export const dispatchSoon = () => setImmediate(async () => {
  try {
    // Keep going while full batches go out (a broadcast queues many at once); the worker picks up anything left.
    for (let i = 0; i < 50; i += 1) {
      const { sent, failed } = await dispatch();
      if (sent + failed < 100 && !again) break;
    }
  } catch (err) {
    logger.error({ err }, 'SMS dispatch failed');
  }
});

/**
 * Daily: reminders the day(s) before an instalment is due, arrears notices on the configured days past due,
 * and reminders the day before a promised payment. One per loan, event and day.
 */
export async function dailyReminders(asOf = today()) {
  const ops = await opsSettings();
  if (!ops.sms.enabled) return { queued: 0 };
  let queued = 0;
  const dueDate = addDays(asOf, ops.sms.reminderDaysBefore ?? 1);
  const on = (t) => ops.sms.types?.[t] !== false; // kinds the company does not subscribe to are not prepared at all
  const dueRows = !on('DUE_REMINDER') ? [] : await LoanSchedule.findAll({ where: { dueDate, status: { [Op.ne]: 'PAID' } }, include: [{ model: Loan, as: 'loan', where: { status: 'ACTIVE' }, include: [{ model: Customer, as: 'customer' }] }] });
  for (const r of dueRows) {
    const amount = r.principalDue + r.interestDue + r.chargesDue + r.penaltyDue - r.principalPaid - r.interestPaid - r.chargesPaid - r.penaltyPaid;
    if (amount <= 0) continue;
    if (await queueSms({ customer: r.loan.customer, loan: r.loan, hold: ops.sms.reviewBulk, event: 'DUE_REMINDER', values: loanValues(r.loan, { amount: ghs(amount), dueDate: dmy(r.dueDate) }), dedupeKey: `DUE:${r.loan.id}:${asOf}` })) queued += 1;
  }
  const late = !on('ARREARS') ? [] : await Loan.findAll({ where: { status: 'ACTIVE', daysPastDue: ops.sms.arrearsDays ?? [] }, include: [{ model: Customer, as: 'customer' }] });
  for (const l of late) {
    if (await queueSms({ customer: l.customer, loan: l, hold: ops.sms.reviewBulk, event: 'ARREARS', values: loanValues(l), dedupeKey: `ARREARS:${l.id}:${asOf}` })) queued += 1;
  }
  const promises = !on('PROMISE') ? [] : await CollectionAction.findAll({ where: { promiseStatus: 'OPEN', promiseDate: addDays(asOf, 1) }, include: [{ model: Loan, as: 'loan', include: [{ model: Customer, as: 'customer' }] }] });
  for (const p of promises) {
    if (await queueSms({ customer: p.loan.customer, loan: p.loan, hold: ops.sms.reviewBulk, event: 'PROMISE', values: loanValues(p.loan, { amount: ghs(p.promiseAmount), dueDate: dmy(p.promiseDate) }), dedupeKey: `PROMISE:${p.id}` })) queued += 1;
  }
  return { queued };
}

export { ghs, dmy };
