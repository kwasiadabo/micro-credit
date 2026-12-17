/**
 * Proof of the terms presented and accepted: documents kept exactly as issued (bytes and SHA-256), acceptance
 * recorded against them, and payout waiting for it.
 */
import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { as, login } from './helpers.js';
import { Loan } from '../src/models/index.js';

const PASS = 'Accept-pass-2026';
let admin, manager, officer, cashier;
let branchId, productId;
let seq = 0;

const approvedLoan = async (first) => {
  const c = await officer.post('/customers', { branchId, firstName: first, lastName: 'Accept', phone: `027${String(6300000 + (seq += 1) * 7717).padStart(7, '0')}` });
  expect(c.status, JSON.stringify(c.body)).toBe(201);
  const l = (await officer.post('/loans', { customerId: c.body.data.id, productId, principal: '1000', instalments: 4, frequency: 'WEEKLY' })).body.data;
  expect((await manager.post(`/loans/${l.id}/approve`)).status).toBe(200);
  return l;
};
const binary = (req) => req.buffer(true).parse((res, cb) => { const b = []; res.on('data', (x) => b.push(x)); res.on('end', () => cb(null, Buffer.concat(b))); });

beforeAll(async () => {
  admin = as(await login('admin@microcredit.local', 'Admin@12345'));
  branchId = (await admin.post('/branches', { code: 'ACC', name: 'Accept Branch' })).body.data.id;
  const mk = async (name, email, role) => {
    const r = await admin.post('/users', { mustChangePassword: false, name, email, role, branchId, password: PASS });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return as(await login(email, PASS));
  };
  manager = await mk('Acc Manager', 'acc.manager@test.local', 'BRANCH_MANAGER');
  officer = await mk('Acc Officer', 'acc.officer@test.local', 'LOAN_OFFICER');
  cashier = await mk('Acc Cashier', 'acc.cashier@test.local', 'CASHIER');
  const p = await admin.post('/products', {
    code: 'ACC-W', name: 'Accept Weekly', minPrincipal: '100', maxPrincipal: '5000', minInstalments: 2, maxInstalments: 12,
    frequencies: ['WEEKLY'], ratePct: '5', rateBasis: 'PER_MONTH', requireGuarantor: false, defaultDpdThreshold: 30, collateralPct: 0,
  });
  expect(p.status, JSON.stringify(p.body)).toBe(201);
  productId = p.body.data.id;
  expect((await admin.put('/compliance/settings', { acceptanceBeforePayout: true })).status).toBe(200);
});

afterAll(async () => {
  await admin.put('/compliance/settings', { acceptanceBeforePayout: false });
});

describe('terms presented and accepted', () => {
  it('keeps each document exactly as issued, and pays out only once the terms are accepted', async () => {
    const loan = await approvedLoan('Kofi');
    let d = await cashier.post(`/loans/${loan.id}/disburse`, { method: 'CASH' });
    expect(d.status).toBe(409);
    expect(d.body.error).toMatchObject({ code: 'TERMS_NOT_ACCEPTED' });

    let a = await officer.post(`/loans/${loan.id}/acceptance`, { method: 'SIGNED', witnessName: 'Acc Officer' });
    expect(a.body.error).toMatchObject({ code: 'NOT_ISSUED' });

    const kf = await officer.post(`/loans/${loan.id}/documents/key-facts/issue`);
    expect(kf.status, JSON.stringify(kf.body)).toBe(201);
    expect(kf.body.data).toMatchObject({ docType: 'KEY_FACTS', sha256: expect.stringMatching(/^[0-9a-f]{64}$/), terms: { principal: 100_000, instalments: 4, frequency: 'WEEKLY' } });
    const ag = (await officer.post(`/loans/${loan.id}/documents/agreement/issue`)).body.data;

    // The stored file is the one issued: same bytes, same fingerprint.
    const file = await binary(as(officer.token.slice(7)).get(`/loans/${loan.id}/issued-documents/${kf.body.data.id}`));
    expect(file.status).toBe(200);
    expect(file.headers['content-type']).toMatch(/pdf/);
    expect(crypto.createHash('sha256').update(file.body).digest('hex')).toBe(kf.body.data.sha256);

    expect((await officer.post(`/loans/${loan.id}/acceptance`, { method: 'THUMBPRINT' })).status, 'witness needed').toBe(400);
    a = await officer.post(`/loans/${loan.id}/acceptance`, { method: 'THUMBPRINT', witnessName: 'Acc Officer', notes: 'Read to the customer in Twi' });
    expect(a.status, JSON.stringify(a.body)).toBe(200);
    expect(a.body.data.termsAcceptance).toMatchObject({ method: 'THUMBPRINT', keyFactsDocId: kf.body.data.id, agreementDocId: ag.id, keyFactsSha256: kf.body.data.sha256, by: 'Acc Officer' });

    const list = (await officer.get(`/loans/${loan.id}/issued-documents`)).body.data;
    expect(list.map((x) => [x.docType, x.current])).toEqual([['AGREEMENT', true], ['KEY_FACTS', true]]);

    d = await cashier.post(`/loans/${loan.id}/disburse`, { method: 'CASH' });
    expect(d.status, JSON.stringify(d.body)).toBe(200);
  });

  it('changed terms need the documents issued and accepted again', async () => {
    const loan = await approvedLoan('Adjoa');
    await officer.post(`/loans/${loan.id}/documents/key-facts/issue`);
    await officer.post(`/loans/${loan.id}/documents/agreement/issue`);
    expect((await officer.post(`/loans/${loan.id}/acceptance`, { method: 'SIGNED', witnessName: 'Acc Officer' })).status).toBe(200);
    await Loan.update({ instalments: 6 }, { where: { id: loan.id } }); // terms changed after acceptance
    expect((await cashier.post(`/loans/${loan.id}/disburse`, { method: 'CASH' })).body.error).toMatchObject({ code: 'TERMS_NOT_ACCEPTED' });
    expect((await officer.get(`/loans/${loan.id}/issued-documents`)).body.data.every((x) => !x.current)).toBe(true);
    expect((await officer.post(`/loans/${loan.id}/acceptance`, { method: 'SIGNED', witnessName: 'Acc Officer' })).body.error).toMatchObject({ code: 'NOT_ISSUED' });
  });

  it('can be switched off', async () => {
    await admin.put('/compliance/settings', { acceptanceBeforePayout: false });
    const loan = await approvedLoan('Yaw');
    expect((await cashier.post(`/loans/${loan.id}/disburse`, { method: 'CASH' })).status).toBe(200);
    await admin.put('/compliance/settings', { acceptanceBeforePayout: true });
  });
});
