/**
 * Sessions (one per sign-in, listed and ended one by one), the idle timeout, switching off accounts nobody uses,
 * and the user access review.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { api, as, login } from './helpers.js';
import { User, UserSession } from '../src/models/index.js';
import { disableInactiveUsers } from '../src/modules/users/inactive.service.js';

const PASS = 'Session-pass-2026';
let admin, branchId;

const mk = async (name, email, role = 'LOAN_OFFICER') => {
  const r = await admin.post('/users', { mustChangePassword: false, name, email, role, branchId, password: PASS });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body.data;
};
const me = (t) => api().get('/api/v1/auth/me').set('Authorization', `Bearer ${t}`);

beforeAll(async () => {
  admin = as(await login('admin@microcredit.local', 'Admin@12345'));
  branchId = (await admin.post('/branches', { code: 'SES', name: 'Session Branch' })).body.data.id;
});

afterAll(async () => {
  await admin.put('/compliance/settings', { idleTimeoutMinutes: 0, inactiveDisableDays: 90 });
});

describe('sessions', () => {
  it('each sign-in is its own session: list them, end one, sign out of one device', async () => {
    await mk('Ses One', 'ses.one@test.local');
    const phone = await login('ses.one@test.local', PASS);
    const laptop = await login('ses.one@test.local', PASS);
    const list = (await as(laptop).get('/auth/sessions')).body.data;
    expect(list).toHaveLength(2);
    expect(list.filter((s) => s.current)).toHaveLength(1);
    const other = list.find((s) => !s.current);
    expect((await as(laptop).delete(`/auth/sessions/${other.id}`)).status).toBe(200);
    expect((await me(phone)).status).toBe(401);
    expect((await me(laptop)).status).toBe(200);
    // Signing out of one device leaves the others.
    const tablet = await login('ses.one@test.local', PASS);
    expect((await as(laptop).post('/auth/logout')).status).toBe(200);
    expect((await me(laptop)).status).toBe(401);
    expect((await me(tablet)).status).toBe(200);
    expect((await as(tablet).post('/auth/logout-all')).status).toBe(200);
    expect((await me(tablet)).status).toBe(401);
  });

  it('an administrator sees and ends a user\'s sessions', async () => {
    const u = await mk('Ses Two', 'ses.two@test.local');
    const t = await login('ses.two@test.local', PASS);
    const lr = await admin.get(`/users/${u.id}/sessions`); expect(lr.status, JSON.stringify(lr.body)).toBe(200);
    const list = lr.body.data;
    expect(list).toHaveLength(1);
    expect((await as(t).get(`/users/${u.id}/sessions`)).status).toBe(403);
    expect((await admin.delete(`/users/${u.id}/sessions/${list[0].id}`)).status).toBe(200);
    expect((await me(t)).status).toBe(401);
    const t2 = await login('ses.two@test.local', PASS);
    expect((await admin.delete(`/users/${u.id}/sessions`)).status).toBe(200);
    expect((await me(t2)).status).toBe(401);
  });

  it('a session left idle past the timeout ends; screens that refresh themselves do not keep it open', async () => {
    expect((await admin.put('/compliance/settings', { idleTimeoutMinutes: 15 })).status).toBe(200);
    await mk('Ses Idle', 'ses.idle@test.local');
    const t = await login('ses.idle@test.local', PASS);
    const sid = JSON.parse(Buffer.from(t.split('.')[1], 'base64url').toString()).sid;
    // A background refresh 20 minutes after the person last touched anything does not count as activity.
    await UserSession.update({ lastSeenAt: new Date(Date.now() - 10 * 60_000) }, { where: { sid } });
    expect((await api().get('/api/v1/auth/me').set('Authorization', `Bearer ${t}`).set('X-Idle-Ms', String(20 * 60_000))).status).toBe(200);
    expect((await UserSession.findOne({ where: { sid } })).lastSeenAt.getTime()).toBeLessThan(Date.now() - 9 * 60_000);
    await UserSession.update({ lastSeenAt: new Date(Date.now() - 16 * 60_000) }, { where: { sid } });
    const r = await me(t);
    expect(r.status).toBe(401);
    expect(r.body.error.code).toBe('SESSION_IDLE');
    expect((await UserSession.findOne({ where: { sid } })).endedReason).toBe('IDLE');
    await admin.put('/compliance/settings', { idleTimeoutMinutes: 0 });
  });
});

describe('unused accounts and access review', () => {
  it('switches off staff accounts unused for the period; administrators are only flagged', async () => {
    const old = await mk('Ses Unused', 'ses.unused@test.local');
    const oldAdmin = await mk('Ses Old Admin', 'ses.oldadmin@test.local', 'ADMIN');
    const fresh = await mk('Ses Fresh', 'ses.fresh@test.local');
    const longAgo = new Date(Date.now() - 100 * 86_400_000);
    await User.update({ lastLoginAt: longAgo }, { where: { id: [old.id, oldAdmin.id] } });
    const t = await login('ses.unused@test.local', PASS); // signs in now...
    await User.update({ lastLoginAt: longAgo }, { where: { id: old.id } }); // ...but the record says 100 days ago

    const off = await disableInactiveUsers();
    expect(off).toContain(old.id);
    expect(off).not.toContain(oldAdmin.id);
    expect(off).not.toContain(fresh.id);
    expect(await User.findByPk(old.id)).toMatchObject({ active: false, deactivatedReason: 'INACTIVE' });
    expect((await me(t)).status).toBe(401);

    const review = (await admin.get('/reports/user-access-review')).body.data;
    const row = (email) => review.rows.find((r) => r.email === email);
    expect(row('ses.unused@test.local')).toMatchObject({ status: 'Off (unused)' });
    expect(row('ses.oldadmin@test.local').flags).toMatch(/Unused 100 days/);
    expect(row('ses.oldadmin@test.local').flags).toMatch(/Administrator without two-step sign-in/);

    expect((await admin.post('/users/access-review', { notes: 'x' })).status).toBe(422);
    expect((await admin.post('/users/access-review', { notes: 'Checked every login against the staff list; removed two leavers' })).status).toBe(200);
    expect((await admin.get('/reports/user-access-review')).body.data.summary.find((s) => s.label === 'Last review').value).not.toBe('Never recorded');

    // Turned back on by an administrator: the reason is cleared.
    expect((await admin.put(`/users/${old.id}`, { active: true })).status).toBe(200);
    expect(await User.findByPk(old.id)).toMatchObject({ active: true, deactivatedReason: null });
  });
});
