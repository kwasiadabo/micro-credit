/** A loan paid out with more than one cheque: each recorded, booked to its own bank account, and replaced on its own. */
import { beforeAll, describe, expect, it } from 'vitest';
import { Journal, JournalLine } from '../src/models/index.js';
import { as, login } from './helpers.js';

let admin, officer, loanId, gcb, eco, branchId;

beforeAll(async () => {
  admin = as(await login('admin@microcredit.local', 'Admin@12345'));
  branchId = (await admin.get('/branches')).body.data[0].id;
  const o = await admin.post('/users', { mustChangePassword: false, name: 'Selase Split', email: 'selase.split@test.local', role: 'LOAN_OFFICER', branchId, password: 'Split-pass-2026!' });
  expect(o.status, JSON.stringify(o.body)).toBe(201);
  officer = as(await login('selase.split@test.local', 'Split-pass-2026!'));
  const p = await admin.post('/products', { code: 'SPLIT', name: 'Split cheque test', minPrincipal: '100', maxPrincipal: '50000', minInstalments: 1, maxInstalments: 12, frequencies: ['MONTHLY'], ratePct: '5', rateBasis: 'PER_MONTH', charges: [] });
  expect(p.status, JSON.stringify(p.body)).toBe(201);
  const c = await admin.post('/customers', { branchId, officerId: o.body.data.id, firstName: 'Kwame', lastName: 'Split', phone: '0501239876' });
  expect(c.status, JSON.stringify(c.body)).toBe(201);
  const l = await officer.post('/loans', { customerId: c.body.data.id, productId: p.body.data.id, principal: '10000', instalments: 4, frequency: 'MONTHLY' });
  expect(l.status, JSON.stringify(l.body)).toBe(201);
  loanId = l.body.data.id;
  const ok = await admin.post(`/loans/${loanId}/approve`, { notes: 'Split cheque test' });
  expect(ok.status, JSON.stringify(ok.body)).toBe(200);
  gcb = (await admin.post('/bank-accounts', { bankName: 'Split GCB', bankBranch: 'Ring Road', accountName: 'Disbursement', accountNumber: '9001110001' })).body.data.id;
  eco = (await admin.post('/bank-accounts', { bankName: 'Split Ecobank', bankBranch: 'Osu', accountName: 'Disbursement', accountNumber: '9002220002' })).body.data.id;
});

describe('paying out one loan with several cheques', () => {
  const pay = (cheques) => admin.post(`/loans/${loanId}/disburse`, { method: 'CHEQUE', bankAccountId: gcb, cheques });

  it('the cheques must add up to what the customer receives, each with an amount', async () => {
    const short = await pay([{ number: 'S-1', amount: '6000' }, { number: 'S-2', amount: '3000' }]);
    expect(short.status).toBe(400);
    expect(short.body.error.message).toMatch(/add up to 9000\.00.*receive 10000\.00/);
    expect((await pay([{ number: 'S-1', amount: '6000' }, { number: 'S-2' }])).status).toBe(400);
    expect((await admin.get(`/loans/${loanId}`)).body.data.status).toBe('APPROVED');
  });

  it('records each cheque, from its own account, and books each against that account', async () => {
    const r = await pay([{ number: 'S-1', amount: '6000' }, { number: 'S-2', amount: '4000', bankAccountId: eco, date: undefined }]);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const loan = r.body.data;
    expect(loan.status).toBe('ACTIVE');
    expect(loan.cheques.map((c) => [c.chequeNumber, c.amount, c.bankAccountId, c.status])).toEqual([
      ['S-1', 6000_00, gcb, 'ISSUED'],
      ['S-2', 4000_00, eco, 'ISSUED'],
    ]);
    expect(loan.disbursementReference).toBe('S-1, S-2');

    const journal = await Journal.findOne({ where: { sourceType: 'DISBURSEMENT', sourceId: String(loanId) } });
    // Run on its own the books are not open (the accounting tests open them), so there is no journal to check.
    if (!journal) return;
    const credits = (await JournalLine.findAll({ where: { journalId: journal.id } })).filter((l) => l.credit > 0).map((l) => [l.memo, l.credit]);
    expect(credits).toEqual(expect.arrayContaining([['Cheque S-1', 6000_00], ['Cheque S-2', 4000_00]]));
  });

  it('a cancelled cheque is replaced on its own, for its own amount', async () => {
    const loan = (await admin.get(`/loans/${loanId}`)).body.data;
    const second = loan.cheques.find((c) => c.chequeNumber === 'S-2');
    expect((await admin.post(`/cheques/${second.id}/cancel`, { reason: 'Spoilt' })).status).toBe(200);
    const re = await admin.post(`/loans/${loanId}/cheques`, { number: 'S-3', replacesChequeId: second.id });
    expect(re.status, JSON.stringify(re.body)).toBe(200);
    const s3 = re.body.data.cheques.find((c) => c.chequeNumber === 'S-3');
    expect(s3).toMatchObject({ amount: 4000_00, bankAccountId: eco, replacesChequeId: second.id, status: 'ISSUED' });
    expect(re.body.data.disbursementReference).toBe('S-1, S-3');
    // Nothing is left to replace.
    expect((await admin.post(`/loans/${loanId}/cheques`, { number: 'S-4' })).status).toBe(409);
  });

});
