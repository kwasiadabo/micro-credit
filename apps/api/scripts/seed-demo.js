/**
 * Demo data: branches, staff for every role, customers and loans in every state with a realistic
 * repayment history (on-time payers, late payers, defaulters), then an end-of-day run.
 * Everything goes through the real services so balances, ledgers and schedules are consistent.
 *
 *   npm run db:seed:demo --workspace apps/api      (run on a freshly seeded database)
 */
import argon2 from 'argon2';
import { addDays, addMonths } from '@mc/shared';
import { today } from '../src/lib/time.js';
import { sequelize, Branch, CompanyBankAccount, CreditProduct, Customer, Employee, Guarantor, Loan, LoanSchedule, User } from '../src/models/index.js';
import { applyForLoan, decide, disburse } from '../src/modules/loans/loans.service.js';
import { payUpfront, requirementFor } from '../src/modules/loans/upfront.service.js';
import { getSettings } from '../src/modules/calendar/calendar.service.js';
import { postRepayment } from '../src/modules/repayments/repayments.service.js';
import { runEod } from '../src/modules/eod/eod.service.js';
import { openAccount } from '../src/modules/accounts/accounts.service.js';
import { nextNumber } from '../src/lib/numbering.js';

const PASSWORD = 'Passw0rd!';
let seed = 42;
const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const pick = (arr) => arr[Math.floor(rand() * arr.length)];

if (process.env.NODE_ENV === 'production') {
  console.error('Demo data is for development only and will not be loaded in production.');
  process.exit(1);
}

if ((await Loan.count()) > 0) {
  console.log('Loans already exist — demo data not added.');
  process.exit(0);
}

const T = today();
const admin = await User.findOne({ where: { role: 'ADMIN' } });
const hq = await Branch.findOne({ where: { code: 'HQ' } });
const [accra] = await Branch.findOrCreate({ where: { code: 'ACC' }, defaults: { code: 'ACC', name: 'Accra Central', address: 'Makola, Accra', phone: '0302000111' } });
const [kumasi] = await Branch.findOrCreate({ where: { code: 'KSI' }, defaults: { code: 'KSI', name: 'Kumasi Adum', address: 'Adum, Kumasi', phone: '0322000222' } });
const hash = await argon2.hash(PASSWORD);

/** A staff member: an employee record and the account linked to it (only administrators may be without one). */
async function staff(name, email, role, branch) {
  const [u] = await User.findOrCreate({ where: { email }, defaults: { name, email, role, branchId: branch?.id ?? null, passwordHash: hash, active: true } });
  if (!(await Employee.findOne({ where: { userId: u.id } }))) {
    const [firstName, ...rest] = name.split(' ');
    await Employee.create({ staffNo: await nextNumber('employee', { prefix: 'EMP', width: 4 }), firstName, lastName: rest.join(' ') || firstName, branchId: branch?.id ?? null, userId: u.id, position: role.replace('_', ' ').toLowerCase(), email, basicSalary: 300000, startDate: addMonths(today(), -24) });
  }
  return u.get({ plain: true });
}
const people = {
  accManager: await staff('Abena Owusu', 'manager.accra@microcredit.local', 'BRANCH_MANAGER', accra),
  ksiManager: await staff('Kwabena Asante', 'manager.kumasi@microcredit.local', 'BRANCH_MANAGER', kumasi),
  accOfficer1: await staff('Kofi Boateng', 'kofi@microcredit.local', 'LOAN_OFFICER', accra),
  accOfficer2: await staff('Efua Quaye', 'efua@microcredit.local', 'LOAN_OFFICER', accra),
  ksiOfficer: await staff('Yaw Darko', 'yaw@microcredit.local', 'LOAN_OFFICER', kumasi),
  accCashier: await staff('Esi Tetteh', 'cashier.accra@microcredit.local', 'CASHIER', accra),
  ksiCashier: await staff('Nana Agyeman', 'cashier.kumasi@microcredit.local', 'CASHIER', kumasi),
  accountant: await staff('Akosua Mensah', 'accountant@microcredit.local', 'ACCOUNTANT', null),
  auditor: await staff('Audit Department', 'auditor@microcredit.local', 'AUDITOR', null),
};
const req = (user) => ({ user, ip: '127.0.0.1' });

// Sample company accounts (fictitious numbers) that disbursement cheques are drawn on.
const [gcb] = await CompanyBankAccount.findOrCreate({ where: { accountNumber: '1011130045678' }, defaults: { bankName: 'GCB Bank', bankBranch: 'Makola', accountName: 'Micro Credit Ltd — Loan Disbursement', accountNumber: '1011130045678' } });
const [ecobank] = await CompanyBankAccount.findOrCreate({ where: { accountNumber: '0441028907701' }, defaults: { bankName: 'Ecobank Ghana', bankBranch: 'Adum', accountName: 'Micro Credit Ltd — Kumasi Operations', accountNumber: '0441028907701', branchId: kumasi.id } });
let chequeNo = 100200;

const products = Object.fromEntries((await CreditProduct.findAll()).map((p) => [p.code, p]));
const FIRST = ['Akosua', 'Ama', 'Adwoa', 'Yaa', 'Afua', 'Abena', 'Akua', 'Kwame', 'Kojo', 'Kwaku', 'Yaw', 'Kofi', 'Esi', 'Efua', 'Mansa', 'Selorm', 'Dzifa', 'Fatima', 'Ibrahim', 'Mariama'];
const LAST = ['Mensah', 'Owusu', 'Asante', 'Boateng', 'Addo', 'Appiah', 'Amoah', 'Agyei', 'Ofori', 'Osei', 'Danso', 'Nkansah', 'Quartey', 'Lamptey', 'Tetteh', 'Abdulai', 'Yeboah'];
const TRADES = [['Trader', 'Provisions shop'], ['Seamstress', 'Stitch Perfect'], ['Hairdresser', 'Glamour Salon'], ['Food vendor', 'Mama Chop'], ['Farmer', 'Green Acres'], ['Mechanic', 'Fix It Auto'], ['Fishmonger', 'Coastal Fresh'], ['Tailor', 'Kente Stitches'], ['Phone repairer', 'Mobile Hub']];

async function customer(branch, officer, i) {
  return sequelize.transaction(async (transaction) => {
    const [occupation, business] = pick(TRADES);
    const c = await Customer.create(
      {
        customerNo: await nextNumber('customer', { prefix: 'CUS', width: 6, transaction }),
        branchId: branch.id,
        officerId: officer.id,
        firstName: FIRST[i % FIRST.length],
        lastName: pick(LAST),
        gender: i % 3 === 0 ? 'MALE' : 'FEMALE',
        dateOfBirth: `19${70 + Math.floor(rand() * 30)}-0${1 + Math.floor(rand() * 9)}-1${Math.floor(rand() * 9)}`,
        phone: `024${String(1000000 + Math.floor(rand() * 8999999))}`,
        idType: 'GHANA_CARD',
        idNumber: `GHA-${String(100000000 + Math.floor(rand() * 899999999))}-${Math.floor(rand() * 9)}`,
        address: `${branch.name} market area`,
        city: branch.code === 'KSI' ? 'Kumasi' : 'Accra',
        occupation,
        businessName: `${business}`,
        monthlyIncome: (1500 + Math.floor(rand() * 6000)) * 100,
        kycStatus: rand() > 0.15 ? 'VERIFIED' : 'PENDING',
        createdBy: officer.id,
      },
      { transaction },
    );
    await Guarantor.create({ customerId: c.id, name: `${pick(FIRST)} ${c.lastName}`, phone: `020${String(1000000 + Math.floor(rand() * 8999999))}`, relationship: pick(['Spouse', 'Sibling', 'Parent', 'Friend']) }, { transaction });
    if (rand() > 0.4) await openAccount({ customer: c, type: 'SAVINGS', userId: officer.id, openedDate: T }, transaction);
    return c;
  });
}

/**
 * behaviour: 'good' pays every instalment on its due date; 'late' pays ~a week late and skips some;
 * 'bad' pays the first few then stops; 'none' never pays.
 */
// Historic dates: recorded as the branch manager (cashiers may only backdate a few days).
async function loan({ cust, officer, manager, cashier, product, principal, instalments, frequency, monthsAgo, daysAgo, behaviour, stage = 'ACTIVE' }) {
  const g = await Guarantor.findOne({ where: { customerId: cust.id } });
  const l = await applyForLoan(req(officer), { customerId: cust.id, productId: product.id, principal, instalments, frequency, guarantorId: g.id, purpose: 'Working capital' });
  if (stage === 'PENDING') return l;
  if (stage === 'REJECTED') return decide(req(manager), l.id, { approve: false, notes: 'Insufficient cash flow evidence' });
  // Registration and software support fees (and collateral, if enforced) are paid before approval.
  if (requirementFor(l, await getSettings()).total > 0) await payUpfront(req(manager), l.id, { method: 'CASH' });
  // Above a branch manager's limit, head office (the administrator) approves.
  await decide(req(principal > 1_000_000 ? admin.get({ plain: true }) : manager), l.id, { approve: true, notes: 'Recommended by officer' });
  if (stage === 'APPROVED') return l;

  const disbDate = daysAgo != null ? addDays(T, -daysAgo) : addMonths(T, -monthsAgo);
  await Loan.update({ applicationDate: addDays(disbDate, -2) }, { where: { id: l.id } });
  const method = pick(['CHEQUE', 'CHEQUE', 'CHEQUE', 'MOBILE_MONEY', 'CASH']);
  const bankAccountId = cust.branchId === kumasi.id ? ecobank.id : gcb.id;
  await disburse(req(manager), l.id, {
    disbursementDate: disbDate,
    method,
    bankAccountId: method === 'CHEQUE' ? bankAccountId : null,
    cheque: method === 'CHEQUE' ? { number: String((chequeNo += 1)) } : null,
  });

  const rows = await LoanSchedule.findAll({ where: { loanId: l.id }, order: [['instalmentNo', 'ASC']] });
  const stopAfter = behaviour === 'bad' ? 1 + Math.floor(rand() * Math.max(1, rows.length / 3)) : Infinity;
  for (const [i, r] of rows.entries()) {
    if (behaviour === 'none' || i >= stopAfter) break;
    let payDate = r.dueDate;
    if (behaviour === 'late') {
      if (rand() < 0.25) continue;
      payDate = addDays(r.dueDate, 3 + Math.floor(rand() * 8));
    }
    if (payDate > T) break;
    const amount = ((r.principalDue + r.interestDue + r.chargesDue) / 100).toFixed(2);
    await postRepayment(req(manager), l.id, { amount: Number(amount) * 100 === 0 ? 1 : Math.round(Number(amount) * 100), paymentDate: payDate, method: pick(['CASH', 'MOBILE_MONEY']) }).catch(() => {});
  }
  return l;
}

const plan = [
  // Accra — Kofi's portfolio
  { b: accra, o: people.accOfficer1, m: people.accManager, c: people.accCashier, product: 'SME-M', principal: 500000, instalments: 6, frequency: 'MONTHLY', monthsAgo: 8, behaviour: 'good' },
  { b: accra, o: people.accOfficer1, m: people.accManager, c: people.accCashier, product: 'SME-M', principal: 300000, instalments: 6, frequency: 'MONTHLY', monthsAgo: 4, behaviour: 'good' },
  { b: accra, o: people.accOfficer1, m: people.accManager, c: people.accCashier, product: 'SME-M', principal: 1200000, instalments: 12, frequency: 'MONTHLY', monthsAgo: 5, behaviour: 'late' },
  { b: accra, o: people.accOfficer1, m: people.accManager, c: people.accCashier, product: 'MKT-W', principal: 200000, instalments: 12, frequency: 'WEEKLY', daysAgo: 60, behaviour: 'good' },
  { b: accra, o: people.accOfficer1, m: people.accManager, c: people.accCashier, product: 'MKT-W', principal: 150000, instalments: 16, frequency: 'WEEKLY', daysAgo: 90, behaviour: 'bad' },
  { b: accra, o: people.accOfficer1, m: people.accManager, c: people.accCashier, product: 'MKT-W', principal: 60000, instalments: 6, frequency: 'WEEKLY', daysAgo: 25, behaviour: 'good' },
  { b: accra, o: people.accOfficer1, m: people.accManager, c: people.accCashier, product: 'SME-M', principal: 800000, instalments: 6, frequency: 'MONTHLY', stage: 'PENDING' },
  // Accra — Efua's portfolio
  { b: accra, o: people.accOfficer2, m: people.accManager, c: people.accCashier, product: 'MKT-W', principal: 100000, instalments: 8, frequency: 'WEEKLY', daysAgo: 45, behaviour: 'late' },
  { b: accra, o: people.accOfficer2, m: people.accManager, c: people.accCashier, product: 'MKT-W', principal: 50000, instalments: 4, frequency: 'WEEKLY', daysAgo: 40, behaviour: 'bad' },
  { b: accra, o: people.accOfficer2, m: people.accManager, c: people.accCashier, product: 'MKT-W', principal: 400000, instalments: 10, frequency: 'BIWEEKLY', daysAgo: 100, behaviour: 'good' },
  { b: accra, o: people.accOfficer2, m: people.accManager, c: people.accCashier, product: 'SME-M', principal: 250000, instalments: 3, frequency: 'MONTHLY', monthsAgo: 7, behaviour: 'none' },
  { b: accra, o: people.accOfficer2, m: people.accManager, c: people.accCashier, product: 'MKT-W', principal: 300000, instalments: 12, frequency: 'WEEKLY', stage: 'APPROVED' },
  { b: accra, o: people.accOfficer2, m: people.accManager, c: people.accCashier, product: 'SME-M', principal: 2000000, instalments: 12, frequency: 'MONTHLY', stage: 'REJECTED' },
  // Kumasi — Yaw's portfolio
  { b: kumasi, o: people.ksiOfficer, m: people.ksiManager, c: people.ksiCashier, product: 'SME-M', principal: 600000, instalments: 6, frequency: 'MONTHLY', monthsAgo: 3, behaviour: 'good' },
  { b: kumasi, o: people.ksiOfficer, m: people.ksiManager, c: people.ksiCashier, product: 'SME-M', principal: 450000, instalments: 9, frequency: 'MONTHLY', monthsAgo: 6, behaviour: 'late' },
  { b: kumasi, o: people.ksiOfficer, m: people.ksiManager, c: people.ksiCashier, product: 'MKT-W', principal: 250000, instalments: 20, frequency: 'WEEKLY', daysAgo: 120, behaviour: 'bad' },
  { b: kumasi, o: people.ksiOfficer, m: people.ksiManager, c: people.ksiCashier, product: 'MKT-W', principal: 80000, instalments: 6, frequency: 'WEEKLY', daysAgo: 10, behaviour: 'good' },
  { b: kumasi, o: people.ksiOfficer, m: people.ksiManager, c: people.ksiCashier, product: 'MKT-W', principal: 180000, instalments: 8, frequency: 'WEEKLY', daysAgo: 20, behaviour: 'good' },
  { b: kumasi, o: people.ksiOfficer, m: people.ksiManager, c: people.ksiCashier, product: 'SME-M', principal: 350000, instalments: 6, frequency: 'MONTHLY', stage: 'PENDING' },
];

let i = 0;
for (const p of plan) {
  const cust = await customer(p.b, p.o, i);
  i += 1;
  await loan({ cust, officer: p.o, manager: p.m, cashier: p.c, ...p, product: products[p.product] });
  process.stdout.write('.');
}
// A few customers without loans yet.
for (let k = 0; k < 4; k += 1) await customer(k % 2 ? kumasi : accra, k % 2 ? people.ksiOfficer : people.accOfficer2, i + k);

const run = await runEod({ asOf: T, userId: admin.id });
console.log(`\nDemo data ready: ${plan.length} loans, EOD processed ${run.loansProcessed} loans, ${run.newDefaulters} defaulters.`);
console.log(`Staff logins (password ${PASSWORD}):`);
for (const u of Object.values(people)) console.log(`  ${u.role.padEnd(15)} ${u.email}`);
void hq;
await sequelize.close();
