/**
 * Registration fee + cash collateral before approval (company fee, product collateral %, every product):
 * approval gate, payment and receipt, collateral lock on savings, applying it, release on close /
 * rejection / write-off, group loans.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { api, as, login } from './helpers.js';

const PASS = 'Upfront-pass-2026';
let admin, manager, officer, cashier;
let branchId, productId;

async function customer(first) {
  const r = await officer.post('/customers', { branchId, firstName: first, lastName: 'Upfront', gender: 'MALE', phone: `020${String(Math.floor(1000000 + Math.random() * 8999999))}`, occupation: 'Trader' });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body.data.id;
}
const apply = async (customerId, principal = '1000') => {
  const r = await officer.post('/loans', { customerId, productId, principal, instalments: 4, frequency: 'WEEKLY' });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body.data;
};
const savingsOf = async (customerId) => (await cashier.get(`/accounts?type=SAVINGS&customerId=${customerId}`)).body.data[0];

beforeAll(async () => {
  admin = as(await login('admin@microcredit.local', 'Admin@12345'));
  branchId = (await admin.post('/branches', { code: 'UPF', name: 'Upfront Branch' })).body.data.id;
  const mk = async (name, email, role) => {
    const r = await admin.post('/users', { mustChangePassword: false, name, email, role, branchId, password: PASS });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return as(await login(email, PASS));
  };
  manager = await mk('Uma Manager', 'u.manager@test.local', 'BRANCH_MANAGER');
  officer = await mk('Uriel Officer', 'u.officer@test.local', 'LOAN_OFFICER');
  cashier = await mk('Ursula Cashier', 'u.cashier@test.local', 'CASHIER');
  const p = await admin.post('/products', {
    code: 'UPF-W', name: 'Upfront Weekly', minPrincipal: '100', maxPrincipal: '5000', minInstalments: 2, maxInstalments: 12,
    frequencies: ['WEEKLY'], ratePct: '5', rateBasis: 'PER_MONTH', requireGuarantor: false, defaultDpdThreshold: 30, collateralPct: 10,
  });
  expect(p.status, JSON.stringify(p.body)).toBe(201);
  productId = p.body.data.id;
  const s = await admin.put('/calendar/settings', { registrationFee: '20' });
  expect(s.status, JSON.stringify(s.body)).toBe(200);
  expect((await manager.put('/calendar/settings', { registrationFee: '0' })).status).toBe(403);
});

afterAll(async () => {
  await admin.put('/calendar/settings', { registrationFee: '0' }); // other suites expect none
});

describe('processing fee and collateral before approval', () => {
  let custId, loan;

  it('an application shows what must be paid, and cannot be approved before it is paid', async () => {
    custId = await customer('Kwame');
    loan = await apply(custId);
    expect(loan.upfront).toMatchObject({ required: true, paid: false, fee: 2_000, collateral: 10_000, total: 12_000, registrationFee: 2_000, collateralPct: 10, collateralRequired: true });
    const pending = (await manager.get(`/loans?status=PENDING&customerId=${custId}`)).body.data[0];
    expect(pending.upfront).toEqual({ required: true, paid: false, total: 12_000 });
    const r = await manager.post(`/loans/${loan.id}/approve`);
    expect(r.status).toBe(409);
    expect(r.body.error).toMatchObject({ code: 'UPFRONT_UNPAID' });
    expect(r.body.error.message).toMatch(/registration fee of 20\.00 and collateral of 100\.00/);
    const cash = (await manager.get(`/compliance/cash-collateral?customerId=${custId}`)).body.data;
    expect(cash.rows).toMatchObject([{ loanId: loan.id, required: 10_000, held: 0, state: 'AWAITING' }]);
    expect(cash.totals).toMatchObject({ held: 0, awaiting: 10_000 });
  });

  it('the cashier records both in one payment; collateral goes to savings and is locked', async () => {
    const r = await cashier.post(`/loans/${loan.id}/upfront-payment`, { method: 'CASH' });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    loan = r.body.data;
    expect(loan.upfront).toMatchObject({ paid: true, fee: 2_000, collateral: 10_000, receiptNo: expect.stringMatching(/^UP\d{7}$/), method: 'CASH', collateralHeld: 10_000 });
    expect((await cashier.post(`/loans/${loan.id}/upfront-payment`, { method: 'CASH' })).body.error.code).toBe('ALREADY_PAID');
    const reg = (await cashier.get(`/receipts?q=${loan.upfront.receiptNo}`)).body.data;
    expect(reg).toEqual([expect.objectContaining({ kind: 'UPFRONT', amount: 12_000, method: 'CASH', loanId: loan.id, pdf: `/loans/${loan.id}/upfront-receipt` })]);
    expect(Date.now() - new Date(reg[0].createdAt).getTime()).toBeLessThan(60_000); // the time it was paid is kept
    expect(loan.upfront.paidAt).toBeTruthy();
    if (process.env.RECEIPT_SAMPLES) {
      const pdf = await api().get(`/api/v1/loans/${loan.id}/upfront-receipt`).set('Authorization', cashier.token).buffer(true).parse((res, cb) => { const b = []; res.on('data', (c) => b.push(c)); res.on('end', () => cb(null, Buffer.concat(b))); });
      (await import('node:fs')).writeFileSync(`${process.env.RECEIPT_SAMPLES}/upfront.pdf`, pdf.body);
    }

    const ledger = (await cashier.get(`/loans/${loan.id}/ledger`)).body.data;
    expect(ledger.map((t) => [t.type, t.amount])).toEqual([['FEE', 2_000], ['FEE_PAYMENT', 2_000]]);
    const sav = await savingsOf(custId);
    expect(sav).toMatchObject({ balance: 10_000, collateralHeld: 10_000, available: 0 });

    const w = await cashier.post(`/accounts/${sav.id}/withdraw`, { amount: '1' });
    expect(w.status).toBe(400);
    expect(w.body.error.message).toMatch(/locked against a loan/);
    expect((await cashier.post(`/accounts/${sav.id}/deposit`, { amount: '50' })).status).toBe(201);
    expect((await cashier.post(`/accounts/${sav.id}/withdraw`, { amount: '50' })).status).toBe(201); // only the free part

    const pdf = await cashier.get(`/loans/${loan.id}/upfront-receipt`);
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toMatch(/pdf/);
  });

  it('is then approved and disbursed on the same loan account', async () => {
    expect((await manager.post(`/loans/${loan.id}/approve`)).status).toBe(200);
    const d = await cashier.post(`/loans/${loan.id}/disburse`, { method: 'CASH' });
    expect(d.status, JSON.stringify(d.body)).toBe(200);
    expect(d.body.data.accountId).toBe(loan.accountId);
    const types = (await cashier.get(`/loans/${loan.id}/ledger`)).body.data.map((t) => t.type);
    expect(types.slice(0, 3)).toEqual(['FEE', 'FEE_PAYMENT', 'DISBURSEMENT']);
    loan = d.body.data;
  });

  it('a manager can apply collateral to the loan; reversing it locks it again', async () => {
    expect((await cashier.post(`/loans/${loan.id}/apply-collateral`, { amount: '30' })).status).toBe(403);
    expect((await manager.post(`/loans/${loan.id}/apply-collateral`, { amount: '101' })).status).toBe(400);
    const r = await manager.post(`/loans/${loan.id}/apply-collateral`, { amount: '30' });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.data).toMatchObject({ method: 'COLLATERAL', amount: 3_000 });
    let l = (await manager.get(`/loans/${loan.id}`)).body.data;
    expect(l.upfront).toMatchObject({ collateralHeld: 7_000, collateralApplied: 3_000 });
    expect(await savingsOf(custId)).toMatchObject({ balance: 7_000, collateralHeld: 7_000, available: 0 });
    expect((await manager.get(`/compliance/cash-collateral?loanId=${loan.id}`)).body.data.rows[0]).toMatchObject({ required: 10_000, held: 7_000, applied: 3_000, state: 'HELD' });

    expect((await manager.post(`/repayments/${r.body.data.id}/reverse`, { reason: 'Applied in error' })).status).toBe(200);
    l = (await manager.get(`/loans/${loan.id}`)).body.data;
    expect(l.upfront).toMatchObject({ collateralHeld: 10_000, collateralApplied: 0 });
    expect(await savingsOf(custId)).toMatchObject({ balance: 10_000, available: 0 });
  });

  it('is released when the loan is fully repaid', async () => {
    const l = (await cashier.get(`/loans/${loan.id}`)).body.data;
    const r = await cashier.post(`/loans/${loan.id}/repayments`, { amount: (l.totalOutstanding / 100).toFixed(2), method: 'CASH' });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const closed = (await cashier.get(`/loans/${loan.id}`)).body.data;
    expect(closed.status).toBe('CLOSED');
    expect(closed.upfront).toMatchObject({ collateralHeld: 0, collateralReleasedDate: expect.any(String) });
    expect((await manager.get(`/compliance/cash-collateral?loanId=${loan.id}`)).body.data.rows[0]).toMatchObject({ held: 0, state: 'RELEASED' });
    expect((await manager.get('/compliance/cash-collateral?status=HELD')).body.data.rows.some((x) => x.loanId === loan.id)).toBe(false);
    const sav = await savingsOf(custId);
    expect(sav).toMatchObject({ balance: 10_000, available: 10_000 });
    expect((await cashier.post(`/accounts/${sav.id}/withdraw`, { amount: '100' })).status).toBe(201);
  });

  it('can be paid from savings; on rejection the collateral is released and the fee kept', async () => {
    const id = await customer('Yaa');
    const sav = (await cashier.post('/accounts', { customerId: id, type: 'SAVINGS' })).body.data;
    await cashier.post(`/accounts/${sav.id}/deposit`, { amount: '110' });
    const l = await apply(id);
    const short = await cashier.post(`/loans/${l.id}/upfront-payment`, { method: 'SAVINGS' });
    expect(short.status).toBe(400); // 110 available, 120 needed
    await cashier.post(`/accounts/${sav.id}/deposit`, { amount: '90' });
    expect((await cashier.post(`/loans/${l.id}/upfront-payment`, { method: 'SAVINGS' })).status).toBe(201);
    expect(await savingsOf(id)).toMatchObject({ balance: 18_000, collateralHeld: 10_000, available: 8_000 });

    const rej = await manager.post(`/loans/${l.id}/reject`, { notes: 'Business not viable' });
    expect(rej.status).toBe(200);
    expect(rej.body.data.upfront).toMatchObject({ collateralHeld: 0, fee: 2_000 });
    expect(await savingsOf(id)).toMatchObject({ balance: 18_000, collateralHeld: 0, available: 18_000 });

    const income = (await manager.get(`/reports/income?branchId=${branchId}`)).body.data;
    expect(income.totals.processing).toBe(4_000); // both applications' fees, rejected or not
  });

  it('on write-off the held collateral pays the loan first', async () => {
    const id = await customer('Kojo');
    const l = await apply(id);
    await cashier.post(`/loans/${l.id}/upfront-payment`, { method: 'MOBILE_MONEY', reference: 'MM-7781' });
    await manager.post(`/loans/${l.id}/approve`);
    const d = (await cashier.post(`/loans/${l.id}/disburse`, { method: 'CASH' })).body.data;
    const w = await manager.post(`/loans/${l.id}/write-off`, { reason: 'Customer relocated, unreachable' });
    expect(w.status, JSON.stringify(w.body)).toBe(200);
    expect(w.body.data).toMatchObject({ status: 'WRITTEN_OFF', writeOffAmount: d.totalOutstanding - 10_000 });
    expect(w.body.data.upfront).toMatchObject({ collateralHeld: 0, collateralApplied: 10_000 });
    expect(await savingsOf(id)).toMatchObject({ balance: 0 });
  });

  it('can be taken with the application; if the payment fails the application is not saved either', async () => {
    const id = await customer('Kojo');
    // From savings with nothing saved: refused, and no loan is left behind.
    const bad = await officer.post('/loans', { customerId: id, productId, principal: '1000', instalments: 4, frequency: 'WEEKLY', upfrontPayment: { method: 'SAVINGS' } });
    expect(bad.status).toBe(400);
    expect((await manager.get(`/loans?customerId=${id}`)).body.data).toHaveLength(0);

    const r = await officer.post('/loans', { customerId: id, productId, principal: '1000', instalments: 4, frequency: 'WEEKLY', upfrontPayment: { method: 'MOBILE_MONEY', reference: 'MM-123' } });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.data).toMatchObject({ status: 'PENDING' });
    expect(r.body.data.upfront).toMatchObject({ paid: true, fee: 2_000, collateral: 10_000, collateralHeld: 10_000, method: 'MOBILE_MONEY', reference: 'MM-123', receiptNo: expect.stringMatching(/^UP\d{7}$/) });
    expect(await savingsOf(id)).toMatchObject({ balance: 10_000 });
    expect((await manager.post(`/loans/${r.body.data.id}/approve`)).status).toBe(200);
  });

  it('every member of a group loan pays before the group loan can be approved', async () => {
    const ids = [await customer('Adjoa'), await customer('Esi'), await customer('Afia')];
    const g = (await officer.post('/groups', { name: 'Upfront Traders' })).body.data;
    for (const c of ids) expect((await officer.post(`/groups/${g.id}/members`, { customerId: c })).status).toBe(201);
    const gl = (await officer.post(`/groups/${g.id}/loans`, { productId, frequency: 'WEEKLY', instalments: 4, members: ids.map((customerId) => ({ customerId, principal: '500' })) })).body.data;
    expect(gl.upfront).toMatchObject({ fee: 6_000, collateral: 15_000, unpaid: 3 }); // GH¢20 registration fee each
    const r = await manager.post(`/group-loans/${gl.id}/approve`);
    expect(r.status).toBe(409);
    expect(r.body.error.message).toMatch(/still unpaid for Adjoa Upfront, Esi Upfront, Afia Upfront/);

    const p = await cashier.post(`/group-loans/${gl.id}/upfront-payments`, { method: 'CASH' });
    expect(p.status, JSON.stringify(p.body)).toBe(201);
    expect(p.body.data.receipts).toHaveLength(3);
    expect(p.body.data.groupLoan.upfront.unpaid).toBe(0);
    expect(p.body.data.groupLoan.members.every((m) => m.upfront.paid && m.upfront.collateralHeld === 5_000)).toBe(true);
    expect((await manager.post(`/group-loans/${gl.id}/approve`)).status).toBe(200);
  });

  it('a group loan can take every member\'s fee and collateral with the application, or none of it', async () => {
    const ids = [await customer('Yaa'), await customer('Akua'), await customer('Abla')];
    const g = (await officer.post('/groups', { name: 'Upfront Weavers' })).body.data;
    for (const c of ids) expect((await officer.post(`/groups/${g.id}/members`, { customerId: c })).status).toBe(201);
    const body = { productId, frequency: 'WEEKLY', instalments: 4, members: ids.map((customerId) => ({ customerId, principal: '500' })) };
    // From savings with nothing saved: refused, naming the member, and no group loan is left behind.
    const bad = await officer.post(`/groups/${g.id}/loans`, { ...body, upfrontPayment: { method: 'SAVINGS' } });
    expect(bad.status).toBe(400);
    expect(bad.body.error.message).toMatch(/^Yaa Upfront: /);
    expect((await manager.get(`/group-loans?groupId=${g.id}`)).body.data).toHaveLength(0);

    const r = await officer.post(`/groups/${g.id}/loans`, { ...body, upfrontPayment: { method: 'CASH' } });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.data.upfront.unpaid).toBe(0);
    expect(r.body.data.members.every((m) => m.upfront.paid && m.upfront.collateralHeld === 5_000)).toBe(true);
    expect((await manager.post(`/group-loans/${r.body.data.id}/approve`)).status).toBe(200);
  });

  it('with both rates at zero nothing is required', async () => {
    // Collateral is the product's: at 0% it is not required (and the registration fee is 0 here).
    await admin.put('/calendar/settings', { registrationFee: '0' });
    expect((await admin.put(`/products/${productId}`, { collateralPct: 0 })).status).toBe(200);
    const l = await apply(await customer('Fiifi'));
    expect(l.upfront).toMatchObject({ required: false, total: 0 });
    expect((await cashier.post(`/loans/${l.id}/upfront-payment`, { method: 'CASH' })).status).toBe(400);
    expect((await manager.post(`/loans/${l.id}/approve`)).status).toBe(200);
  });

  it('cash collateral can be added to a loan already paid out: in cash, or locked from savings', async () => {
    const custId = await customer('Kojo');
    const pending = await apply(custId);
    expect((await cashier.post(`/loans/${pending.id}/collateral`, { amount: '50', method: 'CASH' })).status).toBe(409); // applications use the fee & collateral payment
    expect((await manager.post(`/loans/${pending.id}/approve`)).status).toBe(200);
    expect((await cashier.post(`/loans/${pending.id}/disburse`, { method: 'CASH' })).status).toBe(200);

    const r = await cashier.post(`/loans/${pending.id}/collateral`, { amount: '50', method: 'CASH', reference: 'Brought to the branch' });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.data.collateralReceiptNo).toMatch(/^UP\d{7}$/);
    expect(r.body.data.upfront).toMatchObject({ paid: true, collateral: 5_000, collateralHeld: 5_000, receiptNo: r.body.data.collateralReceiptNo });
    let sav = await savingsOf(custId);
    expect(sav).toMatchObject({ balance: 5_000, collateralHeld: 5_000, available: 0 });

    // More later, from money already saved.
    expect((await cashier.post(`/accounts/${sav.id}/deposit`, { amount: '100', method: 'CASH' })).status).toBe(201);
    expect((await cashier.post(`/loans/${pending.id}/collateral`, { amount: '150', method: 'SAVINGS' })).status).toBe(400);
    const more = await cashier.post(`/loans/${pending.id}/collateral`, { amount: '30', method: 'SAVINGS' });
    expect(more.status, JSON.stringify(more.body)).toBe(201);
    sav = await savingsOf(custId);
    expect(sav).toMatchObject({ balance: 15_000, collateralHeld: 8_000, available: 7_000 });
    // Customer balances report: the locked collateral is split out of savings, not counted twice.
    const custNo = (await manager.get(`/customers/${custId}`)).body.data.customerNo;
    const bal = (await manager.get('/reports/customer-balances')).body.data.rows.find((x) => x.customerNo === custNo);
    expect(bal).toMatchObject({ savings: 7_000, collateral: 8_000, susu: 0, total: 15_000 });
    // Customer loan balances: one row per customer, matching the loan in the portfolio report.
    const pf = (await manager.get('/reports/portfolio')).body.data.rows.find((x) => x.loanNo === pending.loanNo);
    const lb = (await manager.get('/reports/customer-loan-balances')).body.data.rows.find((x) => x.customerNo === custNo);
    expect(lb).toMatchObject({ loans: 1, principalOs: pf.principalOs, interestOs: pf.interestOs, totalOs: pf.totalOs });
    expect(lb.totalOs).toBeGreaterThan(0);
    const cash =(await manager.get(`/compliance/cash-collateral?loanId=${pending.id}`)).body.data.rows[0];
    expect(cash).toMatchObject({ required: 8_000, held: 8_000, state: 'HELD' });
    // The first receipt keeps its amount.
    const rec = (await manager.get(`/receipts?q=${r.body.data.collateralReceiptNo}`)).body.data[0];
    expect(rec).toMatchObject({ receiptNo: r.body.data.collateralReceiptNo, amount: 5_000 });
    // The cash collateral report: by customer and loan, filterable, with exports.
    const rep = (await manager.get(`/reports/cash-collateral?q=${pending.loanNo}`)).body.data;
    expect(rep.rows).toHaveLength(1);
    expect(rep.rows[0]).toMatchObject({ loanNo: pending.loanNo, collateral: 8_000, held: 8_000, applied: 0, receiptNo: r.body.data.collateralReceiptNo, method: 'cash', state: 'Held as collateral' });
    expect(rep.rows[0].paidDate).toBeTruthy();
    expect((await manager.get(`/reports/cash-collateral?q=${pending.loanNo}&collateralState=RELEASED`)).body.data.rows).toHaveLength(0);
    // Search: every word must match (full name in either order, or name plus loan number).
    for (const q of ['Kojo Upfront', 'upfront kojo', `Kojo ${pending.loanNo}`]) {
      expect((await manager.get(`/reports/cash-collateral?q=${encodeURIComponent(q)}`)).body.data.rows.map((x) => x.loanNo), q).toContain(pending.loanNo);
    }
    expect((await manager.get(`/reports/cash-collateral?q=${encodeURIComponent(`Nobody ${pending.loanNo}`)}`)).body.data.rows).toHaveLength(0);
    expect((await manager.get(`/compliance/cash-collateral?q=${encodeURIComponent('Kojo Upfront')}`)).body.data.rows.map((x) => x.loanNo)).toContain(pending.loanNo);
    expect((await manager.get(`/loans?q=${encodeURIComponent('Kojo Upfront')}`)).body.data.map((x) => x.loanNo)).toContain(pending.loanNo);
    expect((await manager.get(`/reports/cash-collateral?q=${pending.loanNo}&from=2000-01-01&to=2000-01-31`)).body.data.rows).toHaveLength(0);
    const all = (await manager.get('/reports/cash-collateral')).body.data;
    expect(all.rows.some((x) => x.state === 'Not paid yet' || x.state === 'Released')).toBe(true);
    for (const format of ['pdf', 'xlsx']) expect((await manager.get(`/reports/cash-collateral?format=${format}`)).status).toBe(200);
    // The customer's account statement: every account, with opening and closing balances; PDF and Excel.
    expect((await manager.get('/reports/customer-statement')).status).toBe(400);
    const st = (await manager.get(`/reports/customer-statement?customerId=${custId}`)).body.data;
    expect(st.title).toMatch(/^Account statement — Kojo Upfront \(CUS\d+\)$/);
    const closing = st.rows.filter((x) => x.narration === 'Closing balance');
    expect(closing.length).toBe(2); // savings and the loan
    expect(closing.find((x) => /^Collateral/.test(x.type))).toMatchObject({ balance: 15_000, credit: 15_000 });
    expect(closing.find((x) => /^Loan /.test(x.type)).balance).toBe((await manager.get(`/loans/${pending.id}`)).body.data.totalOutstanding);
    expect(st.rows.some((x) => /Cash collateral for/.test(x.narration ?? ''))).toBe(true);
    // A period after today: nothing in it, the balances carry over as opening = closing.
    const later = (await manager.get(`/reports/customer-statement?customerId=${custId}&from=2099-01-01&to=2099-01-31`)).body.data;
    for (const acct of later.rows.filter((x) => x.narration === 'Opening balance')) {
      expect(later.rows.find((x) => x.type === acct.type && x.narration === 'Closing balance').balance).toBe(acct.balance);
    }
    for (const format of ['pdf', 'xlsx']) expect((await manager.get(`/reports/customer-statement?customerId=${custId}&format=${format}`)).status).toBe(200);
    // Lines follow the day they were entered; a backdated entry keeps its own date as the value date.
    const { AccountTransaction } = await import('../src/models/index.js');
    const line = await AccountTransaction.findOne({ where: { narration: { [(await import('sequelize')).Op.like]: 'Cash collateral for%' } }, order: [['id', 'DESC']] });
    const enteredOn = new Date(line.createdAt).toISOString().slice(0, 10);
    await line.update({ txnDate: '2026-01-05' });
    const byEntry = (await manager.get(`/reports/customer-statement?customerId=${custId}&from=${enteredOn}&to=${enteredOn}`)).body.data;
    expect(byEntry.columns.map((c) => c.label).slice(0, 2)).toEqual(['Entered', 'Value date']);
    expect(byEntry.rows.find((x) => x.reference === line.reference && x.narration === line.narration)).toMatchObject({ date: enteredOn, valueDate: '2026-01-05' });
    const valueDay = (await manager.get(`/reports/customer-statement?customerId=${custId}&from=2026-01-05&to=2026-01-05`)).body.data;
    expect(valueDay.rows.some((x) => x.narration === line.narration && x.valueDate === '2026-01-05')).toBe(false);
    const window = (await manager.get(`/accounts/${line.accountId}/statement?from=${enteredOn}&to=${enteredOn}`)).body.data;
    expect(window.transactions.map((t) => t.id)).toContain(line.id);
    // Customer loans and payments: each payment with the balance left after it, then the balance now.
    expect((await manager.get('/reports/customer-loan-payments')).status).toBe(400);
    const before = (await manager.get(`/loans/${pending.id}`)).body.data;
    const paidNow = await cashier.post(`/loans/${pending.id}/repayments`, { amount: '25', method: 'CASH' });
    expect(paidNow.status, JSON.stringify(paidNow.body)).toBe(201);
    const after = (await manager.get(`/loans/${pending.id}`)).body.data;
    const lp = (await manager.get(`/reports/customer-loan-payments?customerId=${custId}`)).body.data;
    expect(lp.title).toMatch(/^Loans and payments — Kojo Upfront \(CUS\d+\)$/);
    const pay = lp.rows.find((x) => x.receipt === paidNow.body.data.receiptNo);
    expect(pay).toMatchObject({ paid: 2_500, details: 'Repayment', method: 'Cash' });
    expect(pay.principal + pay.interest + pay.other).toBe(2_500);
    expect(pay.balance).toBe(after.totalOutstanding);
    expect(after.totalOutstanding).toBe(before.totalOutstanding - 2_500);
    const end = lp.rows.filter((x) => x._bold).at(-1);
    expect(end).toMatchObject({ paid: 2_500, balance: after.totalOutstanding });
    expect(lp.rows.filter((x) => x._bold)[0].balance).toBe(after.totalRepayable);
    for (const format of ['pdf', 'xlsx']) expect((await manager.get(`/reports/customer-loan-payments?customerId=${custId}&format=${format}`)).status).toBe(200);
    const audit = (await admin.get(`/audit?entityType=Loan&entityId=${pending.id}`)).body.data.filter((a) => a.action === 'loan.collateral_added');
    expect(audit).toHaveLength(2);
    const c = (await admin.get('/accounting/status')).body.data.control;
    if (c.open) expect(c.ok, JSON.stringify(c.checks)).toBe(true);
  });

  it('a collateral payment recorded in error can be reversed, as if it was never taken', async () => {
    const custId = await customer('Selasi');
    const l = await apply(custId);
    expect((await manager.post(`/loans/${l.id}/approve`)).status).toBe(200);
    expect((await cashier.post(`/loans/${l.id}/disburse`, { method: 'CASH' })).status).toBe(200);
    const add = async (amount, method) => {
      const r = await cashier.post(`/loans/${l.id}/collateral`, { amount, method });
      expect(r.status, JSON.stringify(r.body)).toBe(201);
      return r.body.data.collateralReceiptNo;
    };
    const first = await add('50', 'CASH');
    const second = await add('30', 'MOBILE_MONEY');
    const sav = await savingsOf(custId);
    expect((await cashier.post(`/accounts/${sav.id}/deposit`, { amount: '100', method: 'CASH' })).status).toBe(201);
    const third = await add('20', 'SAVINGS');
    expect(await savingsOf(custId)).toMatchObject({ balance: 18_000, collateralHeld: 10_000, available: 8_000 });

    const list = (await cashier.get(`/loans/${l.id}/collateral-payments`)).body.data;
    expect(list.map((p) => [p.receiptNo, p.amount, p.method, p.reversed])).toEqual([[first, 5_000, 'CASH', null], [second, 3_000, 'MOBILE_MONEY', null], [third, 2_000, 'SAVINGS', null]]);
    expect(list[0].recordedBy).toBe('Ursula Cashier');

    const reverse = (who, receiptNo, reason = 'Recorded on the wrong customer') => who.post(`/loans/${l.id}/collateral-payments/${receiptNo}/reverse`, { reason });
    // A cashier only asks (a manager or administrator decides); withdrawn so the manager reverses it directly.
    const asked = await reverse(cashier, first);
    expect(asked.status, JSON.stringify(asked.body)).toBe(202);
    expect((await cashier.post(`/approval-requests/${asked.body.data.requested.id}/cancel`, {})).status).toBe(200);
    expect((await reverse(manager, first, 'no')).status).toBe(422); // a reason is required
    expect((await reverse(manager, 'UP9999999')).status).toBe(404);

    // The first one (the loan's receipt): the cash leaves savings; the next payment becomes the loan's receipt.
    const r1 = await reverse(manager, first);
    expect(r1.status, JSON.stringify(r1.body)).toBe(200);
    expect(r1.body.data.upfront).toMatchObject({ paid: true, receiptNo: second, collateral: 5_000, collateralHeld: 5_000, method: 'MOBILE_MONEY' });
    expect(await savingsOf(custId)).toMatchObject({ balance: 13_000, collateralHeld: 5_000, available: 8_000 });
    expect((await manager.get(`/receipts?q=${second}`)).body.data[0]).toMatchObject({ receiptNo: second, amount: 3_000 });
    expect((await manager.get(`/receipts?q=${first}`)).body.data).toHaveLength(0);
    expect((await reverse(manager, first)).status).toBe(409); // only once

    // Locked from savings: nothing came in, so the money is only unlocked.
    expect((await reverse(manager, third)).status).toBe(200);
    expect(await savingsOf(custId)).toMatchObject({ balance: 13_000, collateralHeld: 3_000, available: 10_000 });

    // The last one: the loan has no collateral any more.
    const r3 = await reverse(admin, second, 'Customer paid the collateral to the wrong loan');
    expect(r3.status, JSON.stringify(r3.body)).toBe(200);
    expect(r3.body.data.upfront).toMatchObject({ paid: false, collateralHeld: 0, receiptNo: null });
    expect(await savingsOf(custId)).toMatchObject({ balance: 10_000, collateralHeld: 0, available: 10_000 });
    expect((await manager.get(`/compliance/cash-collateral?loanId=${l.id}`)).body.data.rows).toHaveLength(0);

    const after = (await manager.get(`/loans/${l.id}/collateral-payments`)).body.data;
    expect(after.every((p) => p.reversed)).toBe(true);
    expect(after[2].reversed.by).toBe('Uma Manager');
    expect(after[1].reversed).toMatchObject({ reason: 'Customer paid the collateral to the wrong loan' });
    const st = (await manager.get(`/reports/customer-statement?customerId=${custId}`)).body.data;
    expect(st.rows.filter((x) => /Collateral UP\d+ reversed/.test(x.narration ?? ''))).toHaveLength(2);
    const c = (await admin.get('/accounting/status')).body.data.control;
    if (c.open) expect(c.ok, JSON.stringify(c.checks)).toBe(true);
  });

  it('collateral already used to pay the loan cannot be reversed', async () => {
    const custId = await customer('Esi');
    const l = await apply(custId);
    expect((await manager.post(`/loans/${l.id}/approve`)).status).toBe(200);
    expect((await cashier.post(`/loans/${l.id}/disburse`, { method: 'CASH' })).status).toBe(200);
    const receiptNo = (await cashier.post(`/loans/${l.id}/collateral`, { amount: '50', method: 'CASH' })).body.data.collateralReceiptNo;
    expect((await manager.post(`/loans/${l.id}/apply-collateral`, { amount: '20' })).status).toBe(201);
    const r = await manager.post(`/loans/${l.id}/collateral-payments/${receiptNo}/reverse`, { reason: 'Recorded in error' });
    expect(r.status).toBe(409);
    expect(r.body.error.message).toMatch(/used to pay the loan. Reverse that repayment first/);
  });
});

describe('collateral the customer already has is used for a new loan', () => {
  let reuseProduct;
  const applyR = async (customerId, principal, extra = {}) => {
    const r = await officer.post('/loans', { customerId, productId: reuseProduct, principal, instalments: 12, frequency: 'WEEKLY', ...extra });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return r.body.data;
  };
  const pay = async (loanId, body) => {
    const r = await cashier.post(`/loans/${loanId}/upfront-payment`, body);
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return r.body.data;
  };

  beforeAll(async () => {
    const p = await admin.post('/products', {
      code: 'UPF-R', name: 'Upfront Reuse', minPrincipal: '100', maxPrincipal: '5000', minInstalments: 2, maxInstalments: 12,
      frequencies: ['WEEKLY'], ratePct: '5', rateBasis: 'PER_MONTH', requireGuarantor: false, defaultDpdThreshold: 30, collateralPct: 10,
    });
    expect(p.status, JSON.stringify(p.body)).toBe(201);
    reuseProduct = p.body.data.id;
    await admin.put('/calendar/settings', { registrationFee: '20' });
  });

  it('free savings count towards the collateral; only the top-up is paid in', async () => {
    const custId = await customer('Akua');
    const sav = (await cashier.post('/accounts', { customerId: custId, type: 'SAVINGS' })).body.data;
    expect((await cashier.post(`/accounts/${sav.id}/deposit`, { amount: '60', method: 'CASH' })).status).toBe(201);
    const l = await applyR(custId, '1000');
    expect(l.upfront.reuse).toMatchObject({ needed: 10_000, carry: 0, fromSavings: 6_000, usable: 6_000, topUp: 4_000, savingsFree: 6_000 });
    const pre = (await officer.get(`/loans/reusable-collateral?customerId=${custId}&amount=10000`)).body.data;
    expect(pre).toMatchObject({ usable: 6_000, topUp: 4_000 });

    const paid = await pay(l.id, { method: 'CASH', useHeld: true });
    expect(paid.upfront).toMatchObject({ paid: true, collateral: 10_000, collateralHeld: 10_000, collateralFromSavings: 6_000, collateralCarried: 0, reuse: null });
    expect(await savingsOf(custId)).toMatchObject({ balance: 10_000, collateralHeld: 10_000, available: 0 }); // 60 already there + 40 top-up
    expect((await manager.get(`/loans/${l.id}/upfront-receipt`)).status).toBe(200);
    const c = (await admin.get('/accounting/status')).body.data.control;
    if (c.open) expect(c.ok, JSON.stringify(c.checks)).toBe(true);
  });

  it('declined: the full collateral is paid in and the savings stay free', async () => {
    const custId = await customer('Abena');
    const sav = (await cashier.post('/accounts', { customerId: custId, type: 'SAVINGS' })).body.data;
    expect((await cashier.post(`/accounts/${sav.id}/deposit`, { amount: '60', method: 'CASH' })).status).toBe(201);
    const l = await applyR(custId, '1000');
    const paid = await pay(l.id, { method: 'CASH' });
    expect(paid.upfront).toMatchObject({ collateralHeld: 10_000, collateralFromSavings: 0 });
    expect(await savingsOf(custId)).toMatchObject({ balance: 16_000, collateralHeld: 10_000, available: 6_000 });
  });

  it("a top-up takes over the old loan's collateral: given back if rejected, kept when paid out", async () => {
    const custId = await customer('Yaw');
    const old = await applyR(custId, '1000');
    await pay(old.id, { method: 'CASH' });
    expect((await manager.post(`/loans/${old.id}/approve`)).status).toBe(200);
    expect((await cashier.post(`/loans/${old.id}/disburse`, { method: 'CASH' })).status).toBe(200);

    // Bigger loan, bigger collateral: the 100 held moves over, a top-up of 200 is asked for.
    const t1 = await applyR(custId, '3000', { topUpOfLoanId: old.id });
    expect(t1.upfront.reuse).toMatchObject({ needed: 30_000, carry: 10_000, carriedFrom: { loanNo: old.loanNo }, fromSavings: 0, topUp: 20_000 });
    const p1 = await pay(t1.id, { method: 'MOBILE_MONEY', reference: 'MM123', useHeld: true });
    expect(p1.upfront).toMatchObject({ collateralHeld: 30_000, collateralCarried: 10_000 });
    expect((await cashier.get(`/loans/${old.id}`)).body.data.upfront.collateralHeld).toBe(0);
    expect(await savingsOf(custId)).toMatchObject({ balance: 30_000, collateralHeld: 30_000, available: 0 });

    // Rejected: the old loan gets its collateral back; the top-up is free to withdraw.
    expect((await manager.post(`/loans/${t1.id}/reject`, { notes: 'Income too low for 3000' })).status).toBe(200);
    expect((await cashier.get(`/loans/${old.id}`)).body.data.upfront.collateralHeld).toBe(10_000);
    expect((await cashier.get(`/loans/${t1.id}`)).body.data.upfront.collateralHeld).toBe(0);
    expect(await savingsOf(custId)).toMatchObject({ balance: 30_000, collateralHeld: 10_000, available: 20_000 });

    // Again: what is held plus what is now free in savings covers it all, so only the fee is paid.
    const t2 = await applyR(custId, '3000', { topUpOfLoanId: old.id });
    expect(t2.upfront.reuse).toMatchObject({ carry: 10_000, fromSavings: 20_000, topUp: 0 });
    const p2 = await pay(t2.id, { method: 'CASH', useHeld: true });
    expect(p2.upfront).toMatchObject({ collateralHeld: 30_000, collateralCarried: 10_000, collateralFromSavings: 20_000 });
    expect(await savingsOf(custId)).toMatchObject({ balance: 30_000, collateralHeld: 30_000, available: 0 });
    expect((await manager.post(`/loans/${t2.id}/approve`)).status).toBe(200);
    expect((await cashier.post(`/loans/${t2.id}/disburse`, { method: 'CASH' })).status).toBe(200);
    expect((await cashier.get(`/loans/${old.id}`)).body.data).toMatchObject({ status: 'CLOSED', upfront: { collateralHeld: 0 } });
    expect((await cashier.get(`/loans/${t2.id}`)).body.data.upfront.collateralHeld).toBe(30_000);
    expect(await savingsOf(custId)).toMatchObject({ balance: 30_000, collateralHeld: 30_000, available: 0 });
    expect((await manager.get(`/loans/${t2.id}/upfront-receipt`)).status).toBe(200);
    const c = (await admin.get('/accounting/status')).body.data.control;
    if (c.open) expect(c.ok, JSON.stringify(c.checks)).toBe(true);
  });
});

describe('KYC verified before a loan is approved or paid out', () => {
  const kyc = (id, kycStatus) => manager.put(`/customers/${id}`, { kycStatus });
  beforeAll(async () => expect((await admin.put('/compliance/settings', { kycBeforeLoan: true })).status).toBe(200));
  afterAll(async () => { await admin.put('/compliance/settings', { kycBeforeLoan: false }); }); // other suites lend to unverified customers

  it('an unverified customer can apply, but the loan is approved only once KYC is verified', async () => {
    const id = await customer('Kweku');
    const loan = await apply(id);
    expect((await cashier.post(`/loans/${loan.id}/upfront-payment`, { method: 'CASH' })).status).toBe(201);
    const r = await manager.post(`/loans/${loan.id}/approve`);
    expect(r.status).toBe(409);
    expect(r.body.error).toMatchObject({ code: 'KYC_NOT_VERIFIED' });
    expect(r.body.error.message).toMatch(/Kweku Upfront's KYC is not verified yet/);

    expect((await kyc(id, 'VERIFIED')).status).toBe(200);
    expect((await manager.post(`/loans/${loan.id}/approve`)).status).toBe(200);
    // KYC rejected after approval: it can't be paid out.
    expect((await kyc(id, 'REJECTED')).status).toBe(200);
    const d = await cashier.post(`/loans/${loan.id}/disburse`, { method: 'CASH' });
    expect(d.status).toBe(409);
    expect(d.body.error.message).toMatch(/KYC was rejected/);
    expect((await kyc(id, 'VERIFIED')).status).toBe(200);
    expect((await cashier.post(`/loans/${loan.id}/disburse`, { method: 'CASH' })).status, 'paid out once verified').toBe(200);
  });

  it('a group loan names every member still to be verified', async () => {
    const ids = [await customer('Fiifi'), await customer('Ekow'), await customer('Esi')];
    const g = (await officer.post('/groups', { name: 'KYC Traders' })).body.data;
    for (const c of ids) expect((await officer.post(`/groups/${g.id}/members`, { customerId: c })).status).toBe(201);
    const gl = (await officer.post(`/groups/${g.id}/loans`, { productId, frequency: 'WEEKLY', instalments: 4, members: ids.map((customerId) => ({ customerId, principal: '500' })), upfrontPayment: { method: 'CASH' } })).body.data;
    await kyc(ids[1], 'VERIFIED');
    const r = await manager.post(`/group-loans/${gl.id}/approve`);
    expect(r.status).toBe(409);
    expect(r.body.error).toMatchObject({ code: 'KYC_NOT_VERIFIED', message: expect.stringMatching(/for Fiifi Upfront, Esi Upfront\./) });
    for (const c of [ids[0], ids[2]]) await kyc(c, 'VERIFIED');
    expect((await manager.post(`/group-loans/${gl.id}/approve`)).status).toBe(200);
  });

  it('can be switched off in Compliance settings', async () => {
    expect((await admin.put('/compliance/settings', { kycBeforeLoan: false })).body.data.kycBeforeLoan).toBe(false);
    const id = await customer('Paa');
    const loan = await apply(id);
    await cashier.post(`/loans/${loan.id}/upfront-payment`, { method: 'CASH' });
    expect((await manager.post(`/loans/${loan.id}/approve`)).status).toBe(200);
    await admin.put('/compliance/settings', { kycBeforeLoan: true });
  });
});
