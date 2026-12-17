/**
 * Credit product versions: every change to the terms is a numbered version with its effective date, who and why;
 * a change dated ahead waits and is applied on its date; loans record the version they were applied under.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { addDays } from '@mc/shared';
import { as, login } from './helpers.js';
import { ProductVersion } from '../src/models/index.js';
import { today } from '../src/lib/time.js';

let admin, officer, productId, branchId;

const product = (extra = {}) => ({
  code: 'PV-W', name: 'Versioned Weekly', minPrincipal: '100', maxPrincipal: '5000', minInstalments: 2, maxInstalments: 12,
  frequencies: ['WEEKLY'], ratePct: '5', rateBasis: 'PER_MONTH', requireGuarantor: false, defaultDpdThreshold: 30, collateralPct: 0, ...extra,
});

beforeAll(async () => {
  admin = as(await login('admin@microcredit.local', 'Admin@12345'));
  branchId = (await admin.post('/branches', { code: 'PVB', name: 'Versions Branch' })).body.data.id;
  const u = await admin.post('/users', { mustChangePassword: false, name: 'Pv Officer', email: 'pv.officer@test.local', role: 'LOAN_OFFICER', branchId, password: 'Versions-pass-2026' });
  expect(u.status, JSON.stringify(u.body)).toBe(201);
  officer = as(await login('pv.officer@test.local', 'Versions-pass-2026'));
  const r = await admin.post('/products', product());
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  productId = r.body.data.id;
  expect(r.body.data.currentVersion).toBe(1);
});

describe('product versions', () => {
  it('a change now is a new version, with what changed and why; loans record their version', async () => {
    const r = await admin.put(`/products/${productId}`, { ratePct: '6', changeReason: 'Cost of funds went up' });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.data).toMatchObject({ currentVersion: 2, change: { versionNo: 2, status: 'APPLIED', effectiveFrom: today(), changes: [{ field: 'ratePct', from: '5', to: '6' }] } });
    const v = (await admin.get(`/products/${productId}/versions`)).body.data;
    expect(v.map((x) => [x.versionNo, x.status])).toEqual([[2, 'APPLIED'], [1, 'APPLIED']]);
    expect(v[0]).toMatchObject({ reason: 'Cost of funds went up', creator: { name: expect.any(String) } });

    const c = await officer.post('/customers', { branchId, firstName: 'Ama', lastName: 'Version', phone: '0247000111' });
    expect(c.status, JSON.stringify(c.body)).toBe(201);
    const loan = await officer.post('/loans', { customerId: c.body.data.id, productId, principal: '1000', instalments: 4, frequency: 'WEEKLY' });
    expect(loan.status, JSON.stringify(loan.body)).toBe(201);
    expect(loan.body.data.productVersion).toBe(2);
  });

  it('nothing changed, nothing versioned; offering or withdrawing a product is not a version', async () => {
    const same = await admin.put(`/products/${productId}`, { ratePct: '6', name: 'Versioned Weekly' });
    expect(same.body.data).toMatchObject({ currentVersion: 2, change: null });
    expect((await admin.put(`/products/${productId}`, { active: false })).body.data).toMatchObject({ active: false, currentVersion: 2 });
    await admin.put(`/products/${productId}`, { active: true });
  });

  it('a change dated ahead waits, blocks other changes, and is applied on its date', async () => {
    const tomorrow = addDays(today(), 1);
    const r = await admin.put(`/products/${productId}`, { ratePct: '7', maxPrincipal: '6000', effectiveFrom: tomorrow, changeReason: 'New year pricing' });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.data).toMatchObject({ currentVersion: 2, change: { versionNo: 3, status: 'SCHEDULED', effectiveFrom: tomorrow } });
    expect(Number(r.body.data.ratePct)).toBe(6);
    const again = await admin.put(`/products/${productId}`, { penaltyGraceDays: 3 });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('CHANGE_SCHEDULED');

    await ProductVersion.update({ effectiveFrom: today() }, { where: { productId, versionNo: 3 } }); // the date comes
    const now = (await admin.get(`/products/${productId}`)).body.data;
    expect(now).toMatchObject({ currentVersion: 3, maxPrincipal: 600_000 });
    expect(Number(now.ratePct)).toBe(7);
    expect((await admin.get(`/products/${productId}/versions`)).body.data[0]).toMatchObject({ versionNo: 3, status: 'APPLIED' });
  });

  it('a scheduled change can be cancelled', async () => {
    const r = await admin.put(`/products/${productId}`, { ratePct: '8', effectiveFrom: addDays(today(), 10) });
    const versions = (await admin.get(`/products/${productId}/versions`)).body.data;
    const id = versions.find((v) => v.versionNo === r.body.data.change.versionNo).id;
    expect((await admin.delete(`/products/${productId}/versions/${id}`)).body.data.status).toBe('CANCELLED');
    expect((await admin.delete(`/products/${productId}/versions/${id}`)).status).toBe(409);
    expect((await admin.put(`/products/${productId}`, { penaltyGraceDays: 2 })).body.data.change).toMatchObject({ status: 'APPLIED', versionNo: 5 });
  });
});
