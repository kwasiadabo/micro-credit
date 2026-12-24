/**
 * Suspicious activity: patterns in the audit log worth a closer look. Each rule is plain and explainable (what was
 * seen, why it matters, what to check); none is proof of wrongdoing. The rules read the log for a period and give
 * findings, each with the entries behind it, plus the people with the most findings.
 *
 * Times are Ghana time (UTC, no daylight saving).
 */
import { Op } from 'sequelize';
import { displayDate } from '@mc/shared';
import { Account, AuditLog, Customer, Holiday, Loan, User, sequelize } from '../../models/index.js';
import { activityName } from './describe.js';

const DAY = 86_400_000;
const WEIGHT = { high: 5, medium: 3, low: 1 };

/** Thresholds, kept together so they are easy to explain and adjust. */
export const RULES = {
  failedSignIns: { medium: 5, high: 10 }, // failed sign-ins for one account or address in a day
  afterHours: { from: 20, to: 6 }, // anything done from 20:00 to 06:00, on a Saturday or Sunday, or on a public holiday
  reversals: { medium: 3, high: 10 }, // reversals by one person in the period
  reversedWithin: 2 * DAY, // a payment reversed within two days of being taken
  quietThenMoney: 30 * DAY, // texts switched off, then money moved for that customer within 30 days
  phoneThenPayout: 14 * DAY, // phone number changed, then a payout or refund within 14 days
  downloads: { medium: 15, high: 40 }, // downloads by one person in a day
  overrides: { medium: 3, high: 8 }, // write-offs, waivers, corrections and similar by one person
  places: { ips: 3, km: 50 }, // different addresses in a day, or two places this far apart
};

const MONEY = ['repayment.post', 'repayment.reverse', 'group_repayment.post', 'group_repayment.reverse', 'loan.disburse', 'group_loan.disburse', 'momo.payout', 'account.withdraw', 'account.deposit', 'overpayment.refund', 'investment.pay', 'voucher.payment', 'supplier.pay', 'payroll.pay', 'loan.write_off', 'waiver.approve', 'shortage.waive', 'overage.keep', 'susu.collect', 'cheque.cancel', 'journal.create'];
const REVERSALS = ['repayment.reverse', 'group_repayment.reverse', 'journal.reverse', 'loan.collateral_reversed', 'loan.prior_payment_reverse', 'cheque.cancel', 'bill.void'];
const MONEY_OUT = ['loan.disburse', 'momo.payout', 'account.withdraw', 'overpayment.refund', 'repayment.reverse', 'loan.correct', 'waiver.approve', 'loan.write_off', 'loan.collateral_reversed'];
const DOWNLOADS = ['report.export', 'audit.export', 'ledger.export'];
const OVERRIDES = ['loan.write_off', 'waiver.approve', 'loan.correct', 'shortage.waive', 'overage.keep', 'loan.prior_payment_reverse', 'loan.settle_early'];
const ACCESS = ['role.create', 'role.update', 'user.create', 'user.update', 'user.unlock', 'user.reset_two_step', 'auth.mfa_disabled', 'settings.update', 'ops.settings', 'compliance.settings', 'finance.settings', 'books.reopen'];
const SIGN_IN_FAILS = ['auth.login_failed', 'auth.account_locked', 'auth.code_failed', 'auth.login_blocked'];

const dayOf = (d) => new Date(d).toISOString().slice(0, 10);
const timeOf = (d) => new Date(d).toISOString().slice(11, 16);
const shown = (d) => displayDate(dayOf(d));
const whenOf = (d) => `${new Date(d).getUTCDay() === 0 ? 'Sunday ' : ''}${shown(d)} at ${timeOf(d)}`;
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const details = (r) => (r.details && typeof r.details === 'object' ? r.details : {});
const ghs = (minor) => `GH₵${(Number(minor || 0) / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
function km(a, b) {
  const rad = (x) => (x * Math.PI) / 180;
  const dLat = rad(b.latitude - a.latitude);
  const dLng = rad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

/**
 * Findings for a period: { from, to, findings: [...], people: [...], rules }.
 * `userId` limits it to one person's activity.
 */
export async function findSuspicious({ from, to, userId } = {}) {
  const end = to ? new Date(new Date(`${to}T00:00:00Z`).getTime() + DAY) : new Date();
  const start = from ? new Date(`${from}T00:00:00Z`) : new Date(end.getTime() - 30 * DAY);
  const where = { createdAt: { [Op.gte]: start, [Op.lt]: end }, ...(userId && { userId }) };
  // Only the activities the rules look at; a year of a busy company is still a few tens of thousands of rows.
  const actions = [...new Set([...MONEY, ...REVERSALS, ...MONEY_OUT, ...DOWNLOADS, ...OVERRIDES, ...ACCESS, ...SIGN_IN_FAILS, 'auth.login', 'customer.update', 'customer.sms_off', 'audit.verify'])];
  const rows = (await AuditLog.findAll({
    where: { ...where, action: actions },
    attributes: ['id', 'userId', 'action', 'entityType', 'entityId', 'details', 'ip', 'device', 'latitude', 'longitude', 'createdAt'],
    order: [['id', 'ASC']],
    limit: 200_000,
    raw: true,
  })).map((r) => ({ ...r, details: typeof r.details === 'string' ? safeJson(r.details) : r.details }));

  const userIds = [...new Set(rows.map((r) => r.userId).filter(Boolean).concat(rows.filter((r) => r.entityType === 'User' && /^\d+$/.test(String(r.entityId))).map((r) => Number(r.entityId))))];
  const users = new Map((userIds.length ? await User.findAll({ where: { id: userIds }, attributes: ['id', 'name', 'email', 'active'] }) : []).map((u) => [u.id, u]));
  const nameOf = (id) => (id ? (users.get(id)?.name ?? `User #${id}`) : 'SikaDesk');

  const findings = [];
  const add = (f) => findings.push({ ...f, entryIds: [...new Set(f.entryIds)].slice(0, 200), entries: new Set(f.entryIds).size });
  const by = (list, key) => {
    const m = new Map();
    for (const r of list) {
      const k = key(r);
      if (k == null) continue;
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(r);
    }
    return m;
  };
  const of = (names) => rows.filter((r) => names.includes(r.action));

  // 1. Failed sign-ins: someone guessing a password, or a staff member locked out repeatedly.
  for (const [k, list] of by(of(SIGN_IN_FAILS), (r) => `${dayOf(r.createdAt)}|${details(r).username ?? (r.entityType === 'User' ? `#${r.entityId}` : '?')}`)) {
    const n = list.length;
    if (n < RULES.failedSignIns.medium) continue;
    const [day, account] = k.split('|');
    const target = account.startsWith('#') ? users.get(Number(account.slice(1))) : null;
    const ips = [...new Set(list.map((r) => r.ip).filter(Boolean))];
    add({
      rule: 'failed_sign_ins', severity: n >= RULES.failedSignIns.high ? 'high' : 'medium', day,
      title: `${plural(n, 'failed sign-in')} for ${target ? target.name : `“${account}”`} in one day`,
      detail: `${ips.length ? `From ${plural(ips.length, 'address', 'addresses')} (${ips.slice(0, 3).join(', ')}${ips.length > 3 ? '…' : ''}). ` : ''}${list.some((r) => r.action === 'auth.account_locked') ? 'The account was locked. ' : ''}${list.some((r) => r.action === 'auth.code_failed') ? 'Some were wrong two-step codes, so the password was right. ' : ''}`.trim(),
      why: 'Many wrong passwords in a day can mean someone is trying to get into an account that is not theirs.',
      check: 'Ask the staff member whether it was them. If not, change their password, check two-step sign-in is on, and see where the attempts came from.',
      userId: target?.id ?? null, who: target?.name ?? null, entryIds: list.map((r) => r.id),
    });
  }

  // 2. Anything staff did out of hours: from 20:00 to 06:00, at weekends or on a public holiday. Every such entry
  // is worth checking, so this reads all of them, not only the activities the other rules look at.
  const holidays = await holidaysBetween(start, end);
  const outOfHours = await AuditLog.findAll({
    where: {
      ...where,
      userId: userId ?? { [Op.ne]: null },
      [Op.and]: [outOfHoursSql(holidays)],
    },
    attributes: ['id', 'userId', 'action', 'entityType', 'details', 'createdAt'],
    order: [['id', 'ASC']],
    limit: 100_000,
    raw: true,
  });
  const whyOut = (d) => {
    const day = dayOf(d);
    if (holidays.has(day)) return 'holiday';
    const wd = new Date(d).getUTCDay();
    if (wd === 6) return 'saturday';
    if (wd === 0) return 'sunday';
    return 'night';
  };
  const OUT_WORDS = { night: 'at night (20:00 to 06:00)', saturday: 'on a Saturday', sunday: 'on a Sunday', holiday: 'on a public holiday' };
  for (const [uid, list] of by(outOfHours.map((r) => ({ ...r, details: typeof r.details === 'string' ? safeJson(r.details) : r.details })), (r) => r.userId)) {
    if (!users.has(uid)) users.set(uid, (await User.findByPk(uid, { attributes: ['id', 'name', 'email', 'active'] })) ?? { name: `User #${uid}` });
    const kinds = by(list, (r) => whyOut(r.createdAt));
    const money = list.filter((r) => MONEY.includes(r.action));
    const total = money.reduce((t, r) => t + (typeof details(r).amount === 'number' ? details(r).amount : 0), 0);
    const holidayNames = [...new Set(list.filter((r) => whyOut(r.createdAt) === 'holiday').map((r) => holidays.get(dayOf(r.createdAt))))];
    // Money first in the examples: it matters most.
    const examples = [...money, ...list.filter((r) => !MONEY.includes(r.action))].slice(0, 4);
    add({
      rule: 'after_hours', severity: 'high', day: dayOf(list.at(-1).createdAt),
      title: `${nameOf(uid)} worked outside working hours: ${plural(list.length, 'entry', 'entries')}`,
      detail: `${['night', 'saturday', 'sunday', 'holiday'].filter((k) => kinds.has(k)).map((k) => `${kinds.get(k).length} ${OUT_WORDS[k]}${k === 'holiday' && holidayNames.length ? ` (${holidayNames.join(', ')})` : ''}`).join('; ')}. `
        + `${money.length ? `${money.length} of them involved money${total ? ` (${ghs(total)} recorded)` : ''}. ` : ''}`
        + `For example: ${examples.map((r) => `${activityName(r.action, r.entityType)} on ${whenOf(r.createdAt)}`).join('; ')}${list.length > examples.length ? '…' : '.'}`,
      why: 'Work done at night, at weekends or on public holidays is seen by fewer people, so mistakes and misuse are less likely to be noticed at the time.',
      check: 'Ask the person why they were working then and whether a manager agreed. For money, check the cash, MoMo or bank records match the receipts; for sign-ins, check it was really them.',
      userId: uid, who: nameOf(uid), entryIds: list.map((r) => r.id),
      // More than a list of ids can carry: the entries page shows them with this filter instead.
      filter: { userId: uid, outOfHours: 1, from: dayOf(start), to: dayOf(end.getTime() - 1) },
    });
  }

  // 3. Many reversals by one person.
  for (const [uid, list] of by(of(REVERSALS).filter((r) => r.userId), (r) => r.userId)) {
    if (list.length < RULES.reversals.medium) continue;
    const total = list.reduce((s, r) => s + (typeof details(r).amount === 'number' ? details(r).amount : 0), 0);
    add({
      rule: 'reversals', severity: list.length >= RULES.reversals.high ? 'high' : 'medium', day: dayOf(list.at(-1).createdAt),
      title: `${nameOf(uid)} reversed or cancelled ${plural(list.length, 'transaction')}`,
      detail: `${[...by(list, (r) => r.action)].map(([a, l]) => `${activityName(a)} × ${l.length}`).join(', ')}${total ? `. Total ${ghs(total)}.` : ''}`,
      why: 'Reversals undo money already recorded. Many of them can hide money taken and not kept, or payments moved between customers.',
      check: 'Read the reason on each reversal, confirm with the customer that the payment really was wrong, and check the money was returned or posted again.',
      userId: uid, who: nameOf(uid), entryIds: list.map((r) => r.id),
    });
  }

  // 4. A payment reversed soon after it was taken.
  const posts = new Map(of(['repayment.post', 'group_repayment.post']).filter((r) => details(r).receiptNo).map((r) => [details(r).receiptNo, r]));
  for (const r of of(['repayment.reverse', 'group_repayment.reverse'])) {
    const p = posts.get(details(r).receiptNo);
    if (!p) continue;
    const gap = new Date(r.createdAt) - new Date(p.createdAt);
    if (gap < 0 || gap > RULES.reversedWithin) continue;
    const same = p.userId && p.userId === r.userId;
    add({
      rule: 'quick_reversal', severity: same ? 'high' : 'medium', day: dayOf(r.createdAt),
      title: `Receipt ${details(r).receiptNo} reversed ${gap < 3_600_000 ? `${Math.max(1, Math.round(gap / 60_000))} minutes` : `${Math.round(gap / 3_600_000)} hours`} after it was taken`,
      detail: `Taken by ${nameOf(p.userId)}, reversed by ${nameOf(r.userId)}${typeof details(r).amount === 'number' ? `, ${ghs(details(r).amount)}` : ''}${details(r).reason ? `. Reason given: “${details(r).reason}”` : ''}.`,
      why: same ? 'The same person took and reversed the payment: the customer has a receipt, but the money no longer shows on their loan.' : 'A payment reversed quickly may have been a mistake, or the money may not have been kept.',
      check: 'Call the customer to confirm what they paid, and check the cash book or MoMo statement for that day.',
      userId: r.userId, who: nameOf(r.userId), entryIds: [p.id, r.id],
    });
  }

  // Customers behind loans and accounts, for rules 5 and 6.
  const loanIds = [...new Set(rows.filter((r) => r.entityType === 'Loan' && /^\d+$/.test(String(r.entityId))).map((r) => Number(r.entityId)))];
  const accountIds = [...new Set(rows.filter((r) => r.entityType === 'Account' && /^\d+$/.test(String(r.entityId))).map((r) => Number(r.entityId)))];
  const [loans, accounts] = await Promise.all([
    loanIds.length ? chunked(Loan, loanIds, ['id', 'customerId', 'loanNo']) : [],
    accountIds.length ? chunked(Account, accountIds, ['id', 'customerId']) : [],
  ]);
  const loanMap = new Map(loans.map((l) => [l.id, l]));
  const customerOf = (r) => (r.entityType === 'Customer' ? Number(r.entityId) : r.entityType === 'Loan' ? loanMap.get(Number(r.entityId))?.customerId : r.entityType === 'Account' ? accounts.find((a) => a.id === Number(r.entityId))?.customerId : null);
  const moneyOut = of(MONEY_OUT).map((r) => ({ ...r, customerId: customerOf(r) })).filter((r) => r.customerId);
  const flaggedCustomers = new Set();
  const customerName = async (ids) => new Map((ids.length ? await Customer.findAll({ where: { id: ids }, attributes: ['id', 'firstName', 'lastName', 'customerNo'] }) : []).map((c) => [c.id, `${[c.firstName, c.lastName].filter(Boolean).join(' ')} (${c.customerNo})`]));
  const pending = [];

  // 5. Texts switched off for a customer, then money moved for them: they would not get the usual text.
  for (const off of of(['customer.sms_off'])) {
    const cid = Number(off.entityId);
    const after = moneyOut.filter((m) => m.customerId === cid && new Date(m.createdAt) >= new Date(off.createdAt) && new Date(m.createdAt) - new Date(off.createdAt) <= RULES.quietThenMoney);
    if (!after.length) continue;
    flaggedCustomers.add(cid);
    pending.push((names) => add({
      rule: 'quiet_then_money', severity: after.some((m) => m.userId === off.userId) ? 'high' : 'medium', day: dayOf(after.at(-1).createdAt),
      title: `Texts switched off for ${names.get(cid) ?? `customer #${cid}`}, then money moved on their account`,
      detail: `${nameOf(off.userId)} switched texts off on ${shown(off.createdAt)}${details(off).reason ? ` (“${details(off).reason}”)` : ''}. Then: ${after.slice(0, 3).map((m) => `${activityName(m.action, m.entityType)} by ${nameOf(m.userId)} on ${shown(m.createdAt)}`).join('; ')}${after.length > 3 ? '…' : ''}.`,
      why: 'With texts off, the customer is not told about payouts, reversals or changes to their loan, so they cannot spot one that is wrong.',
      check: 'Ask the customer whether they asked for texts to stop, and confirm each transaction with them directly.',
      userId: off.userId, who: nameOf(off.userId), customerId: cid, entryIds: [off.id, ...after.map((m) => m.id)],
    }));
  }

  // 6. Phone number changed, then a payout or refund: money can go to the new number.
  for (const ch of of(['customer.update']).filter((r) => details(r).changes && Object.keys(details(r).changes).some((k) => /phone|momo|mobile|wallet/i.test(k)))) {
    const cid = Number(ch.entityId);
    const after = moneyOut.filter((m) => m.customerId === cid && ['loan.disburse', 'momo.payout', 'account.withdraw', 'overpayment.refund'].includes(m.action) && new Date(m.createdAt) >= new Date(ch.createdAt) && new Date(m.createdAt) - new Date(ch.createdAt) <= RULES.phoneThenPayout);
    if (!after.length) continue;
    const field = Object.entries(details(ch).changes).find(([k]) => /phone|momo|mobile|wallet/i.test(k));
    pending.push((names) => add({
      rule: 'phone_then_payout', severity: after.some((m) => m.userId === ch.userId) || after.some((m) => m.action === 'momo.payout') ? 'high' : 'medium', day: dayOf(after.at(-1).createdAt),
      title: `Phone number of ${names.get(cid) ?? `customer #${cid}`} changed, then money paid out`,
      detail: `${nameOf(ch.userId)} changed it on ${shown(ch.createdAt)}${field?.[1]?.from || field?.[1]?.to ? ` (${field[1].from ?? '—'} → ${field[1].to ?? '—'})` : ''}. Then: ${after.slice(0, 3).map((m) => `${activityName(m.action, m.entityType)} by ${nameOf(m.userId)} on ${shown(m.createdAt)}`).join('; ')}.`,
      why: 'Changing a number just before money goes out is a common way to send a payout or refund to someone other than the customer.',
      check: 'Call the customer on the old number, confirm the new number is theirs, and check who received the money.',
      userId: ch.userId, who: nameOf(ch.userId), customerId: cid, entryIds: [ch.id, ...after.map((m) => m.id)],
    }));
  }
  if (pending.length) {
    const names = await customerName([...new Set([...flaggedCustomers, ...of(['customer.update']).map((r) => Number(r.entityId))])].slice(0, 2000));
    for (const p of pending) p(names);
  }

  // 7. Many downloads in a day: a lot of data leaving the system.
  for (const [k, list] of by(of(DOWNLOADS).filter((r) => r.userId), (r) => `${r.userId}|${dayOf(r.createdAt)}`)) {
    if (list.length < RULES.downloads.medium) continue;
    const [uid, day] = k.split('|');
    add({
      rule: 'downloads', severity: list.length >= RULES.downloads.high ? 'high' : 'medium', day,
      title: `${nameOf(Number(uid))} downloaded ${list.length} reports or files in one day`,
      detail: [...by(list, (r) => details(r).title ?? r.entityId ?? r.action)].slice(0, 5).map(([t, l]) => `${t} × ${l.length}`).join(', '),
      why: 'Customer lists and statements are personal data. Many downloads in a day can mean data being copied out of the company.',
      check: 'Ask what the downloads were for, and remind them where company data may be kept.',
      userId: Number(uid), who: nameOf(Number(uid)), entryIds: list.map((r) => r.id),
    });
  }

  // 8. Write-offs, waivers and corrections: decisions that reduce what customers owe.
  for (const [uid, list] of by(of(OVERRIDES).filter((r) => r.userId), (r) => r.userId)) {
    if (list.length < RULES.overrides.medium) continue;
    add({
      rule: 'overrides', severity: list.length >= RULES.overrides.high ? 'high' : 'medium', day: dayOf(list.at(-1).createdAt),
      title: `${nameOf(uid)} wrote off, waived or corrected ${plural(list.length, 'loan')}`,
      detail: [...by(list, (r) => r.action)].map(([a, l]) => `${activityName(a, 'Loan')} × ${l.length}`).join(', '),
      why: 'Each of these lowers what a customer owes. Many by one person can hide money collected and not kept.',
      check: 'Check each had a reason and an approval, and confirm a few balances with the customers.',
      userId: uid, who: nameOf(uid), entryIds: list.map((r) => r.id),
    });
  }

  // 9. Access and settings changed, above all a person changing their own access.
  for (const r of of(ACCESS)) {
    const self = r.entityType === 'User' && Number(r.entityId) === r.userId && r.action !== 'auth.mfa_disabled';
    const d = details(r);
    // A user edit always carries the role, so only giving the most powerful roles is flagged.
    const roleChange = ['user.update', 'user.create'].includes(r.action) && ['ADMIN', 'IT_ADMIN'].includes(typeof d.role === 'string' ? d.role : d.changes?.role?.to);
    const added = r.action === 'role.update' && Array.isArray(d.added) && d.added.length;
    if (!(self || roleChange || added || ['user.reset_two_step', 'auth.mfa_disabled', 'books.reopen'].includes(r.action))) continue;
    add({
      rule: 'access', severity: self || r.action === 'books.reopen' ? 'high' : 'low', day: dayOf(r.createdAt),
      title: self ? `${nameOf(r.userId)} changed their own account` : r.action === 'role.update' ? `${nameOf(r.userId)} gave a role more responsibilities` : r.action === 'books.reopen' ? `${nameOf(r.userId)} reopened a closed accounting period` : `${nameOf(r.userId)}: ${activityName(r.action, r.entityType).toLowerCase()}${r.entityType === 'User' && r.entityId ? ` (${nameOf(Number(r.entityId))})` : ''}`,
      detail: added ? `Added: ${d.added.slice(0, 6).join(', ')}${d.added.length > 6 ? '…' : ''}` : roleChange ? `Given the role ${typeof d.role === 'string' ? d.role : d.changes.role.to} (Administrator or IT administrator: full control of users or the company).` : '',
      why: 'Who can do what is the first protection against fraud. Changes to it, to two-step sign-in or to closed books should always have a reason.',
      check: 'Confirm the change was asked for and approved, and that it is still needed.',
      userId: r.userId, who: nameOf(r.userId), entryIds: [r.id],
    });
  }

  // 10. Signed in from several addresses in a day, or from places far apart.
  for (const [k, list] of by(of(['auth.login']).filter((r) => r.userId), (r) => `${r.userId}|${dayOf(r.createdAt)}`)) {
    const ips = [...new Set(list.map((r) => r.ip).filter(Boolean))];
    const located = list.filter((r) => r.latitude != null && r.longitude != null);
    let far = 0;
    for (let i = 1; i < located.length; i += 1) far = Math.max(far, km(located[i - 1], located[i]));
    if (ips.length < RULES.places.ips && far < RULES.places.km) continue;
    const [uid, day] = k.split('|');
    add({
      rule: 'places', severity: far >= RULES.places.km * 4 ? 'medium' : 'low', day,
      title: `${nameOf(Number(uid))} signed in from ${far >= RULES.places.km ? `places ${Math.round(far)} km apart` : `${ips.length} different addresses`} in one day`,
      detail: `${plural(list.length, 'sign-in')}; devices: ${[...new Set(list.map((r) => r.device).filter(Boolean))].slice(0, 3).join('; ') || 'not recorded'}.`,
      why: 'One person in two distant places on the same day may mean someone else is using their password.',
      check: 'Ask the staff member where they were. If it was not them, change their password and end their other sessions.',
      userId: Number(uid), who: nameOf(Number(uid)), entryIds: list.map((r) => r.id),
    });
  }

  // 11. The audit log's own integrity check failed.
  for (const r of of(['audit.verify']).filter((x) => details(x).ok === false)) {
    add({
      rule: 'tampering', severity: 'high', day: dayOf(r.createdAt),
      title: 'The integrity check found entries changed or deleted in the audit log',
      detail: details(r).brokenAt ? `First broken entry: chain number ${details(r).brokenAt}.` : '',
      why: 'The audit log is sealed so it cannot be changed. A broken seal means someone changed the database directly.',
      check: 'Report it to the board, keep an export as evidence, and ask IT who has direct access to the database.',
      userId: r.userId, who: nameOf(r.userId), entryIds: [r.id],
    });
  }

  const order = { high: 0, medium: 1, low: 2 };
  findings.sort((a, b) => order[a.severity] - order[b.severity] || String(b.day).localeCompare(String(a.day)));
  const people = new Map();
  for (const f of findings) {
    if (!f.userId) continue;
    const p = people.get(f.userId) ?? { userId: f.userId, who: f.who, score: 0, high: 0, medium: 0, low: 0, rules: new Set() };
    p.score += WEIGHT[f.severity];
    p[f.severity] += 1;
    p.rules.add(f.rule);
    people.set(f.userId, p);
  }
  return {
    from: dayOf(start),
    to: dayOf(end.getTime() - 1),
    checked: rows.length,
    findings: findings.map((f, i) => ({ id: i + 1, ...f })),
    people: [...people.values()].map((p) => ({ ...p, rules: p.rules.size })).sort((a, b) => b.score - a.score),
    rules: RULES,
  };
}

/** SQL condition: entries from 20:00 to 06:00, at weekends, or on one of the given holiday dates. */
function outOfHoursSql(holidays) {
  return sequelize.literal(`(DATEPART(hour, [AuditLog].[createdAt]) >= ${RULES.afterHours.from} OR DATEPART(hour, [AuditLog].[createdAt]) < ${RULES.afterHours.to}`
    // 1st Jan. 1900 was a Monday, so days since then modulo 7 gives 5 for Saturday and 6 for Sunday, whatever the server's language.
    + " OR DATEDIFF(day, '19000101', [AuditLog].[createdAt]) % 7 IN (5, 6)"
    + `${holidays.size ? ` OR CAST([AuditLog].[createdAt] AS date) IN (${[...holidays.keys()].map((d) => `'${d}'`).join(', ')})` : ''})`);
}

/** The entries filter "outside working hours" for a period (the last year when no dates are given). */
export async function outOfHoursCondition(from, to) {
  const end = to ? new Date(new Date(`${to}T00:00:00Z`).getTime() + DAY) : new Date();
  const start = from ? new Date(`${from}T00:00:00Z`) : new Date(end.getTime() - 366 * DAY);
  return outOfHoursSql(await holidaysBetween(start, end));
}

/** Public holidays between two dates: Map 'YYYY-MM-DD' → name. Holidays marked every year count in each year. */
async function holidaysBetween(start, end) {
  const out = new Map();
  for (const h of await Holiday.findAll({ attributes: ['date', 'name', 'recurring'], raw: true })) {
    const d = String(h.date instanceof Date ? h.date.toISOString() : h.date).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) continue;
    const years = h.recurring ? Array.from({ length: end.getUTCFullYear() - start.getUTCFullYear() + 1 }, (_, i) => start.getUTCFullYear() + i) : [Number(d.slice(0, 4))];
    for (const y of years) {
      const day = `${y}${d.slice(4)}`;
      const t = new Date(`${day}T00:00:00Z`);
      if (t >= new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate())) && t < end) out.set(day, h.name);
    }
  }
  return out;
}

function safeJson(s) {
  try { return JSON.parse(s); } catch { return null; }
}
async function chunked(model, ids, attributes) {
  const out = [];
  for (let i = 0; i < ids.length; i += 1000) out.push(...(await model.findAll({ where: { id: ids.slice(i, i + 1000) }, attributes, raw: true })));
  return out;
}
