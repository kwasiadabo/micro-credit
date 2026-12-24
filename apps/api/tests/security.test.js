/**
 * Security regression suite: authentication, session revocation, lockout, authorization (RBAC + object
 * level), mass assignment, business-rule abuse, uploads, export injection and HTTP hardening.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import jwt from 'jsonwebtoken';
import { addDays } from '@mc/shared';
import env from '../src/config/env.js';
import { today } from '../src/lib/time.js';
import { neutralise } from '../src/modules/reports/export.js';
import { Loan, sequelize } from '../src/models/index.js';
import { api, as, login } from './helpers.js';

const PASS = 'Secure-pass-2026';
const ADMIN = ['admin@microcredit.local', 'Admin@12345'];
let admin, mgrA, offA, offA2, cashA, mgrB, offB;
let branchA, branchB, productId, customerId, loanId, repaymentId, savingsId, docId, offAId, bankB;

async function mkUser(name, email, role, branchId) {
  const r = await admin.post('/users', { mustChangePassword: false, name, email, role, branchId, password: PASS });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body.data;
}

beforeAll(async () => {
  admin = as(await login(...ADMIN));
  branchA = (await admin.post('/branches', { code: 'SA', name: 'Sec A' })).body.data.id;
  branchB = (await admin.post('/branches', { code: 'SB', name: 'Sec B' })).body.data.id;
  await mkUser('Sec Manager A', 'mgr.a@sec.test', 'BRANCH_MANAGER', branchA);
  offAId = (await mkUser('Sec Officer A', 'off.a@sec.test', 'LOAN_OFFICER', branchA)).id;
  await mkUser('Sec Officer A2', 'off.a2@sec.test', 'LOAN_OFFICER', branchA);
  await mkUser('Sec Cashier A', 'cash.a@sec.test', 'CASHIER', branchA);
  await mkUser('Sec Manager B', 'mgr.b@sec.test', 'BRANCH_MANAGER', branchB);
  await mkUser('Sec Officer B', 'off.b@sec.test', 'LOAN_OFFICER', branchB);
  [mgrA, offA, offA2, cashA, mgrB, offB] = await Promise.all(
    ['mgr.a', 'off.a', 'off.a2', 'cash.a', 'mgr.b', 'off.b'].map(async (u) => as(await login(`${u}@sec.test`, PASS))),
  );
  productId = (
    await admin.post('/products', {
      code: 'SEC',
      name: 'Security test product',
      minPrincipal: '100',
      maxPrincipal: '5000',
      minInstalments: 1,
      maxInstalments: 12,
      frequencies: ['MONTHLY'],
      ratePct: '5',
      rateBasis: 'PER_MONTH',
    })
  ).body.data.id;
  const c = await offA.post('/customers', { branchId: branchA, firstName: 'Ama', lastName: 'Secure', phone: '0240000001', openSavings: true });
  customerId = c.body.data.id;
  const detail = (await offA.get(`/customers/${customerId}`)).body.data;
  savingsId = detail.accounts[0].id;
  loanId = (await offA.post('/loans', { customerId, productId, principal: '1000', instalments: 3, frequency: 'MONTHLY' })).body.data.id;
  await mgrA.post(`/loans/${loanId}/approve`);
  expect((await cashA.post(`/loans/${loanId}/disburse`, { method: 'CASH' })).status).toBe(200);
  repaymentId = (await cashA.post(`/loans/${loanId}/repayments`, { amount: '50', method: 'CASH' })).body.data.id;
  const png = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex');
  const up = await api().post(`/api/v1/customers/${customerId}/documents`).set('Authorization', offA.token).field('docType', 'ID_CARD').attach('file', png, { filename: 'id.png', contentType: 'image/png' });
  expect(up.status, JSON.stringify(up.body)).toBe(201);
  docId = up.body.data.id;
  const bank = await admin.post('/bank-accounts', { bankName: 'Branch B Bank', accountName: 'Sec B ops', accountNumber: '900100200', branchId: branchB });
  expect(bank.status, JSON.stringify(bank.body)).toBe(201);
  bankB = bank.body.data.id;
});

describe('authentication & tokens', () => {
  const me = (token) => api().get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`);

  it('rejects forged, unsigned, foreign-audience and URL-borne tokens', async () => {
    const good = (await api().post('/api/v1/auth/login').send({ username: ADMIN[0], password: ADMIN[1] })).body.data.token;
    expect((await me(good)).status).toBe(200);
    const payload = jwt.decode(good);
    const none = `${Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url')}.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.`;
    expect((await me(none)).status).toBe(401);
    expect((await me(jwt.sign(payload, 'attacker-guess-secret-attacker-guess-secret'))).status).toBe(401);
    const { iss, aud, ...rest } = payload;
    expect((await me(jwt.sign({ ...rest, aud: 'other-app' }, env.JWT_SECRET, { issuer: iss }))).status).toBe(401);
    expect((await me(jwt.sign({ ...rest, sub: '1', sv: 0 }, env.JWT_SECRET, { algorithm: 'HS512', issuer: iss, audience: aud }))).status).toBe(401);
    expect((await api().get(`/api/v1/auth/me?token=${good}`)).status).toBe(401);
  });

  it('sign-out revokes the token on the server', async () => {
    const t = await login('off.a2@sec.test', PASS);
    expect((await me(t)).status).toBe(200);
    expect((await api().post('/api/v1/auth/logout').set('Authorization', `Bearer ${t}`)).status).toBe(200);
    expect((await me(t)).status).toBe(401);
    offA2 = as(await login('off.a2@sec.test', PASS));
  });

  it('password change enforces policy, revokes other sessions and returns a working token', async () => {
    await mkUser('Sec Pw User', 'pw.user@sec.test', 'LOAN_OFFICER', branchA);
    const t1 = await login('pw.user@sec.test', PASS);
    const t2 = await login('pw.user@sec.test', PASS);
    const change = (body) => api().post('/api/v1/auth/change-password').set('Authorization', `Bearer ${t1}`).send(body);
    expect((await change({ currentPassword: 'wrong', newPassword: 'Another-pass-2027' })).status).toBe(400);
    expect((await change({ currentPassword: PASS, newPassword: 'short1' })).status).toBe(400);
    expect((await change({ currentPassword: PASS, newPassword: 'onlyletterslong' })).status).toBe(400);
    expect((await change({ currentPassword: PASS, newPassword: 'pw.user-2026-x' })).body.error.message).toMatch(/username/);
    const ok = await change({ currentPassword: PASS, newPassword: 'Another-pass-2027' });
    expect(ok.status).toBe(200);
    expect((await me(t2)).status).toBe(401); // other device signed out
    expect((await me(ok.body.data.token)).status).toBe(200);
  });

  it('locks an account after 5 failures, without revealing whether accounts exist', async () => {
    await mkUser('Sec Lock User', 'lock.user@sec.test', 'CASHIER', branchA);
    const attempt = (username, password) => api().post('/api/v1/auth/login').send({ username, password });
    const real = await attempt('lock.user@sec.test', 'nope');
    const fake = await attempt('nobody@sec.test', 'nope');
    expect([real.status, real.body.error.message]).toEqual([fake.status, fake.body.error.message]); // no enumeration
    for (let i = 0; i < 4; i += 1) {
      await attempt('lock.user@sec.test', 'nope');
      await attempt('nobody@sec.test', 'nope');
    }
    const lockedReal = await attempt('lock.user@sec.test', PASS); // correct password, still locked
    const lockedFake = await attempt('nobody@sec.test', 'nope');
    expect(lockedReal.status).toBe(429);
    expect(lockedReal.body.error.code).toBe('ACCOUNT_LOCKED');
    expect([lockedFake.status, lockedFake.body.error.code]).toEqual([429, 'ACCOUNT_LOCKED']);
    const users = (await admin.get('/users')).body.data;
    const locked = users.find((u) => u.email === 'lock.user@sec.test');
    expect(new Date(locked.lockedUntil) > new Date()).toBe(true);
    expect((await mgrA.post(`/users/${locked.id}/unlock`)).status).toBe(403);
    expect((await admin.post(`/users/${locked.id}/unlock`)).status).toBe(200);
    expect((await attempt('lock.user@sec.test', PASS)).status).toBe(200);
  });

  it('guesses sent at the same moment still lock the account after 5', async () => {
    await mkUser('Sec Race User', 'race.user@sec.test', 'CASHIER', branchA);
    const attempt = (password) => api().post('/api/v1/auth/login').send({ username: 'race.user@sec.test', password });
    const results = await Promise.all(Array.from({ length: 12 }, () => attempt('nope')));
    expect(results.every((r) => [401, 429].includes(r.status))).toBe(true);
    // However the guesses interleaved, the account ends up locked: the right password is refused.
    expect((await attempt(PASS)).status).toBe(429);
    const u = (await admin.get('/users')).body.data.find((x) => x.email === 'race.user@sec.test');
    expect(new Date(u.lockedUntil) > new Date()).toBe(true);
    expect((await admin.post(`/users/${u.id}/unlock`)).status).toBe(200);
  });

  it('staff without user management see names only in the staff list', async () => {
    const list = (await offA.get('/users')).body.data;
    expect(list.length).toBeGreaterThan(0);
    for (const u of list) {
      expect(Object.keys(u).sort()).toEqual(['active', 'branch', 'branchId', 'employee', 'id', 'name', 'role']);
    }
    const full = (await admin.get('/users')).body.data.find((u) => u.email === 'off.a@sec.test');
    expect(full).toHaveProperty('lockedUntil');
  });

  it('disabled or demoted users lose access immediately', async () => {
    const u = await mkUser('Sec Temp', 'temp.user@sec.test', 'BRANCH_MANAGER', branchA);
    const t = await login('temp.user@sec.test', PASS);
    expect((await me(t)).status).toBe(200);
    await admin.put(`/users/${u.id}`, { role: 'CASHIER' });
    expect((await me(t)).status).toBe(401); // role change revokes
    const t2 = await login('temp.user@sec.test', PASS);
    await admin.put(`/users/${u.id}`, { active: false });
    expect((await me(t2)).status).toBe(401);
    const again = await api().post('/api/v1/auth/login').send({ username: 'temp.user@sec.test', password: PASS });
    expect([again.status, again.body.error.message]).toEqual([401, 'Username or password is incorrect']);
  });

  it('enforces the password policy when admins create users', async () => {
    for (const password of ['short', 'alllettersnodigits', 'Admin@12345', 'weakuser.x-2026']) {
      const r = await admin.post('/users', { mustChangePassword: false, name: 'Weak', email: 'weakuser.x@sec.test', role: 'CASHIER', branchId: branchA, password });
      expect(r.status, password).toBe(400);
    }
  });

  it('never returns password hashes or session counters', async () => {
    const users = JSON.stringify((await admin.get('/users')).body);
    expect(users).not.toMatch(/passwordHash|sessionVersion|failedLoginCount|\$argon2/);
    const loginBody = JSON.stringify((await api().post('/api/v1/auth/login').send({ username: ADMIN[0], password: ADMIN[1] })).body);
    expect(loginBody).not.toMatch(/passwordHash|\$argon2/);
  });
});

describe('authorization', () => {
  it('requires authentication on every business endpoint', async () => {
    for (const path of ['/users', '/branches', '/customers', '/loans', '/repayments', '/accounts', '/reports', '/reports/arrears', '/dashboard', '/dashboard/overview', '/collections', '/arrears', '/cheques', '/bank-accounts', '/products', '/audit', '/eod', '/calendar/settings']) {
      expect((await api().get(`/api/v1${path}`)).status, path).toBe(401);
    }
  });

  it('blocks role escalation and admin-only actions for staff', async () => {
    const meId = offAId;
    expect((await offA.put(`/users/${meId}`, { role: 'ADMIN' })).status).toBe(403);
    expect((await mgrA.post('/users', { mustChangePassword: false, name: 'X', email: 'x@sec.test', role: 'ADMIN', password: PASS })).status).toBe(403);
    expect((await offA.post('/products', {})).status).toBe(403);
    expect((await offA.post('/eod/run', {})).status).toBe(403);
    expect((await offA.get('/audit')).status).toBe(403);
    expect((await mgrA.post('/bank-accounts', { bankName: 'X', accountName: 'X', accountNumber: '1234' })).status).toBe(403);
    expect((await offA.put('/calendar/settings', { companyName: 'Hacked' })).status).toBe(403);
    // An officer can only ask to reverse (202), never reverse or approve it themselves.
    const asked = await offA.post(`/repayments/${repaymentId}/reverse`, { reason: 'trying it on' });
    expect(asked.status, JSON.stringify(asked.body)).toBe(202);
    expect((await offA.post(`/approval-requests/${asked.body.data.requested.id}/approve`)).status).toBe(403);
    expect((await offA.post(`/approval-requests/${asked.body.data.requested.id}/cancel`, {})).status).toBe(200);
    expect((await cashA.post(`/loans/${loanId}/write-off`, { reason: 'trying it on' })).status).toBe(403);
  });

  it('prevents access to other portfolios and branches (IDOR)', async () => {
    const forbidden = [
      [offA2, `/customers/${customerId}`],
      [offA2, `/loans/${loanId}`],
      [offA2, `/loans/${loanId}/schedule?format=pdf`],
      [offA2, `/loans/${loanId}/statement`],
      [offA2, `/loans/${loanId}/ledger`],
      [offA2, `/repayments/${repaymentId}/receipt`],
      [offA2, `/accounts/${savingsId}/statement`],
      [offA2, `/customers/${customerId}/documents/${docId}`],
      [mgrB, `/customers/${customerId}`],
      [mgrB, `/loans/${loanId}`],
      [offB, `/reports/payment-schedule?loanId=${loanId}`],
      [offB, `/reports/loan-statement?loanId=${loanId}`],
    ];
    for (const [who, path] of forbidden) expect((await who.get(path)).status, path).toBe(403);
    expect((await mgrB.post(`/loans/${loanId}/repayments`, { amount: '10', method: 'CASH' })).status).toBe(403);
    expect((await mgrB.post(`/accounts/${savingsId}/deposit`, { amount: '10' })).status).toBe(403);
    // Lists are filtered rather than refused.
    expect((await offB.get('/loans')).body.data.some((l) => l.id === loanId)).toBe(false);
    // Loan repayment page: running loans of the officer's own customers only, even within the same branch.
    const running = (who) => who.get('/loans?status=ACTIVE&pageSize=100').then((r) => r.body.data);
    expect((await running(offA)).some((l) => l.id === loanId)).toBe(true);
    expect((await running(offA2)).some((l) => l.id === loanId)).toBe(false);
    expect((await running(offA)).every((l) => l.status === 'ACTIVE' && l.officerId === offAId)).toBe(true);
    // With withDue, each running loan says what is owed now and whether it is overdue.
    const withDue = (await offA.get('/loans?status=ACTIVE&withDue=true&pageSize=100')).body.data.find((l) => l.id === loanId);
    expect(withDue.due).toMatchObject({ state: expect.stringMatching(/^(OVERDUE|DUE_TODAY|UPCOMING)$/), amount: expect.any(Number) });
    if (withDue.due.state === 'OVERDUE') expect(withDue.due.amount).toBeGreaterThanOrEqual(withDue.due.overdue);
    else expect(withDue.due.overdue).toBe(0);
    expect((await running(offA)).find((l) => l.id === loanId).due).toBeUndefined(); // only when asked
    expect((await mgrB.get('/arrears')).body.data.rows.some((r) => r.loanId === loanId)).toBe(false);
    expect((await mgrB.get('/collections')).body.data.rows.some((r) => r.loanId === loanId)).toBe(false);
    expect((await offB.get(`/reports/disbursements?branchId=${branchA}`)).body.data.rows).toHaveLength(0);
  });

  it('ignores mass-assigned fields and protects KYC decisions', async () => {
    const c = await offA.post('/customers', { branchId: branchA, firstName: 'Mass', lastName: 'Assign', phone: '0240000099', customerNo: 'HACK1', createdBy: 1, kycStatus: 'VERIFIED', id: 99999 });
    expect(c.status).toBe(403); // officers may not set KYC
    const c2 = await offA.post('/customers', { branchId: branchA, firstName: 'Mass', lastName: 'Assign', phone: '0240000099', customerNo: 'HACK1', createdBy: 1, id: 99999 });
    expect(c2.status).toBe(201);
    expect(c2.body.data.customerNo).not.toBe('HACK1');
    expect(c2.body.data.id).not.toBe(99999);
    expect((await offA.put(`/customers/${c2.body.data.id}`, { kycStatus: 'VERIFIED' })).status).toBe(403);
    expect((await offA.put(`/customers/${c2.body.data.id}`, { status: 'BLACKLISTED' })).status).toBe(403);
    expect((await mgrA.put(`/customers/${c2.body.data.id}`, { kycStatus: 'VERIFIED' })).status).toBe(200);
    // Officers can still edit everything else, even when the form resubmits the unchanged KYC/status.
    const ed = await offA.put(`/customers/${c2.body.data.id}`, { phone: '0240000100', kycStatus: 'VERIFIED', status: 'ACTIVE' });
    expect(ed.status, JSON.stringify(ed.body)).toBe(200);
    expect(ed.body.data.phone).toBe('0240000100');
    expect((await offA.put(`/customers/${c2.body.data.id}`, { kycStatus: 'REJECTED' })).status).toBe(403);
    expect((await offA.put(`/customers/${c2.body.data.id}`, { branchId: branchB })).status).toBe(403);
    // Partial update must not reset other fields to schema defaults.
    const before = (await admin.get(`/products/${productId}`)).body.data;
    await admin.put(`/products/${productId}`, { name: 'Security test product (renamed)' });
    const after = (await admin.get(`/products/${productId}`)).body.data;
    expect([after.penaltyMode, after.active, after.defaultDpdThreshold, after.charges.length]).toEqual([before.penaltyMode, before.active, before.defaultDpdThreshold, before.charges.length]);
  });

  it('officers cannot book loans under other officers; managers only within their branch', async () => {
    const otherOfficer = (await admin.get('/users?role=LOAN_OFFICER')).body.data.find((u) => u.email === 'off.a2@sec.test').id;
    const officerB = (await admin.get('/users?role=LOAN_OFFICER')).body.data.find((u) => u.email === 'off.b@sec.test').id;
    const base = { customerId, productId, principal: '500', instalments: 2, frequency: 'MONTHLY' };
    expect((await offA.post('/loans', { ...base, officerId: otherOfficer })).status).toBe(403);
    expect((await mgrA.post('/loans', { ...base, officerId: officerB })).status).toBe(403);
    expect((await mgrA.post('/loans', { ...base, officerId: otherOfficer })).status).toBe(201);
  });

  it('limits backdating to managers and branch-reserved bank accounts to their branch', async () => {
    const old = addDays(today(), -10);
    await Loan.update({ disbursementDate: addDays(today(), -30) }, { where: { id: loanId } }); // so a 10-day-old payment is otherwise valid
    expect((await cashA.post(`/loans/${loanId}/repayments`, { amount: '10', method: 'CASH', paymentDate: old })).status).toBe(403);
    expect((await cashA.post(`/loans/${loanId}/repayments`, { amount: '10', method: 'CASH', paymentDate: addDays(today(), -2) })).status).toBe(201);
    expect((await mgrA.post(`/loans/${loanId}/repayments`, { amount: '10', method: 'CASH', paymentDate: old })).status).toBe(201);

    const l2 = (await offA.post('/loans', { customerId, productId, principal: '300', instalments: 1, frequency: 'MONTHLY' })).body.data.id;
    await mgrA.post(`/loans/${l2}/approve`);
    const r = await cashA.post(`/loans/${l2}/disburse`, { method: 'CHEQUE', bankAccountId: bankB, cheque: { number: 'SEC-1' } });
    expect(r.status, JSON.stringify(r.body)).toBe(403);
    expect(r.body.error.message).toMatch(/another branch/);
    await Loan.update({ applicationDate: addDays(today(), -20) }, { where: { id: l2 } });
    expect((await cashA.post(`/loans/${l2}/disburse`, { method: 'CASH', disbursementDate: addDays(today(), -10) })).status).toBe(403);
  });

  it('rejects absurd amounts and oversized collections', async () => {
    expect((await cashA.post(`/loans/${loanId}/repayments`, { amount: '99999999999999', method: 'CASH' })).status).toBe(422);
    expect((await cashA.post(`/loans/${loanId}/repayments`, { amount: '-5', method: 'CASH' })).status).toBe(422);
    expect((await cashA.post('/cheques/clear', { ids: Array.from({ length: 500 }, (_, i) => i + 1) })).status).toBe(422);
  });
});

describe('files, exports and HTTP hardening', () => {
  it('rejects disguised uploads and sandboxes served documents', async () => {
    const fake = Buffer.from('<script>alert(document.cookie)</script>');
    const r = await api().post(`/api/v1/customers/${customerId}/documents`).set('Authorization', offA.token).field('docType', 'OTHER').attach('file', fake, { filename: 'invoice.pdf', contentType: 'application/pdf' });
    expect(r.status).toBe(400);
    const doc = await api().get(`/api/v1/customers/${customerId}/documents/${docId}`).set('Authorization', offA.token);
    expect(doc.status).toBe(200);
    expect(doc.headers['content-security-policy']).toMatch(/sandbox/);
    expect(doc.headers['content-type']).toMatch(/image\/png/);
  });

  it('neutralises spreadsheet formulas in exported text', () => {
    expect(neutralise('=HYPERLINK("http://evil","x")')).toBe(`'=HYPERLINK("http://evil","x")`);
    expect(neutralise('+233 24 000 0000')).toBe(`'+233 24 000 0000`);
    expect(neutralise('@SUM(A1)')).toBe(`'@SUM(A1)`);
    expect(neutralise('Ama Mensah')).toBe('Ama Mensah');
  });

  it('sends security headers and never caches API data', async () => {
    const r = await admin.get('/dashboard');
    expect(r.headers['x-powered-by']).toBeUndefined();
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(r.headers['cache-control']).toBe('no-store');
    expect(r.headers['strict-transport-security']).toBeDefined();
    expect(r.headers['x-frame-options']).toBe('SAMEORIGIN');
  });

  it('hides internals in error responses', async () => {
    const r = await api().post('/api/v1/auth/login').set('Content-Type', 'application/json').send('{"username": ');
    expect(r.status).toBe(400);
    expect(JSON.stringify(r.body)).not.toMatch(/at .*\.js|stack|SequelizeDatabaseError/);
  });
});

afterAll(async () => sequelize.close());

describe('the same payment is never recorded twice', () => {
  const send = (who, url, body, key) => api().post(`/api/v1${url}`).set('Authorization', who.token).set('Idempotency-Key', key).send(body);
  const count = async () => (await sequelize.query('SELECT COUNT(*) AS n FROM Repayments WHERE loanId = :loanId', { replacements: { loanId }, type: 'SELECT' }))[0].n;

  it('a save sent again with its idempotency key gets the first answer and changes nothing', async () => {
    const key = `test-${Date.now()}-repay`;
    const before = await count();
    const body = { amount: '7.35', method: 'CASH' };
    const [a, b] = await Promise.all([send(cashA, `/loans/${loanId}/repayments`, body, key), send(cashA, `/loans/${loanId}/repayments`, body, key)]);
    // Two at once: one is done, the other is told it is under way or (if it came after) answered the same.
    const done = [a, b].filter((r) => r.status === 201);
    if (!done.length) throw new Error(JSON.stringify([a.status, a.body, b.status, b.body]));
    expect(done.length).toBeGreaterThanOrEqual(1);
    for (const r of [a, b]) expect([201, 409]).toContain(r.status);
    const again = await send(cashA, `/loans/${loanId}/repayments`, body, key);
    expect(again.status).toBe(201);
    expect(again.headers['idempotent-replayed']).toBe('true');
    expect(again.body.data.receiptNo).toBe(done[0].body.data.receiptNo);
    expect(await count()).toBe(before + 1);
    // The same key for something else is refused; another person's key is their own.
    expect((await send(cashA, `/loans/${loanId}/repayments`, { amount: '7.36', method: 'CASH' }, key)).body.error.code).toBe('IDEMPOTENCY_MISMATCH');
    expect((await send(cashA, `/loans/${loanId}/repayments`, body, 'bad key!')).status).toBe(400);
  });

  it('the same amount on the same loan within minutes is refused unless confirmed', async () => {
    const before = await count();
    const first = await cashA.post(`/loans/${loanId}/repayments`, { amount: '4.20', method: 'CASH' });
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    const second = await cashA.post(`/loans/${loanId}/repayments`, { amount: '4.20', method: 'CASH' });
    expect(second.status).toBe(409);
    expect(second.body.error).toMatchObject({ code: 'POSSIBLE_DUPLICATE', details: { earlier: { ref: first.body.data.receiptNo } } });
    expect(await count()).toBe(before + 1);
    const confirmed = await cashA.post(`/loans/${loanId}/repayments`, { amount: '4.20', method: 'CASH', confirmDuplicate: true });
    expect(confirmed.status).toBe(201);
    expect(confirmed.body.data.receiptNo).not.toBe(first.body.data.receiptNo);
    // A MoMo transaction ID already used on the loan is refused too, whatever the amount.
    expect((await cashA.post(`/loans/${loanId}/repayments`, { amount: '1.10', method: 'MOBILE_MONEY', reference: 'MP-DUP-1' })).status).toBe(201);
    expect((await cashA.post(`/loans/${loanId}/repayments`, { amount: '1.25', method: 'MOBILE_MONEY', reference: 'MP-DUP-1' })).body.error.code).toBe('POSSIBLE_DUPLICATE');
  });

  it('the same savings deposit twice is refused unless confirmed', async () => {
    expect((await cashA.post(`/accounts/${savingsId}/deposit`, { amount: '3.30' })).status).toBe(201);
    const again = await cashA.post(`/accounts/${savingsId}/deposit`, { amount: '3.30' });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('POSSIBLE_DUPLICATE');
    expect((await cashA.post(`/accounts/${savingsId}/deposit`, { amount: '3.30', confirmDuplicate: true })).status).toBe(201);
  });
});
