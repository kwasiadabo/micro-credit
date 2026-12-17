/**
 * Arrears ageing beyond 90 days (91–180, over 180), loan classes set by days past due in the accounting settings,
 * and SMS quiet hours.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays } from '@mc/shared';
import { as, login } from './helpers.js';
import { Customer, Loan, LoanSchedule, SmsMessage } from '../src/models/index.js';
import { dispatch } from '../src/modules/sms/sms.service.js';
import { today } from '../src/lib/time.js';

const PASS = 'Ageing-pass-2026';
let admin, manager, officer, cashier;
let branchId, productId;
let seq = 0;

/** An active loan whose first instalment fell due `days` ago and is unpaid. */
const overdueLoan = async (first, days) => {
  const c = await officer.post('/customers', { branchId, firstName: first, lastName: 'Ageing', phone: `026${String(6500000 + (seq += 1) * 7717).padStart(7, '0')}` });
  const l = await officer.post('/loans', { customerId: c.body.data.id, productId, principal: '1000', instalments: 4, frequency: 'WEEKLY' });
  expect(l.status, JSON.stringify(l.body)).toBe(201);
  await manager.post(`/loans/${l.body.data.id}/approve`);
  expect((await cashier.post(`/loans/${l.body.data.id}/disburse`, { method: 'CASH' })).status).toBe(200);
  const rows = await LoanSchedule.findAll({ where: { loanId: l.body.data.id }, order: [['instalmentNo', 'ASC']] });
  for (const [i, r] of rows.entries()) await r.update({ dueDate: addDays(today(), -days + i * 7) });
  await Loan.update({ daysPastDue: days }, { where: { id: l.body.data.id } }); // as end of day would set it
  return l.body.data.id;
};

beforeAll(async () => {
  admin = as(await login('admin@microcredit.local', 'Admin@12345'));
  branchId = (await admin.post('/branches', { code: 'AGE', name: 'Ageing Branch' })).body.data.id;
  const mk = async (name, email, role) => {
    const r = await admin.post('/users', { mustChangePassword: false, name, email, role, branchId, password: PASS });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return as(await login(email, PASS));
  };
  manager = await mk('Age Manager', 'age.manager@test.local', 'BRANCH_MANAGER');
  officer = await mk('Age Officer', 'age.officer@test.local', 'LOAN_OFFICER');
  cashier = await mk('Age Cashier', 'age.cashier@test.local', 'CASHIER');
  const p = await admin.post('/products', {
    code: 'AGE-W', name: 'Ageing Weekly', minPrincipal: '100', maxPrincipal: '5000', minInstalments: 2, maxInstalments: 12,
    frequencies: ['WEEKLY'], ratePct: '5', rateBasis: 'PER_MONTH', requireGuarantor: false, defaultDpdThreshold: 30, collateralPct: 0,
  });
  productId = p.body.data.id;
});

afterAll(async () => {
  await admin.put('/accounting/settings', { classificationDays: { PAR_1_30: 1, PAR_31_60: 31, PAR_61_90: 61, PAR_90_PLUS: 91 } });
  await admin.put('/ops/settings', { sms: { quietHours: { enabled: false, from: '20:00', to: '07:00' } } });
});

describe('arrears ageing and loan classes', () => {
  it('ages arrears into 91–180 and over 180 days', async () => {
    const mid = await overdueLoan('Kofi', 120);
    const old = await overdueLoan('Ama', 200);
    const list = (await manager.get('/arrears')).body.data;
    expect(list.buckets.map((b) => b.key)).toEqual(['PAR_1_30', 'PAR_31_60', 'PAR_61_90', 'PAR_91_180', 'PAR_180_PLUS']);
    expect(list.rows.find((r) => r.loanId === mid)).toMatchObject({ bucket: 'PAR_91_180', bucketLabel: '91–180 days' });
    expect(list.rows.find((r) => r.loanId === old)).toMatchObject({ bucket: 'PAR_180_PLUS' });
    const over90 = (await manager.get('/arrears?bucket=PAR_90_PLUS')).body.data.rows.map((r) => r.loanId);
    expect(over90).toEqual(expect.arrayContaining([mid, old]));
    expect((await manager.get('/arrears?bucket=PAR_180_PLUS')).body.data.rows.map((r) => r.loanId)).toEqual([old]);
  });

  it('classifies loans by the first day of each class in the accounting settings', async () => {
    expect((await admin.put('/accounting/settings', { classificationDays: { PAR_31_60: 20, PAR_1_30: 30 } })).status).toBe(400);
    const r = await admin.put('/accounting/settings', { classificationDays: { PAR_1_30: 31, PAR_31_60: 91, PAR_61_90: 181, PAR_90_PLUS: 361 } });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.data.classificationDays).toEqual({ PAR_1_30: 31, PAR_31_60: 91, PAR_61_90: 181, PAR_90_PLUS: 361 });
    const cls = (await admin.get(`/reports/bog-loan-classification?branchId=${branchId}`)).body.data;
    expect(cls.rows.map((x) => [x.class, x.loans])).toEqual([
      ['Current (under 31 days)', 0], ['OLEM (31–90 days)', 0], ['Substandard (91–180 days)', 1], ['Doubtful (181–360 days)', 1], ['Loss (over 360 days)', 0],
    ]);
    const p = (await admin.get('/accounting/provision')).body.data;
    expect(p.buckets.map((b) => b.label)).toContain('Doubtful (181–360 days)');
  });
});

describe('SMS quiet hours', () => {
  it('holds reminders and broadcasts in the quiet hours; receipts still go', async () => {
    await admin.put('/ops/settings', { sms: { quietHours: { enabled: true, from: '20:00', to: '07:00' } } });
    const c = await Customer.findOne({ where: { branchId } });
    const base = { customerId: c.id, phone: c.phone, status: 'QUEUED', attempts: 0 };
    const reminder = await SmsMessage.create({ ...base, event: 'ARREARS', body: 'Your loan is overdue' });
    const receipt = await SmsMessage.create({ ...base, event: 'REPAYMENT', body: 'We have received your payment' });
    await dispatch({ now: new Date(`${today()}T21:30:00Z`) });
    expect((await reminder.reload()).status).toBe('QUEUED');
    expect((await receipt.reload()).status).toBe('SENT');
    await dispatch({ now: new Date(`${today()}T08:00:00Z`) });
    expect((await reminder.reload()).status).toBe('SENT');
  });
});
