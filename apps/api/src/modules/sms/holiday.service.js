/**
 * Holiday greetings (cron, 08:00 business time): on every public holiday in Calendar & holidays, one text to all
 * active customers (and staff, if chosen) — sent as a broadcast so it shows under Broadcast SMS with its progress.
 *
 *   - "Every year" holidays match on day and month; others on the exact date.
 *   - A holiday can carry its own message, or be set to send nothing.
 *   - Each holiday is greeted at most once (Broadcasts.holidayDate), however often the job runs.
 *   - Blacklisted and opted-out customers, and numbers that cannot receive SMS, are left out as for any broadcast.
 */
import { Op } from 'sequelize';
import { fillTemplate } from '@mc/shared';
import logger from '../../lib/logger.js';
import { today } from '../../lib/time.js';
import { Broadcast, Holiday } from '../../models/index.js';
import { opsSettings } from '../ops/settings.js';
import { sendBroadcast } from './broadcast.service.js';

/** The holiday falling on a date (an exact-date entry wins over an "every year" one). */
export async function holidayOn(date) {
  const rows = await Holiday.findAll({ where: { [Op.or]: [{ date }, { recurring: true }] }, order: [['recurring', 'ASC'], ['id', 'ASC']] });
  return rows.find((h) => h.date === date) ?? rows.find((h) => h.recurring && h.date.slice(5) === date.slice(5)) ?? null;
}

// The scheduler acts as the system: it reaches the whole company and is recorded as "system" in the audit log.
const SYSTEM = { user: { id: null, name: 'System', scope: 'COMPANY', permissions: [] }, ip: 'scheduler', headers: {} };

export async function holidayGreetings(asOf = today()) {
  const ops = await opsSettings();
  const cfg = ops.sms.holidayGreetings ?? {};
  if (!ops.sms.enabled || !cfg.enabled) return { sent: false, reason: 'Holiday greetings are switched off' };
  const holiday = await holidayOn(asOf);
  if (!holiday) return { sent: false, reason: 'Not a holiday' };
  if (!holiday.greet) return { sent: false, reason: `No greeting set for ${holiday.name}` };
  if (await Broadcast.findOne({ where: { holidayDate: asOf } })) return { sent: false, reason: `${holiday.name} has already been greeted` };
  // {holiday} is filled now; {name} and {company} per person by the broadcast.
  const message = fillTemplate(holiday.greeting?.trim() || cfg.template, { holiday: holiday.name }).slice(0, 480);
  const audience = { customers: { loans: 'ALL', status: 'ACTIVE' }, staff: cfg.staff ? { roles: [] } : null, holiday: { date: asOf, name: holiday.name } };
  try {
    const r = await sendBroadcast(SYSTEM, { message, audience }, { holidayDate: asOf });
    logger.info({ holiday: holiday.name, total: r.total }, 'holiday greetings queued');
    return { sent: true, holiday: holiday.name, ...r };
  } catch (err) {
    if (/Nobody to send to/.test(err.message)) return { sent: false, reason: err.message };
    throw err;
  }
}

/** The next holiday from a date (today included) and what would be sent, for the settings page. */
export async function nextHolidayGreeting(asOf = today()) {
  const ops = await opsSettings();
  const cfg = ops.sms.holidayGreetings ?? {};
  for (let i = 0; i < 370; i += 1) {
    const d = new Date(`${asOf}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + i);
    const date = d.toISOString().slice(0, 10);
    const h = await holidayOn(date);
    if (!h || !h.greet) continue;
    const done = await Broadcast.findOne({ where: { holidayDate: date }, attributes: ['id', 'recipients'] });
    return { date, holiday: h.name, holidayId: h.id, message: fillTemplate(h.greeting?.trim() || cfg.template, { holiday: h.name }), custom: !!h.greeting?.trim(), sent: done ? { broadcastId: done.id, recipients: done.recipients } : null };
  }
  return null;
}
