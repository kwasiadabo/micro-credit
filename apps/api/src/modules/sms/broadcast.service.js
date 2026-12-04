/**
 * Broadcast: one message to many customers and/or staff at once (notices, holidays, office moves, staff meetings).
 *
 *   Customers can be narrowed by branch, loan officer, customer status and loan position (all / with a running loan /
 *   in arrears / without one). Blacklisted customers and those who opted out of text messages are never included.
 *   Staff can be narrowed by role and branch (active users with a phone number).
 *   A sender whose reach is one branch only reaches that branch's customers and staff.
 *   Each number gets the message once, with {name} filled in; messages go through the usual queue and outbox.
 */
import { Op } from 'sequelize';
import { companyWide, fillTemplate, msisdn, smsParts } from '@mc/shared';
import { audit } from '../../lib/audit.js';
import { badRequest } from '../../lib/errors.js';
import { scopeWhere } from '../../middleware/auth.js';
import { sequelize, Broadcast, Customer, Setting, SmsMessage, User } from '../../models/index.js';
import { opsSettings } from '../ops/settings.js';
import { dispatchSoon } from './sms.service.js';

const firstName = (full) => String(full ?? '').trim().split(/\s+/)[0] ?? '';

async function customersFor(req, f) {
  const where = { ...scopeWhere(req.user), status: f.status === 'ANY' ? ['ACTIVE', 'INACTIVE'] : 'ACTIVE' };
  if (f.branchId) where.branchId = companyWide(req.user) ? f.branchId : where.branchId;
  if (f.officerId) where.officerId = f.officerId;
  if (f.loans && f.loans !== 'ALL') {
    const running = sequelize.literal(`(SELECT customerId FROM Loans WHERE status = 'ACTIVE'${f.loans === 'IN_ARREARS' ? ' AND daysPastDue > 0' : ''})`);
    where.id = f.loans === 'NO_LOAN' ? { [Op.notIn]: running } : { [Op.in]: running };
  }
  const rows = await Customer.findAll({ where, attributes: ['id', 'firstName', 'phone', 'smsOptOut'], raw: true });
  return rows.map((c) => ({ kind: 'CUSTOMER', customerId: c.id, name: c.firstName, phone: c.phone, optedOut: !!c.smsOptOut }));
}

async function staffFor(req, f) {
  const where = { active: true };
  if (f.roles?.length) where.role = f.roles;
  if (!companyWide(req.user)) where.branchId = req.user.branchId ?? -1;
  else if (f.branchId) where.branchId = f.branchId;
  const rows = await User.findAll({ where, attributes: ['id', 'name', 'phone'], raw: true });
  return rows.map((u) => ({ kind: 'STAFF', userId: u.id, name: firstName(u.name), phone: u.phone, optedOut: false }));
}

/** Who would get the message: the people, and how many are left out and why. */
export async function resolveAudience(req, audience) {
  if (!audience?.customers && !audience?.staff) throw badRequest('Choose customers, staff or both');
  const people = [...(audience.customers ? await customersFor(req, audience.customers) : []), ...(audience.staff ? await staffFor(req, audience.staff) : [])];
  const seen = new Set();
  const recipients = [];
  const left = { optedOut: 0, noPhone: 0, duplicate: 0 };
  for (const p of people) {
    const to = msisdn(p.phone);
    if (p.optedOut) left.optedOut += 1;
    else if (!to) left.noPhone += 1;
    else if (seen.has(to)) left.duplicate += 1;
    else { seen.add(to); recipients.push({ ...p, to }); }
  }
  const count = (k) => recipients.filter((r) => r.kind === k).length;
  return { recipients, summary: { customers: count('CUSTOMER'), staff: count('STAFF'), total: recipients.length, ...left } };
}

/** Counts and cost for the message as written (nothing is sent). */
export async function previewBroadcast(req, { message, audience }) {
  const { summary } = await resolveAudience(req, audience);
  const company = (await Setting.findByPk(1))?.companyName ?? '';
  // Bill on the longest likely version: a long first name in {name}.
  const sample = fillTemplate(message ?? '', { name: 'Abenaa-Serwaa', company });
  const parts = smsParts(sample);
  return { ...summary, ...parts, smsUnits: parts.parts * summary.total, sample: fillTemplate(message ?? '', { name: req.user.name.split(' ')[0], company }) };
}

export async function sendBroadcast(req, { message, audience, expectedTotal }, { holidayDate = null } = {}) {
  const ops = await opsSettings();
  if (!ops.sms.enabled) throw badRequest('Text messages are switched off (Operations settings → Text messages)');
  const { recipients, summary } = await resolveAudience(req, audience);
  if (!summary.total) throw badRequest('Nobody to send to: no one in this group has a mobile number that can receive it');
  // The confirmation showed a number; if the list changed meanwhile, ask again rather than surprise anyone.
  if (expectedTotal != null && expectedTotal !== summary.total) throw badRequest(`The list has changed: it now has ${summary.total} people. Check and send again.`);
  const company = (await Setting.findByPk(1))?.companyName ?? '';
  const result = await sequelize.transaction(async (transaction) => {
    const b = await Broadcast.create({
      body: message,
      audience,
      branchId: companyWide(req.user) ? null : req.user.branchId,
      recipients: summary.total,
      excluded: summary.optedOut + summary.noPhone + summary.duplicate,
      createdBy: req.user.id,
      holidayDate,
    }, { transaction });
    const rows = recipients.map((r) => ({
      customerId: r.customerId ?? null,
      userId: r.userId ?? null,
      phone: r.to,
      event: 'BROADCAST',
      body: fillTemplate(message, { name: r.name, company }).slice(0, 640),
      status: 'QUEUED',
      createdBy: req.user.id,
      broadcastId: b.id,
    }));
    for (let i = 0; i < rows.length; i += 500) await SmsMessage.bulkCreate(rows.slice(i, i + 500), { transaction });
    await audit(req, 'sms.broadcast', 'Broadcast', b.id, { ...summary, audience, length: message.length }, transaction);
    return b;
  });
  dispatchSoon();
  return { id: result.id, ...summary };
}

/** Sent broadcasts with how far each has got. */
export async function listBroadcasts(req, { limit, offset }) {
  const where = companyWide(req.user) ? {} : { branchId: req.user.branchId ?? -1 };
  const { rows, count } = await Broadcast.findAndCountAll({ where, include: [{ model: User, as: 'creator', attributes: ['id', 'name'] }], order: [['id', 'DESC']], limit, offset });
  const ids = rows.map((r) => r.id);
  const stats = ids.length
    ? await SmsMessage.findAll({ where: { broadcastId: ids }, attributes: ['broadcastId', 'status', [sequelize.fn('COUNT', sequelize.col('id')), 'n']], group: ['broadcastId', 'status'], raw: true })
    : [];
  const by = new Map();
  for (const s of stats) by.set(s.broadcastId, { ...(by.get(s.broadcastId) ?? {}), [s.status]: Number(s.n) });
  return { rows: rows.map((r) => ({ ...r.get({ plain: true }), status: by.get(r.id) ?? {} })), count };
}
