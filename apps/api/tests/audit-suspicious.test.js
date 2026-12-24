/** Suspicious activity: patterns in the audit log worth a closer look, each with the entries behind it. */
import { describe, expect, it } from 'vitest';
import { AuditLog } from '../src/models/index.js';
import { as, login } from './helpers.js';

describe('suspicious activity in the audit log', () => {
  it('flags failed sign-ins, late-night money, quick reversals and changes to your own account, and opens their entries', async () => {
    const token = await login('admin@microcredit.local', 'Admin@12345');
    const me = (await as(token).get('/auth/me')).body.data;
    const tag = Date.now().toString(36);
    // A weekday a few days back (Monday to Friday), so midday counts as working hours.
    const base = new Date(Date.now() - 3 * 86_400_000);
    while ([0, 6].includes(base.getUTCDay())) base.setUTCDate(base.getUTCDate() - 1);
    const day = base.toISOString().slice(0, 10);
    const at = (hh, mm = 0) => new Date(`${day}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00Z`);
    const log = (row) => AuditLog.create({ ip: '10.0.0.9', ...row });

    const fails = [];
    for (let i = 0; i < 6; i += 1) fails.push(await log({ userId: null, action: 'auth.login_failed', entityType: 'User', details: { username: `ghost-${tag}@test.local`, reason: 'unknown_user' }, createdAt: at(11, i) }));
    const post = await log({ userId: me.id, action: 'repayment.post', entityType: 'Loan', entityId: '999999', details: { receiptNo: `RC-${tag}`, amount: 50000 }, createdAt: at(22, 10) });
    const reverse = await log({ userId: me.id, action: 'repayment.reverse', entityType: 'Loan', entityId: '999999', details: { receiptNo: `RC-${tag}`, amount: 50000, reason: 'Wrong loan' }, createdAt: at(22, 25) });
    const self = await log({ userId: me.id, action: 'user.update', entityType: 'User', entityId: String(me.id), details: { name: 'Same' }, createdAt: at(12) });

    const r = await as(token).get(`/audit/suspicious?from=${day}&to=${day}`);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const { findings, people } = r.body.data;
    const find = (rule, pred = () => true) => findings.find((f) => f.rule === rule && pred(f));

    const signIns = find('failed_sign_ins', (f) => f.title.includes(`ghost-${tag}`));
    expect(signIns).toMatchObject({ severity: 'medium', entries: 6 });
    expect(signIns.entryIds).toEqual(expect.arrayContaining(fails.map((f) => f.id)));
    expect(signIns.why).toBeTruthy();
    expect(signIns.check).toBeTruthy();

    // Taken and reversed by the same person within minutes: look at first.
    const quick = find('quick_reversal', (f) => f.title.includes(`RC-${tag}`));
    expect(quick).toMatchObject({ severity: 'high', userId: me.id });
    expect(quick.title).toMatch(/15 minutes after it was taken/);
    expect(quick.detail).toContain('“Wrong loan”');
    expect(quick.entryIds).toEqual([post.id, reverse.id]);

    // Everything after 20:00 is out of hours, whatever it was, and always looked at first.
    const late = find('after_hours', (f) => f.userId === me.id);
    expect(late).toMatchObject({ severity: 'high', filter: { userId: me.id, outOfHours: 1, from: day, to: day } });
    expect(late.entryIds).toEqual(expect.arrayContaining([post.id, reverse.id]));
    expect(late.entryIds).not.toContain(self.id); // midday on a weekday
    expect(late.detail).toMatch(/at night \(20:00 to 06:00\)/);
    const outList = (await as(token).get(`/audit?userId=${me.id}&outOfHours=1&from=${day}&to=${day}`)).body.data.map((e) => e.id);
    expect(outList).toEqual(expect.arrayContaining([post.id, reverse.id]));
    expect(outList).not.toContain(self.id);

    expect(find('access', (f) => f.entryIds.includes(self.id))).toMatchObject({ severity: 'high', title: expect.stringMatching(/changed their own account/) });
    expect(people.find((p) => p.userId === me.id).score).toBeGreaterThanOrEqual(5);

    // "See the entries" shows exactly the entries behind a finding.
    const entries = (await as(token).get(`/audit?ids=${quick.entryIds.join(',')}`)).body;
    expect(entries.meta.total).toBe(2);
    expect(entries.data.map((e) => e.action).sort()).toEqual(['repayment.post', 'repayment.reverse']);

    // Saturdays and public holidays count too, at any hour.
    const sat = new Date(Date.now() - ((new Date().getUTCDay() + 1) % 7 || 7) * 86_400_000).toISOString().slice(0, 10);
    const onSat = await log({ userId: me.id, action: 'customer.update', entityType: 'Customer', entityId: '1', details: {}, createdAt: new Date(`${sat}T10:00:00Z`) });
    const satFinding = (await as(token).get(`/audit/suspicious?from=${sat}&to=${sat}`)).body.data.findings.find((f) => f.rule === 'after_hours' && f.userId === me.id);
    expect(satFinding.entryIds).toContain(onSat.id);
    expect(satFinding.detail).toMatch(/on a Saturday/);
    const { Holiday } = await import('../src/models/index.js');
    const hol = new Date(Date.now() - 12 * 86_400_000);
    while ([0, 6].includes(hol.getUTCDay())) hol.setUTCDate(hol.getUTCDate() - 1);
    const holDay = hol.toISOString().slice(0, 10);
    const [holiday] = await Holiday.findOrCreate({ where: { date: holDay }, defaults: { name: `Test Day ${tag}`, recurring: false } });
    const onHoliday = await log({ userId: me.id, action: 'auth.login', entityType: 'User', entityId: String(me.id), details: {}, createdAt: new Date(`${holDay}T11:00:00Z`) });
    const holFinding = (await as(token).get(`/audit/suspicious?from=${holDay}&to=${holDay}`)).body.data.findings.find((f) => f.rule === 'after_hours' && f.userId === me.id);
    expect(holFinding.entryIds).toContain(onHoliday.id);
    expect(holFinding.detail).toContain(`on a public holiday (${holiday.name})`);

    expect((await as(token).get('/audit/suspicious?from=2025-01-01&to=2026-12-31')).status).toBe(422); // more than a year
    expect((await as(token).get('/audit?ids=1;DROP')).status).toBe(422);
  });
});
