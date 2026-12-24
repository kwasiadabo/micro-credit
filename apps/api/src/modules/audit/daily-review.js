/**
 * Morning review text: at the morning reminders job (07:00), head-office staff who can see the audit log get one text
 * about the day before — payments reversed, reversals waiting for approval, and what Suspicious activity found.
 * Nothing is sent on a quiet day. Operations settings → Text messages → "Morning review text" switches it off.
 */
import { Op } from 'sequelize';
import { addDays, displayDate } from '@mc/shared';
import { ApprovalRequest, AuditLog, Setting, User } from '../../models/index.js';
import { today } from '../../lib/time.js';
import { opsSettings } from '../ops/settings.js';
import { queueSms } from '../sms/sms.service.js';
import { findSuspicious } from './suspicious.js';

const PAYMENT_REVERSALS = ['repayment.reverse', 'group_repayment.reverse', 'loan.prior_payment_reverse', 'loan.collateral_reversed'];
const REVERSAL_KINDS = ['REPAYMENT_REVERSAL', 'GROUP_REPAYMENT_REVERSAL', 'PRIOR_PAYMENT_REVERSAL', 'COLLATERAL_REVERSAL'];
const ghs = (minor) => `GHS ${(Number(minor || 0) / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const detailsOf = (r) => (typeof r.details === 'string' ? (() => { try { return JSON.parse(r.details); } catch { return {}; } })() : r.details ?? {});

/** The text for a day, or null when there is nothing to report. */
export async function reviewText(day) {
  const start = new Date(`${day}T00:00:00Z`);
  const end = new Date(start.getTime() + 86_400_000);
  const [reversed, waiting, { findings }] = await Promise.all([
    AuditLog.findAll({ where: { action: PAYMENT_REVERSALS, createdAt: { [Op.gte]: start, [Op.lt]: end } }, attributes: ['details'], raw: true }),
    ApprovalRequest.count({ where: { kind: REVERSAL_KINDS, status: 'PENDING' } }),
    findSuspicious({ from: day, to: day }),
  ]);
  const high = findings.filter((f) => f.severity === 'high').length;
  const medium = findings.filter((f) => f.severity === 'medium').length;
  if (!reversed.length && !waiting && !high && !medium) return null;
  const amount = reversed.reduce((t, r) => t + Number(detailsOf(r).amount ?? 0), 0);
  const parts = [];
  if (reversed.length) parts.push(`${plural(reversed.length, 'payment')} reversed${amount ? ` (${ghs(amount)})` : ''}`);
  if (waiting) parts.push(`${plural(waiting, 'reversal')} waiting for approval`);
  if (high || medium) parts.push(`Suspicious activity: ${[high && `${high} to look at first`, medium && `${medium} worth checking`].filter(Boolean).join(', ')}`);
  const company = (await Setting.findByPk(1, { attributes: ['companyName'] }))?.companyName ?? 'SikaDesk';
  return `${company} review for ${displayDate(day)}: ${parts.join('; ')}. See SikaDesk, Audit log.`.slice(0, 320);
}

/** Send the morning review for yesterday (once a day: the dedupe key stops a repeat). */
export async function morningReview(day = addDays(today(), -1)) {
  const { sms } = await opsSettings();
  if (!sms.enabled || sms.morningReview === false) return null;
  const { roleCodesWith, roleOf } = await import('../../lib/roles.js');
  const to = (await User.findAll({ where: { role: await roleCodesWith('audit.view'), active: true, phone: { [Op.ne]: null } }, attributes: ['id', 'name', 'phone', 'role'] }))
    .filter((u) => roleOf(u.role).scope === 'COMPANY' && String(u.phone).trim());
  if (!to.length) return { texts: 0 };
  const body = await reviewText(day);
  if (!body) return { texts: 0 };
  let texts = 0;
  for (const u of to) {
    const m = await queueSms({ customer: { id: null, firstName: u.name, phone: u.phone, smsOptOut: false }, event: 'REVIEW', body, dedupeKey: `review:${day}:${u.id}` });
    if (m) texts += 1;
  }
  return { texts };
}
