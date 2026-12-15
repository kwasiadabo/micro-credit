/** Codes left blank are generated: products and charges, branches, savings products, ledger accounts, staff numbers. */
import { beforeAll, expect, it } from 'vitest';
import { as, login } from './helpers.js';

let admin;
beforeAll(async () => { admin = as(await login('admin@microcredit.local', 'Admin@12345')); });

const product = (name, extra = {}) => admin.post('/products', { name, minPrincipal: '100', maxPrincipal: '1000', minInstalments: 1, maxInstalments: 12, frequencies: ['MONTHLY'], ratePct: '5', rateBasis: 'PER_MONTH', ...extra });

it('credit products and their charges get codes from their names', async () => {
  const a = await product('Market Women Weekly', { charges: [{ name: 'Insurance premium', calcType: 'PERCENT', ratePct: '1', timing: 'UPFRONT_DEDUCTED' }, { name: 'Insurance', calcType: 'FIXED', amount: '5', timing: 'UPFRONT_PAID' }] });
  expect(a.status, JSON.stringify(a.body)).toBe(201);
  expect(a.body.data.code).toBe('MWW');
  expect(a.body.data.charges.map((c) => c.code).sort()).toEqual(['INSU', 'IP']);
  const b = await product('Market Women Weekly');
  expect(b.body.data.code).toBe('MWW2');
  expect((await product('Typed', { code: 'mww' })).status).toBe(409);
  const u = await admin.put(`/products/${a.body.data.id}`, { name: 'Market Women Weekly Loan', code: '' });
  expect(u.body.data.code).toBe('MWW'); // blank on edit keeps the code
});

it('branches, savings products, ledger accounts and staff numbers', async () => {
  expect((await admin.post('/branches', { name: 'Kejetia Market' })).body.data.code).toBe('KM');
  expect((await admin.post('/branches', { name: 'Kumasi Main' })).body.data.code).toBe('KM2');
  expect((await admin.post('/savings/products', { name: 'Daily Saver Plus', kind: 'SAVINGS' })).body.data.code).toBe('DSP');
  const acc = await admin.post('/accounting/accounts', { name: 'Security services', type: 'EXPENSE' });
  expect(acc.status, JSON.stringify(acc.body)).toBe(201);
  expect(acc.body.data.code).toMatch(/^5\d{3}$/);
  const e = await admin.post('/finance/employees', { firstName: 'Ama', lastName: 'Staff', basicSalary: '2000', active: false }); // inactive: stays out of other suites' payroll runs
  expect(e.status, JSON.stringify(e.body)).toBe(201);
  expect(e.body.data.staffNo).toMatch(/^EMP\d{4}$/);
});

it('a product may not carry the registration or software support fee as a charge', async () => {
  for (const name of ['Registration fee', 'Software support fee']) {
    const r = await product(`Fee Test ${name}`, { charges: [{ name, calcType: 'FIXED', amount: '10', timing: 'UPFRONT_PAID' }] });
    expect(r.status).toBe(422);
    expect(JSON.stringify(r.body)).toMatch(/set in Company settings/);
  }
  expect((await product('Fee Test Ok', { charges: [{ name: 'Credit life insurance', calcType: 'PERCENT', ratePct: '1', timing: 'UPFRONT_DEDUCTED' }] })).status).toBe(201);
});
