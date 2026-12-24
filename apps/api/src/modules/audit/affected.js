/**
 * Who an audit entry touched: the customers it affected and the text messages it sent (number, message, status).
 *
 *   Texts: a broadcast's messages (by broadcast), a single text (by message id), reminders released or removed (by
 *   ids), a test text (by number and time), and the automatic texts an action sends, such as the receipt after a
 *   repayment or the notice after a payout (same loan, same staff member, within a minute of the entry).
 *   Customers: the customer the record belongs to (a loan's or account's customer, a group's members), customers
 *   named in the details (one, or a list for bulk changes) and everyone a text went to.
 *
 * `full` gives every customer and message (one entry, or the export); otherwise a page gets the first few of each
 * and the counts, so a broadcast to thousands stays quick to list.
 */
import { Op, fn, col } from 'sequelize';
import { Account, Broadcast, Customer, GroupLoan, GroupMember, Loan, SmsMessage } from '../../models/index.js';

const PREVIEW = 5;
const WINDOW_MS = 60_000;
const EVENT_WORDS = {
  REPAYMENT: 'Repayment receipt', REVERSAL: 'Payment reversed notice', DISBURSEMENT: 'Payout notice', DUE_REMINDER: 'Due reminder', ARREARS: 'Arrears reminder', PROMISE: 'Promise reminder',
  CUSTOM: 'Message', BROADCAST: 'Broadcast', TEST: 'Test text', INVESTMENT: 'Investment notice', PAYROLL: 'Payslip notice', ACCOUNTS: 'Daily accounts', VENDOR_ALERT: 'SikaDesk alert', VENDOR_BILL: 'SikaDesk bill', REVIEW: 'Morning review',
};
/** Which activities send which automatic texts: a repayment its receipt, a payout its notice. */
const SENT_BY = {
  REPAYMENT: /^(repayment\.(?!reverse)|momo\.|field\.)/, REVERSAL: /reverse/, DISBURSEMENT: /^loan\.disburse$/, INVESTMENT: /^investment\./,
  DUE_REMINDER: /^sms\./, ARREARS: /^sms\./, PROMISE: /^(promise|collection)\./,
};
const STATUS_WORDS = { QUEUED: 'Waiting to send', REVIEW: 'Waiting for review', SENT: 'Sent', FAILED: 'Failed', SKIPPED: 'Not sent' };
const DELIVERY_WORDS = { DELIVERED: 'Delivered', NOT_DELIVERED: 'Not delivered', PENDING: 'Delivery pending' };

const num = (v) => (Number.isInteger(v) ? v : /^\d+$/.test(String(v ?? '')) ? Number(v) : null);
const idsIn = (v) => (Array.isArray(v) ? v.map(num).filter((x) => x != null) : []);
const chunks = (list, n = 1000) => { const out = []; for (let i = 0; i < list.length; i += n) out.push(list.slice(i, i + n)); return out; };
async function findIn(model, field, ids, opts = {}) {
  const out = [];
  const { where = {}, ...rest } = opts;
  for (const part of chunks([...new Set(ids.filter((x) => x != null))])) out.push(...(await model.findAll({ ...rest, where: { ...where, [field]: part } })));
  return out;
}
const fullName = (c) => [c?.firstName, c?.lastName].filter(Boolean).join(' ');

/** A text as the audit log shows it. */
export function messageView(m, customer) {
  const status = m.delivery ? DELIVERY_WORDS[m.delivery] ?? m.delivery : STATUS_WORDS[m.status] ?? m.status;
  return {
    id: m.id,
    phone: m.phone || null,
    to: customer ? `${fullName(customer)} (${customer.customerNo})` : null,
    customerId: m.customerId ?? null,
    kind: EVENT_WORDS[m.event] ?? m.event,
    message: m.body === '-' ? '' : m.body,
    status,
    error: m.status === 'FAILED' || m.delivery === 'NOT_DELIVERED' ? m.error || m.deliveryNote || null : null,
    at: m.sentAt ?? m.createdAt,
  };
}

/**
 * For each entry (plain rows, with details), { customers, customerCount, messages, messageCount }, keyed by entry id.
 */
export async function affectedBy(rows, { full = false } = {}) {
  const at = (r) => new Date(r.createdAt).getTime();
  const out = new Map(rows.map((r) => [r.id, { customerIds: new Set(), messages: [], messageCount: 0, customerCount: null }]));
  const details = (r) => (r.details && typeof r.details === 'object' ? r.details : {});

  // --- Texts ---------------------------------------------------------------------------------------------------
  const broadcasts = rows.filter((r) => r.action === 'sms.broadcast' && num(r.entityId) != null);
  const byIds = rows.filter((r) => ['sms.send', 'sms.release', 'sms.remove'].includes(r.action));
  const tests = rows.filter((r) => r.action === 'sms.test' && details(r).phone);
  const auto = rows.filter((r) => r.userId && !r.action.startsWith('sms.') && (r.entityType === 'Loan' || r.entityType === 'Investment' || num(details(r).loanId) != null));
  const messageIdsOf = (r) => (r.action === 'sms.send' ? [num(details(r).messageId)].filter((x) => x != null) : idsIn(details(r).ids));

  const [bcRows, bcCounts, bcMessages, idMessages, testMessages, autoMessages] = await Promise.all([
    broadcasts.length ? Broadcast.findAll({ where: { id: broadcasts.map((r) => num(r.entityId)) }, attributes: ['id', 'body', 'recipients'] }) : [],
    broadcasts.length
      ? SmsMessage.findAll({ where: { broadcastId: broadcasts.map((r) => num(r.entityId)) }, attributes: ['broadcastId', [fn('COUNT', col('id')), 'n'], [fn('COUNT', fn('DISTINCT', col('customerId'))), 'people']], group: ['broadcastId'], raw: true })
      : [],
    broadcasts.length
      ? (full
        ? findIn(SmsMessage, 'broadcastId', broadcasts.map((r) => num(r.entityId)), { order: [['id', 'ASC']] })
        : Promise.all(broadcasts.map((r) => SmsMessage.findAll({ where: { broadcastId: num(r.entityId) }, order: [['id', 'ASC']], limit: PREVIEW })))).then((x) => x.flat())
      : [],
    byIds.length ? findIn(SmsMessage, 'id', byIds.flatMap(messageIdsOf)) : [],
    tests.length
      ? SmsMessage.findAll({ where: { event: 'TEST', phone: [...new Set(tests.map((r) => String(details(r).phone)))], createdAt: { [Op.between]: [new Date(Math.min(...tests.map(at)) - WINDOW_MS), new Date(Math.max(...tests.map(at)) + WINDOW_MS)] } } })
      : [],
    auto.length
      ? SmsMessage.findAll({
        where: {
          createdBy: [...new Set(auto.map((r) => r.userId))],
          event: { [Op.notIn]: ['CUSTOM', 'BROADCAST'] },
          createdAt: { [Op.between]: [new Date(Math.min(...auto.map(at)) - WINDOW_MS), new Date(Math.max(...auto.map(at)) + WINDOW_MS)] },
        },
        order: [['id', 'ASC']],
        limit: 5000,
      })
      : [],
  ]);

  const put = (r, list) => {
    const e = out.get(r.id);
    for (const m of list) {
      e.messages.push(m);
      if (m.customerId) e.customerIds.add(m.customerId);
    }
  };
  const counts = new Map(bcCounts.map((c) => [Number(c.broadcastId), { n: Number(c.n), people: Number(c.people) }]));
  for (const r of broadcasts) {
    const id = num(r.entityId);
    put(r, bcMessages.filter((m) => m.broadcastId === id));
    const b = bcRows.find((x) => x.id === id);
    out.get(r.id).messageCount = counts.get(id)?.n ?? b?.recipients ?? 0;
    out.get(r.id).customerCount = counts.get(id)?.people ?? 0;
    if (b) out.get(r.id).broadcast = { message: b.body, recipients: b.recipients };
  }
  const byId = new Map(idMessages.map((m) => [m.id, m]));
  for (const r of byIds) put(r, messageIdsOf(r).map((i) => byId.get(i)).filter(Boolean));
  for (const r of tests) {
    const m = testMessages.filter((x) => x.phone === String(details(r).phone)).sort((a, b) => Math.abs(at(a) - at(r)) - Math.abs(at(b) - at(r)))[0];
    if (m && Math.abs(at(m) - at(r)) <= WINDOW_MS) put(r, [m]);
    else out.get(r.id).testPhone = String(details(r).phone);
  }
  // An automatic text belongs to the entry for its loan (or investment notice) by the same person closest in time.
  const taken = new Set();
  for (const m of autoMessages) {
    const candidates = auto.filter((r) => r.userId === m.createdBy && Math.abs(at(r) - at(m)) <= WINDOW_MS && (SENT_BY[m.event]?.test(r.action) ?? true) && (m.loanId
      ? (r.entityType === 'Loan' && num(r.entityId) === m.loanId) || num(details(r).loanId) === m.loanId
      : r.entityType === 'Investment' && m.event === 'INVESTMENT'));
    const best = candidates.sort((a, b) => Math.abs(at(a) - at(m)) - Math.abs(at(b) - at(m)))[0];
    if (best && !taken.has(m.id)) {
      taken.add(m.id);
      put(best, [m]);
    }
  }

  // --- Customers -----------------------------------------------------------------------------------------------
  const loanIds = [];
  const accountIds = [];
  const groupIds = [];
  const groupLoanIds = [];
  for (const r of rows) {
    const d = details(r);
    const e = out.get(r.id);
    const id = num(r.entityId);
    if (r.entityType === 'Customer' && id != null) e.customerIds.add(id);
    if (r.entityType === 'Loan' && id != null) loanIds.push(id);
    if (num(d.loanId) != null) loanIds.push(num(d.loanId));
    if (r.entityType === 'Account' && id != null) accountIds.push(id);
    if (r.entityType === 'Group' && id != null) groupIds.push(id);
    if (r.entityType === 'GroupLoan' && id != null) groupLoanIds.push(id);
    if (num(d.customerId) != null) e.customerIds.add(num(d.customerId));
    for (const c of idsIn(d.customerIds)) e.customerIds.add(c);
  }
  const [loans, accounts, groupLoans] = await Promise.all([
    findIn(Loan, 'id', loanIds, { attributes: ['id', 'customerId'] }),
    findIn(Account, 'id', accountIds, { attributes: ['id', 'customerId'] }),
    findIn(GroupLoan, 'id', groupLoanIds, { attributes: ['id', 'groupId'] }),
  ]);
  const loanCustomer = new Map(loans.map((l) => [l.id, l.customerId]));
  const accountCustomer = new Map(accounts.map((a) => [a.id, a.customerId]));
  const groupOfLoan = new Map(groupLoans.map((g) => [g.id, g.groupId]));
  const members = await findIn(GroupMember, 'groupId', [...groupIds, ...groupLoans.map((g) => g.groupId)], { attributes: ['groupId', 'customerId'], where: { active: true } });
  const membersOf = (g) => members.filter((m) => m.groupId === g).map((m) => m.customerId);
  for (const r of rows) {
    const e = out.get(r.id);
    const id = num(r.entityId);
    const add = (c) => c && e.customerIds.add(c);
    if (r.entityType === 'Loan') add(loanCustomer.get(id));
    add(loanCustomer.get(num(details(r).loanId)));
    if (r.entityType === 'Account') add(accountCustomer.get(id));
    if (r.entityType === 'Group') membersOf(id).forEach(add);
    if (r.entityType === 'GroupLoan') membersOf(groupOfLoan.get(id)).forEach(add);
  }

  // Names: on a page, only those shown (the first few of each entry, and the customer of every text listed).
  const shown = new Set();
  for (const e of out.values()) {
    [...e.customerIds].slice(0, full ? undefined : PREVIEW).forEach((c) => shown.add(c));
    e.messages.slice(0, full ? undefined : PREVIEW).forEach((m) => m.customerId && shown.add(m.customerId));
  }
  const customers = new Map((await findIn(Customer, 'id', [...shown], { attributes: ['id', 'customerNo', 'firstName', 'lastName', 'phone'] })).map((c) => [c.id, c]));

  const result = new Map();
  for (const [entryId, e] of out) {
    const ids = [...e.customerIds];
    const messages = full ? e.messages : e.messages.slice(0, PREVIEW);
    result.set(entryId, {
      customers: (full ? ids : ids.slice(0, PREVIEW)).map((c) => customers.get(c)).filter(Boolean).map((c) => ({ id: c.id, name: fullName(c), customerNo: c.customerNo, phone: c.phone, link: `/customers/${c.id}` })),
      customerCount: Math.max(e.customerCount ?? 0, ids.length),
      messages: messages.map((m) => messageView(m, customers.get(m.customerId))),
      messageCount: Math.max(e.messageCount, e.messages.length),
      ...(e.testPhone && { testPhone: e.testPhone }),
      ...(e.broadcast && { broadcast: e.broadcast }),
    });
  }
  return result;
}

/**
 * Filter: entries that affected one customer. Their own record, their loans and accounts, their groups, details
 * naming them, and broadcasts that texted them.
 */
export async function customerConditions(customerId) {
  const id = Number(customerId);
  const [loans, accounts, groups, broadcasts] = await Promise.all([
    Loan.findAll({ where: { customerId: id }, attributes: ['id'] }),
    Account.findAll({ where: { customerId: id }, attributes: ['id'] }),
    GroupMember.findAll({ where: { customerId: id }, attributes: ['groupId'] }),
    SmsMessage.findAll({ where: { customerId: id, broadcastId: { [Op.ne]: null } }, attributes: ['broadcastId'], group: ['broadcastId'], raw: true }),
  ]);
  const groupIds = [...new Set(groups.map((g) => g.groupId))];
  const groupLoans = groupIds.length ? await GroupLoan.findAll({ where: { groupId: groupIds }, attributes: ['id'] }) : [];
  const str = (list) => list.map(String);
  const or = [
    { entityType: 'Customer', entityId: String(id) },
    { details: { [Op.like]: `%"customerId":${id},%` } },
    { details: { [Op.like]: `%"customerId":${id}}%` } },
    // A list of customers (bulk verify, moving customers to an officer) is the last thing recorded in those entries.
    ...[`%"customerIds":[${id}]%`, `%"customerIds":[${id},%`, `%"customerIds":[%,${id},%`, `%"customerIds":[%,${id}]%`].map((p) => ({ details: { [Op.like]: p } })),
  ];
  if (loans.length) {
    or.push({ entityType: 'Loan', entityId: str(loans.map((l) => l.id)) });
    for (const l of loans.slice(0, 50)) or.push({ details: { [Op.like]: `%"loanId":${l.id},%` } }, { details: { [Op.like]: `%"loanId":${l.id}}%` } });
  }
  if (accounts.length) or.push({ entityType: 'Account', entityId: str(accounts.map((a) => a.id)) });
  if (groupIds.length) or.push({ entityType: 'Group', entityId: str(groupIds) });
  if (groupLoans.length) or.push({ entityType: 'GroupLoan', entityId: str(groupLoans.map((g) => g.id)) });
  if (broadcasts.length) or.push({ entityType: 'Broadcast', entityId: str(broadcasts.map((b) => b.broadcastId)) });
  return or;
}
