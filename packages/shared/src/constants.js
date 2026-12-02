/** Lender identity shown in the app and on documents. */
export const BRAND = Object.freeze({
  name: 'First Time Grade Consult Ltd.',
  shortName: 'FTG Consult',
  tagline: 'Your Success, Our Priority',
  colors: { blue: '#012891', green: '#06770d', gold: '#f9ac06' },
});

export const ROLES = ['ADMIN', 'BRANCH_MANAGER', 'LOAN_OFFICER', 'CASHIER', 'ACCOUNTANT', 'AUDITOR'];
/** Roles that see every branch (everyone else is limited to their branch or portfolio). */
export const COMPANY_WIDE_ROLES = ['ADMIN', 'ACCOUNTANT', 'AUDITOR'];

export const ROLE_LABELS = {
  ADMIN: 'Administrator',
  BRANCH_MANAGER: 'Branch manager',
  LOAN_OFFICER: 'Loan officer',
  CASHIER: 'Cashier',
  ACCOUNTANT: 'Accountant',
  AUDITOR: 'Auditor',
};

export const LOAN_STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'ACTIVE', 'CLOSED', 'WRITTEN_OFF', 'RESTRUCTURED'];
export const INSTALMENT_STATUSES = ['PENDING', 'PARTIAL', 'PAID', 'OVERDUE'];
export const ACCOUNT_TYPES = ['LOAN', 'SAVINGS', 'SUSU'];
export const PAYMENT_METHODS = ['CASH', 'MOBILE_MONEY', 'BANK_TRANSFER', 'CHEQUE', 'SAVINGS'];
/** Disbursement channels; CHEQUE and BANK_TRANSFER must name the company bank account the money leaves from. */
export const DISBURSEMENT_METHODS = ['CHEQUE', 'CASH', 'MOBILE_MONEY', 'BANK_TRANSFER', 'SAVINGS'];
export const BANK_DISBURSEMENT_METHODS = ['CHEQUE', 'BANK_TRANSFER'];
export const CHEQUE_STATUSES = ['ISSUED', 'CLEARED', 'CANCELLED'];
export const KYC_STATUSES = ['PENDING', 'VERIFIED', 'REJECTED'];

/** What each role can do. Checked by the API (`requirePermission`) and used by the web app to hide actions. */
export const PERMISSIONS = {
  'users.manage': ['ADMIN'],
  'branches.manage': ['ADMIN'],
  'calendar.manage': ['ADMIN'],
  'company.manage': ['ADMIN'],
  'bankaccounts.manage': ['ADMIN'],
  'products.manage': ['ADMIN'],
  'customers.manage': ['ADMIN', 'BRANCH_MANAGER', 'LOAN_OFFICER'],
  'customers.verify': ['ADMIN', 'BRANCH_MANAGER'], // KYC decisions and blacklisting: not the officer who onboarded
  'accounts.manage': ['ADMIN', 'BRANCH_MANAGER', 'LOAN_OFFICER', 'CASHIER'],
  'savings.transact': ['ADMIN', 'BRANCH_MANAGER', 'CASHIER'],
  'loans.apply': ['ADMIN', 'BRANCH_MANAGER', 'LOAN_OFFICER'],
  'loans.approve': ['ADMIN', 'BRANCH_MANAGER'],
  'loans.disburse': ['ADMIN', 'BRANCH_MANAGER', 'CASHIER'],
  'loans.writeoff': ['ADMIN', 'BRANCH_MANAGER'],
  'cheques.clear': ['ADMIN', 'BRANCH_MANAGER', 'CASHIER'],
  'cheques.cancel': ['ADMIN', 'BRANCH_MANAGER'],
  'repayments.post': ['ADMIN', 'BRANCH_MANAGER', 'LOAN_OFFICER', 'CASHIER'],
  'repayments.reverse': ['ADMIN', 'BRANCH_MANAGER'],
  'reports.view': ['ADMIN', 'BRANCH_MANAGER', 'LOAN_OFFICER', 'CASHIER', 'ACCOUNTANT', 'AUDITOR'],
  'audit.view': ['ADMIN', 'ACCOUNTANT', 'AUDITOR'],
  // Accounting (general ledger). Branch managers see their branch's books and approve its vouchers.
  'accounting.view': ['ADMIN', 'ACCOUNTANT', 'AUDITOR', 'BRANCH_MANAGER'],
  'accounting.post': ['ADMIN', 'ACCOUNTANT'], // vouchers, journals, transfers, bank statements
  'accounting.approve': ['ADMIN', 'ACCOUNTANT', 'BRANCH_MANAGER'], // someone other than the preparer; limits apply
  'accounting.cashcount': ['ADMIN', 'ACCOUNTANT', 'BRANCH_MANAGER', 'CASHIER'],
  'accounting.manage': ['ADMIN', 'ACCOUNTANT'], // chart of accounts, opening balances, provisioning, period close
  // Payroll is confidential: not visible to branch managers.
  'payroll.view': ['ADMIN', 'ACCOUNTANT', 'AUDITOR'],
  'payroll.manage': ['ADMIN', 'ACCOUNTANT'], // employees, payroll runs; approval by a second person
  'data.import': ['ADMIN'], // bring customers, savings and loans in progress over from a previous system
  // Arrears follow-up: officers work their own portfolio; managers assign recovery staff.
  'followup.log': ['ADMIN', 'BRANCH_MANAGER', 'LOAN_OFFICER', 'CASHIER'],
  'followup.assign': ['ADMIN', 'BRANCH_MANAGER'],
  // Restructure, top-up, early settlement and waivers: requested by staff, approved by a manager.
  'loans.modify': ['ADMIN', 'BRANCH_MANAGER', 'LOAN_OFFICER'],
  'waivers.approve': ['ADMIN', 'BRANCH_MANAGER'],
  'sms.manage': ['ADMIN', 'BRANCH_MANAGER'], // send messages, see the outbox; settings: admin
  'momo.use': ['ADMIN', 'BRANCH_MANAGER', 'LOAN_OFFICER', 'CASHIER'],
  'ops.settings': ['ADMIN'],
  'commission.manage': ['ADMIN', 'ACCOUNTANT'],
  'performance.view': ['ADMIN', 'BRANCH_MANAGER', 'ACCOUNTANT', 'AUDITOR'],
  'eod.run': ['ADMIN'],
  'groups.manage': ['ADMIN', 'BRANCH_MANAGER', 'LOAN_OFFICER'], // form groups, add and remove members
  'insights.ask': ['ADMIN', 'BRANCH_MANAGER'], // "Ask FTG" analytics assistant; managers see their branch only
  // Collateral register: officers record what is pledged; a manager releases it.
  'collateral.manage': ['ADMIN', 'BRANCH_MANAGER', 'LOAN_OFFICER'],
  'collateral.release': ['ADMIN', 'BRANCH_MANAGER'],
  'creditcheck.record': ['ADMIN', 'BRANCH_MANAGER', 'LOAN_OFFICER'],
  'bureau.report': ['ADMIN', 'ACCOUNTANT'], // monthly loan data file for the credit bureaus
  // Anti-money laundering: anyone who serves customers can raise a suspicion; only compliance sees the reports.
  'aml.raise': ['ADMIN', 'BRANCH_MANAGER', 'LOAN_OFFICER', 'CASHIER', 'ACCOUNTANT'],
  'compliance.view': ['ADMIN', 'AUDITOR'],
  'compliance.manage': ['ADMIN'], // watchlists, match decisions, suspicious reports, compliance settings
  // Savings products, fixed deposits, susu, interest and commission runs.
  'savings.products': ['ADMIN'],
  'deposits.manage': ['ADMIN', 'BRANCH_MANAGER', 'CASHIER'],
  'savings.runs': ['ADMIN', 'ACCOUNTANT'],
  // The software vendor's monthly bill: accountants see it, administrators pay it.
  'vendor.billing': ['ADMIN', 'ACCOUNTANT'],
  'vendor.pay': ['ADMIN'],
  'susu.collect': ['ADMIN', 'BRANCH_MANAGER', 'LOAN_OFFICER', 'CASHIER'], // daily susu collection by field agents
};

export const can = (role, permission) => (PERMISSIONS[permission] ?? []).includes(role);
