/**
 * Closing ways round the access rules: user managers can't hand out more than they hold or take over administrators'
 * accounts; business records stay behind business.view; a guarantor's other loans are counted, not shown, outside
 * the user's reach; wrong passwords in a signed-in session count towards the lockout; customers are only given to
 * officers who can hold them; the SMS delivery secret stays out of request logs.
 */
import { Writable } from 'node:stream';
import express from 'express';
import pino from 'pino';
import pinoHttp from 'pino-http';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { as, login } from './helpers.js';
import { logSerializers } from '../src/app.js';
import { redactDeliveryPath } from '../src/modules/sms/delivery.js';
import { codeAt, currentStep } from '../src/lib/totp.js';

const PASS = 'Harden-pass-2026!';
let admin, itAdmin, branchId, otherBranchId, productId;
let seq = 0;
const phone = () => `020${String(5100000 + (seq += 1) * 7919).padStart(7, '0')}`;
const mkUser = async (name, email, role, b = branchId) => {
  const r = await admin.post('/users', { mustChangePassword: false, name, email, role, ...(b && { branchId: b }), password: PASS });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body.data;
};
const userClient = async (email, password = PASS) => as(await login(email, password));
const roleId = async (code) => (await admin.get('/roles')).body.data.find((r) => r.code === code);

beforeAll(async () => {
  admin = as(await login('admin@microcredit.local', 'Admin@12345'));
  branchId = (await admin.post('/branches', { code: 'HRD', name: 'Hardening Branch' })).body.data.id;
  otherBranchId = (await admin.post('/branches', { code: 'HRO', name: 'Hardening Other Branch' })).body.data.id;
  await mkUser('Ivy IT', 'h.it@test.local', 'IT_ADMIN', null);
  itAdmin = await userClient('h.it@test.local');
  const p = await admin.post('/products', { code: 'HRD-M', name: 'Hardening Monthly', minPrincipal: '100', maxPrincipal: '50000', minInstalments: 1, maxInstalments: 12, frequencies: ['MONTHLY'], ratePct: '5', rateBasis: 'PER_MONTH', requireGuarantor: false });
  expect(p.status, JSON.stringify(p.body)).toBe(201);
  productId = p.body.data.id;
});

describe('user managers cannot give themselves or others more than they hold', () => {
  it('the IT administrator cannot hand out the Administrator role or a business role, nor change their own role', async () => {
    const make = await itAdmin.post('/users', { mustChangePassword: false, name: 'Ade Admin', email: 'h.made-admin@test.local', role: 'ADMIN', password: PASS });
    expect(make.status).toBe(403);
    expect(make.body.error.message).toBe('Only an administrator can give someone the Administrator role');
    expect((await itAdmin.post('/users', { mustChangePassword: false, name: 'Cas Cashier', email: 'h.it-cashier@test.local', role: 'CASHIER', branchId, password: PASS, employeeId: null })).status).toBe(403);
    expect((await itAdmin.post('/users', { mustChangePassword: false, name: 'Ian Second', email: 'h.it2@test.local', role: 'IT_ADMIN', password: PASS })).status).toBe(201); // within what they hold

    const me = (await itAdmin.get('/auth/me')).body.data;
    const self = await itAdmin.put(`/users/${me.id}`, { role: 'ADMIN' });
    expect(self.status).toBe(403);
    const cashier = await mkUser('Cora Cashier', 'h.cashier@test.local', 'CASHIER');
    expect((await itAdmin.put(`/users/${cashier.id}`, { role: 'ADMIN' })).status).toBe(403);
    expect((await itAdmin.put(`/users/${cashier.id}`, { role: 'BRANCH_MANAGER' })).status).toBe(403);
    // An administrator still can.
    expect((await admin.put(`/users/${cashier.id}`, { role: 'BRANCH_MANAGER' })).status).toBe(200);
    expect((await admin.put(`/users/${cashier.id}`, { role: 'CASHIER' })).status).toBe(200);
    const adminMe = (await admin.get('/auth/me')).body.data;
    expect((await admin.put(`/users/${adminMe.id}`, { role: 'IT_ADMIN' })).status).toBe(403); // nobody changes their own role
  });

  it('the IT administrator cannot add permissions they lack to any role, change the Administrator role, or widen their own', async () => {
    const itRole = await roleId('IT_ADMIN');
    const adminRole = await roleId('ADMIN');
    expect((await itAdmin.put(`/roles/${itRole.id}`, { permissions: [...itRole.permissions, 'loans.approve'] })).status).toBe(403);
    expect((await itAdmin.put(`/roles/${itRole.id}`, { scope: 'BRANCH' })).status).toBe(403);
    expect((await itAdmin.put(`/roles/${adminRole.id}`, { name: 'Admin' })).status).toBe(403);
    expect((await itAdmin.post('/roles', { name: 'Back Door', scope: 'COMPANY', permissions: ['repayments.post'] })).status).toBe(403);
    const cashierRole = await roleId('CASHIER');
    expect((await itAdmin.put(`/roles/${cashierRole.id}`, { permissions: [...cashierRole.permissions, 'loans.approve'] })).status).toBe(403);
    // Taking a permission away from their own role is allowed (but never user or role management).
    const narrowed = await itAdmin.put(`/roles/${itRole.id}`, { permissions: itRole.permissions.filter((p) => p !== 'calendar.manage') });
    expect(narrowed.status, JSON.stringify(narrowed.body)).toBe(200);
    const now = narrowed.body.data.permissions;
    expect((await itAdmin.put(`/roles/${itRole.id}`, { permissions: now.filter((p) => p !== 'users.manage') })).status).toBe(400);
    expect((await itAdmin.put(`/roles/${itRole.id}`, { permissions: itRole.permissions })).status).toBe(403); // can't give it back to themselves
    // An administrator can, and can change roles freely.
    expect((await admin.put(`/roles/${itRole.id}`, { permissions: itRole.permissions })).status).toBe(200);
    expect((await admin.put(`/roles/${adminRole.id}`, { name: adminRole.name })).status).toBe(200);
    itAdmin = await userClient('h.it@test.local'); // signed out by the role change

    // An administrator who takes a permission off the Administrator role by mistake can give it back (only what it has
    // as installed), even though it is their own role.
    const fewer = await admin.put(`/roles/${adminRole.id}`, { permissions: adminRole.permissions.filter((p) => p !== 'sms.broadcast') });
    expect(fewer.status, JSON.stringify(fewer.body)).toBe(200);
    admin = as(await login('admin@microcredit.local', 'Admin@12345')); // the role change signs its users out
    const back = await admin.put(`/roles/${adminRole.id}`, { permissions: adminRole.permissions });
    expect(back.status, JSON.stringify(back.body)).toBe(200);
    expect(back.body.data.permissions).toContain('sms.broadcast');
    admin = as(await login('admin@microcredit.local', 'Admin@12345'));
  });

  it('only an administrator manages the sign-in of administrators and other user managers', async () => {
    const otherAdmin = await mkUser('Abe Admin', 'h.admin2@test.local', 'ADMIN', null);
    const otherIt = (await admin.get('/users')).body.data.find((u) => u.email === 'h.it2@test.local');
    for (const target of [otherAdmin, otherIt]) {
      expect((await itAdmin.put(`/users/${target.id}`, { password: 'Taken-over-2026!' })).status).toBe(403);
      expect((await itAdmin.put(`/users/${target.id}`, { active: false })).status).toBe(403);
      expect((await itAdmin.put(`/users/${target.id}`, { email: 'h.mine@test.local' })).status).toBe(403);
      expect((await itAdmin.post(`/users/${target.id}/unlock`)).status).toBe(403);
      expect((await itAdmin.post(`/users/${target.id}/reset-two-step`)).status).toBe(403);
      expect((await itAdmin.delete(`/users/${target.id}/sessions`)).status).toBe(403); // nor sign them out
    }
    expect((await itAdmin.put(`/users/${otherAdmin.id}`, { role: 'IT_ADMIN' })).status).toBe(403); // no demoting an administrator
    // Ordinary staff accounts are still the IT administrator's to look after.
    const cashier = (await admin.get('/users')).body.data.find((u) => u.email === 'h.cashier@test.local');
    expect((await itAdmin.put(`/users/${cashier.id}`, { password: 'Brand-new-pass-2026!' })).status).toBe(200);
    expect((await itAdmin.post(`/users/${cashier.id}/unlock`)).status).toBe(200);
    expect((await itAdmin.delete(`/users/${cashier.id}/sessions`)).status).toBe(200);
    // An administrator can do it all.
    expect((await admin.put(`/users/${otherIt.id}`, { password: 'Fresh-reset-2026!' })).status).toBe(200);
    expect((await admin.post(`/users/${otherIt.id}/unlock`)).status).toBe(200);
    expect((await admin.post(`/users/${otherIt.id}/reset-two-step`)).status).toBe(200);
    expect((await admin.delete(`/users/${otherIt.id}/sessions`)).status).toBe(200);
    expect((await admin.put(`/users/${otherAdmin.id}`, { active: false })).status).toBe(200);
  });

  it('a branch-level user manager cannot hand out, create or widen a role reaching the whole company', async () => {
    const tag = Date.now().toString(36).slice(-4).toUpperCase();
    // A branch role that manages users and roles, holding the cashier's work too.
    const cashierRole = await roleId('CASHIER');
    const mgr = (await admin.post('/roles', { name: `Branch Users ${tag}`, code: `BU${tag}`, scope: 'BRANCH', permissions: [...new Set([...cashierRole.permissions, 'users.manage', 'roles.manage'])] })).body.data;
    expect(mgr.code).toBe(`BU${tag}`);
    // A company-wide role with nothing the branch manager lacks.
    const wide = (await admin.post('/roles', { name: `Wide Cashier ${tag}`, code: `WC${tag}`, scope: 'COMPANY', permissions: cashierRole.permissions })).body.data;
    await mkUser(`Bram Users ${tag}`, `h.bu${tag.toLowerCase()}@test.local`, mgr.code);
    const branchMgr = await userClient(`h.bu${tag.toLowerCase()}@test.local`);
    const give = await branchMgr.post('/users', { mustChangePassword: false, name: `Wade Wide ${tag}`, email: `h.wide${tag.toLowerCase()}@test.local`, role: wide.code, branchId, password: PASS });
    expect(give.status).toBe(403);
    expect(give.body.error.message).toMatch(/reaches the whole company, wider than your own role \(their branch\)/);
    expect((await branchMgr.post('/roles', { name: `Mine Wide ${tag}`, scope: 'COMPANY', permissions: cashierRole.permissions })).status).toBe(403);
    const narrow = (await branchMgr.post('/roles', { name: `Mine Narrow ${tag}`, scope: 'BRANCH', permissions: cashierRole.permissions })).body.data;
    expect(narrow.code).toBeTruthy();
    expect((await branchMgr.put(`/roles/${narrow.id}`, { scope: 'COMPANY' })).status).toBe(403);
    // Within their reach it still works.
    const cashier = (await admin.get('/users')).body.data.find((u) => u.email === 'h.cashier@test.local');
    const ok = await branchMgr.put(`/users/${cashier.id}`, { role: narrow.code });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect((await branchMgr.put(`/users/${cashier.id}`, { role: wide.code })).status).toBe(403);
    expect((await admin.put(`/users/${cashier.id}`, { role: 'CASHIER' })).status).toBe(200);
  });
});

describe('business records need business.view', () => {
  it('the IT administrator cannot read customers\' compliance records, collateral, follow-up or the ledger export', async () => {
    for (const url of ['/compliance/customers/1/kyc-reviews', '/compliance/customers/1/consents', '/compliance/customers/1/credit-checks', '/compliance/loans/1/security', '/compliance/cash-collateral', '/compliance/collateral', '/ops/loans/1/actions', '/finance/export?format=xero']) {
      expect((await itAdmin.get(url)).status, url).toBe(403);
    }
    // The compliance officer keeps the collateral register, but the ledger export is for those who read the books.
    await mkUser('Cobi Compliance', 'h.co@test.local', 'COMPLIANCE_OFFICER', null);
    const co = await userClient('h.co@test.local');
    expect((await co.get('/compliance/collateral')).status).toBe(200);
    expect((await co.get('/finance/export?format=xero')).status).toBe(403);
  });
});

describe('guarantor exposure stays within the user\'s reach', () => {
  it('loans outside the officer\'s portfolio are counted in the totals but not named', async () => {
    await mkUser('Owusu Officer', 'h.officer1@test.local', 'LOAN_OFFICER');
    await mkUser('Oko Officer', 'h.officer2@test.local', 'LOAN_OFFICER');
    const o1 = await userClient('h.officer1@test.local');
    const o2 = await userClient('h.officer2@test.local');
    const gPhone = '0209991234';
    const loanFor = async (officer, first) => {
      const c = (await officer.post('/customers', { branchId, firstName: first, lastName: 'Backed', phone: phone(), guarantors: [{ name: 'Gina Guarantor', phone: gPhone }] })).body.data;
      const full = (await officer.get(`/customers/${c.id}`)).body.data;
      const l = await officer.post('/loans', { customerId: c.id, productId, principal: '1000', instalments: 2, frequency: 'MONTHLY', guarantorId: full.guarantors[0].id });
      expect(l.status, JSON.stringify(l.body)).toBe(201);
      return l.body.data;
    };
    const mine = await loanFor(o1, 'Mansa');
    const theirs = await loanFor(o2, 'Theodora');
    const sec = (await o1.get(`/compliance/loans/${mine.id}/security`)).body.data;
    const e = sec.guarantor.exposure;
    expect(e.guaranteed.map((g) => g.id)).toEqual([mine.id]);
    expect(e.guaranteedElsewhere).toBe(1);
    expect(e.guaranteedTotal).toBe(200_000); // both loans counted
    expect(JSON.stringify(e)).not.toContain(theirs.loanNo);
    expect(JSON.stringify(e)).not.toContain('Theodora');
    // Someone who sees the whole company sees both.
    const all = (await admin.get(`/compliance/loans/${mine.id}/security`)).body.data.guarantor.exposure;
    expect(all.guaranteed).toHaveLength(2);
    expect(all.guaranteedElsewhere).toBe(0);
  });
});

describe('wrong passwords in a signed-in session count towards the lockout', () => {
  it('changing the password: five wrong current passwords lock the account', async () => {
    const u = await mkUser('Lock Changer', 'h.lock1@test.local', 'CASHIER');
    const t = await userClient('h.lock1@test.local');
    for (let i = 1; i < 5; i += 1) expect((await t.post('/auth/change-password', { currentPassword: 'Wrong-pass-2026', newPassword: 'New-pass-2026!x' })).status).toBe(400);
    const fifth = await t.post('/auth/change-password', { currentPassword: 'Wrong-pass-2026', newPassword: 'New-pass-2026!x' });
    expect(fifth.status).toBe(429);
    expect(fifth.body.error.code).toBe('ACCOUNT_LOCKED');
    // Locked: not even the right password is tried.
    expect((await t.post('/auth/change-password', { currentPassword: PASS, newPassword: 'New-pass-2026!x' })).status).toBe(429);
    expect((await admin.post(`/users/${u.id}/unlock`)).status).toBe(200);
    expect((await t.post('/auth/change-password', { currentPassword: PASS, newPassword: 'New-pass-2026!x' })).status).toBe(200);
  });

  it('turning off two-step sign-in: wrong passwords and wrong codes count, and a locked account is refused', async () => {
    const u = await mkUser('Lock Twostep', 'h.lock2@test.local', 'CASHIER');
    const t = await userClient('h.lock2@test.local');
    const secret = (await t.post('/auth/mfa/setup')).body.data.secret.replace(/ /g, '');
    expect((await t.post('/auth/mfa/enable', { code: codeAt(secret, currentStep()) })).status).toBe(200);
    for (let i = 1; i < 3; i += 1) expect((await t.post('/auth/mfa/disable', { password: 'Wrong-pass-2026', code: '000000' })).status).toBe(400);
    for (let i = 3; i < 5; i += 1) expect((await t.post('/auth/mfa/disable', { password: PASS, code: '000000' })).status).toBe(400);
    expect((await t.post('/auth/mfa/disable', { password: 'Wrong-pass-2026', code: '000000' })).status).toBe(429);
    const step = currentStep() + 1;
    expect((await t.post('/auth/mfa/disable', { password: PASS, code: codeAt(secret, step) })).status).toBe(429);
    expect((await admin.post(`/users/${u.id}/unlock`)).status).toBe(200);
    expect((await t.post('/auth/mfa/disable', { password: PASS, code: codeAt(secret, step) })).status).toBe(200);
  });
});

describe('customers are given only to officers who can hold them', () => {
  it('a branch manager cannot give a customer to an inactive officer, a non-officer or another branch\'s officer', async () => {
    await mkUser('Mona Manager', 'h.manager@test.local', 'BRANCH_MANAGER');
    const mgr = await userClient('h.manager@test.local');
    const officer = await mkUser('Ofosu Officer', 'h.officer3@test.local', 'LOAN_OFFICER');
    const gone = await mkUser('Gone Officer', 'h.officer-gone@test.local', 'LOAN_OFFICER');
    expect((await admin.put(`/users/${gone.id}`, { active: false })).status).toBe(200);
    const away = await mkUser('Away Officer', 'h.officer-away@test.local', 'LOAN_OFFICER', otherBranchId);
    const cashier = (await admin.get('/users')).body.data.find((u) => u.email === 'h.cashier@test.local');
    const body = (officerId) => ({ branchId, firstName: 'Assigned', lastName: 'Customer', phone: phone(), officerId });
    expect((await mgr.post('/customers', body(gone.id))).status).toBe(400);
    expect((await mgr.post('/customers', body(cashier.id))).status).toBe(400);
    expect((await mgr.post('/customers', body(away.id))).status).toBe(403);
    const c = await mgr.post('/customers', body(officer.id));
    expect(c.status, JSON.stringify(c.body)).toBe(201);
    expect((await mgr.put(`/customers/${c.body.data.id}`, { officerId: cashier.id })).status).toBe(400);
    expect((await mgr.put(`/customers/${c.body.data.id}`, { officerId: away.id })).status).toBe(403);
    expect((await mgr.put(`/customers/${c.body.data.id}`, { firstName: 'Renamed', officerId: officer.id })).status).toBe(200); // the same officer again is fine
  });
});

describe('request logs', () => {
  it('never carry the SMS delivery-report secret', async () => {
    expect(redactDeliveryPath('/api/v1/sms/delivery/0123456789abcdef0123456789abcdef?status=DELIVRD')).toBe('/api/v1/sms/delivery/[redacted]?status=DELIVRD');
    expect(redactDeliveryPath('/api/v1/loans/5')).toBe('/api/v1/loans/5');
    const lines = [];
    const stream = new Writable({ write(chunk, _enc, cb) { lines.push(String(chunk)); cb(); } });
    const app = express();
    app.use(pinoHttp({ logger: pino(stream), serializers: logSerializers }));
    app.all('*', (_req, res) => res.json({ ok: true }));
    await request(app).post('/api/v1/sms/delivery/0123456789abcdef0123456789abcdef');
    const log = lines.join('');
    expect(log).toContain('/api/v1/sms/delivery/[redacted]');
    expect(log).not.toContain('0123456789abcdef0123456789abcdef');
  });
});
