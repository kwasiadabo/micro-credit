/** The software product (the same for every lending company that uses it). */
export const PRODUCT = Object.freeze({ name: 'SikaDesk', vendor: 'Variable-X Solutions', vendorPhone: '0500008001' });

/** Lender identity shown in the app and on documents. */
export const BRAND = Object.freeze({
  name: 'First Time Grade Consult Ltd.',
  shortName: 'FTG Consult',
  tagline: 'Your Success, Our Priority',
  colors: { blue: '#012891', green: '#06770d', gold: '#f9ac06' },
});

/** The built-in roles. More can be created under Administration → Roles; these six can be edited but not removed. */
export const ROLES = ['ADMIN', 'BRANCH_MANAGER', 'LOAN_OFFICER', 'CASHIER', 'ACCOUNTANT', 'AUDITOR', 'IT_ADMIN', 'MANAGING_DIRECTOR', 'COMPLIANCE_OFFICER', 'RISK_MANAGER', 'COLLECTIONS_OFFICER', 'REPORTING_OFFICER'];
/**
 * IT_ADMIN runs the system (users, roles, branches, backups, end of day) without any business power: it cannot see
 * customers' money or approve, pay or post anything. Give the Administrator role only to those who need both.
 */

/**
 * How far a role reaches: COMPANY = every branch; BRANCH = the user's branch; PORTFOLIO = the customers and loans
 * assigned to the user (a role with this reach can also be given customers, like a loan officer).
 */
export const ROLE_SCOPES = ['COMPANY', 'BRANCH', 'PORTFOLIO'];
export const ROLE_SCOPE_LABELS = { COMPANY: 'Whole company', BRANCH: 'Their branch', PORTFOLIO: 'Their own customers' };
export const DEFAULT_ROLE_SCOPE = { ADMIN: 'COMPANY', ACCOUNTANT: 'COMPANY', AUDITOR: 'COMPANY', BRANCH_MANAGER: 'BRANCH', CASHIER: 'BRANCH', LOAN_OFFICER: 'PORTFOLIO', IT_ADMIN: 'COMPANY', MANAGING_DIRECTOR: 'COMPANY', COMPLIANCE_OFFICER: 'COMPANY', RISK_MANAGER: 'COMPANY', COLLECTIONS_OFFICER: 'BRANCH', REPORTING_OFFICER: 'COMPANY' };
const scopeOf = (user) => user?.scope ?? DEFAULT_ROLE_SCOPE[user?.role] ?? 'BRANCH';
/** Sees every branch. */
export const companyWide = (user) => scopeOf(user) === 'COMPANY';
/** Works only their own customers (loan-officer style). */
export const portfolioOnly = (user) => scopeOf(user) === 'PORTFOLIO';
/** Roles that see every branch (everyone else is limited to their branch or portfolio). */
export const COMPANY_WIDE_ROLES = ['ADMIN', 'ACCOUNTANT', 'AUDITOR', 'IT_ADMIN', 'MANAGING_DIRECTOR', 'COMPLIANCE_OFFICER', 'RISK_MANAGER', 'REPORTING_OFFICER'];

export const ROLE_LABELS = {
  ADMIN: 'Administrator',
  BRANCH_MANAGER: 'Branch manager',
  LOAN_OFFICER: 'Loan officer',
  CASHIER: 'Cashier',
  ACCOUNTANT: 'Accountant',
  AUDITOR: 'Auditor',
  IT_ADMIN: 'IT administrator',
  MANAGING_DIRECTOR: 'Managing director',
  COMPLIANCE_OFFICER: 'Compliance officer',
  RISK_MANAGER: 'Risk manager',
  COLLECTIONS_OFFICER: 'Collections officer',
  REPORTING_OFFICER: 'Regulatory reporting officer',
};

export const LOAN_STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'ACTIVE', 'CLOSED', 'WRITTEN_OFF', 'RESTRUCTURED'];
export const INSTALMENT_STATUSES = ['PENDING', 'PARTIAL', 'PAID', 'OVERDUE'];
/**
 * Parts of the app that can be switched off while they are reworked. Switched off, a part is hidden on every
 * screen, report and in the manual, and the server refuses it; its code, tables and any records are kept, so
 * switching it back on brings it back.
 *   susu  daily susu contributions on susu products (off until it is restructured)
 */
// Switched-off services stay in the code so existing records can still be read and settled.
// fixedDeposits: off because a micro-credit company may not take deposits (Bank of Ghana): existing ones are only paid out.
export const FEATURES = Object.freeze({ susu: false, fixedDeposits: false });

export const ACCOUNT_TYPES = ['LOAN', 'SAVINGS', 'SUSU'];
export const PAYMENT_METHODS = ['CASH', 'MOBILE_MONEY', 'BANK_TRANSFER', 'CHEQUE', 'SAVINGS'];
/** Disbursement channels; CHEQUE and BANK_TRANSFER must name the company bank account the money leaves from. */
export const DISBURSEMENT_METHODS = ['CHEQUE', 'CASH', 'MOBILE_MONEY', 'BANK_TRANSFER', 'SAVINGS'];
export const BANK_DISBURSEMENT_METHODS = ['CHEQUE', 'BANK_TRANSFER'];
export const CHEQUE_STATUSES = ['ISSUED', 'CLEARED', 'CANCELLED'];
export const KYC_STATUSES = ['PENDING', 'VERIFIED', 'REJECTED'];

/** What each role can do. Checked by the API (`requirePermission`) and used by the web app to hide actions. */
export const PERMISSIONS = {
  // Read customers, loans, savings and the money behind them. Every role that serves the business has it; the IT
  // administrator does not, so running the system never means seeing customers' affairs.
  'business.view': ['ADMIN', 'BRANCH_MANAGER', 'LOAN_OFFICER', 'CASHIER', 'ACCOUNTANT', 'AUDITOR', 'MANAGING_DIRECTOR', 'COMPLIANCE_OFFICER', 'RISK_MANAGER', 'COLLECTIONS_OFFICER', 'REPORTING_OFFICER'],
  'users.manage': ['ADMIN', 'IT_ADMIN'],
  'roles.manage': ['ADMIN', 'IT_ADMIN'], // create roles and change what each role may do
  'transactions.backdate': ['ADMIN', 'BRANCH_MANAGER'], // record transactions more than 3 days in the past
  'accounting.reopen': ['ADMIN'], // re-open a closed accounting period
  'branches.manage': ['ADMIN', 'IT_ADMIN'],
  'calendar.manage': ['ADMIN', 'IT_ADMIN'],
  'company.manage': ['ADMIN', 'IT_ADMIN'],
  'bankaccounts.manage': ['ADMIN'],
  'products.manage': ['ADMIN'],
  'customers.manage': ['ADMIN', 'BRANCH_MANAGER', 'LOAN_OFFICER'],
  'customers.verify': ['ADMIN', 'BRANCH_MANAGER', 'COMPLIANCE_OFFICER'], // KYC decisions and blacklisting: not the officer who onboarded
  'accounts.manage': ['ADMIN', 'BRANCH_MANAGER', 'LOAN_OFFICER', 'CASHIER'],
  'savings.transact': ['ADMIN', 'BRANCH_MANAGER', 'CASHIER'],
  'loans.apply': ['ADMIN', 'BRANCH_MANAGER', 'LOAN_OFFICER'],
  'loans.approve': ['ADMIN', 'BRANCH_MANAGER', 'MANAGING_DIRECTOR'],
  'loans.disburse': ['ADMIN', 'BRANCH_MANAGER', 'CASHIER'],
  'loans.writeoff': ['ADMIN', 'BRANCH_MANAGER'],
  'loans.correct': ['ADMIN'], // correct a running loan's disbursement date (schedule, penalties and ledger dates follow)
  'cheques.clear': ['ADMIN', 'BRANCH_MANAGER', 'CASHIER'],
  'cheques.cancel': ['ADMIN', 'BRANCH_MANAGER'],
  'repayments.post': ['ADMIN', 'BRANCH_MANAGER', 'LOAN_OFFICER', 'CASHIER', 'COLLECTIONS_OFFICER'],
  'repayments.reverse': ['ADMIN', 'BRANCH_MANAGER'],
  'refunds.manage': ['ADMIN', 'BRANCH_MANAGER', 'ACCOUNTANT'], // refund overpayments, or move them to savings
  'reports.view': ['ADMIN', 'BRANCH_MANAGER', 'LOAN_OFFICER', 'CASHIER', 'ACCOUNTANT', 'AUDITOR', 'MANAGING_DIRECTOR', 'COMPLIANCE_OFFICER', 'RISK_MANAGER', 'COLLECTIONS_OFFICER', 'REPORTING_OFFICER'],
  'collections.account': ['ADMIN', 'BRANCH_MANAGER', 'ACCOUNTANT'], // take each loan officer's account of the day's collections
  'audit.view': ['ADMIN', 'ACCOUNTANT', 'AUDITOR', 'IT_ADMIN', 'MANAGING_DIRECTOR', 'COMPLIANCE_OFFICER', 'RISK_MANAGER'],
  // Accounting (general ledger). Branch managers see their branch's books and approve its vouchers.
  'accounting.view': ['ADMIN', 'ACCOUNTANT', 'AUDITOR', 'BRANCH_MANAGER', 'MANAGING_DIRECTOR', 'RISK_MANAGER', 'REPORTING_OFFICER'],
  'accounting.post': ['ADMIN', 'ACCOUNTANT'], // vouchers, journals, transfers, bank statements
  'accounting.approve': ['ADMIN', 'ACCOUNTANT', 'BRANCH_MANAGER'], // someone other than the preparer; limits apply
  'accounting.cashcount': ['ADMIN', 'ACCOUNTANT', 'BRANCH_MANAGER', 'CASHIER'],
  // Day-to-day spending (rent, fuel, airtime ...): branch staff record their branch's; limits and approval as vouchers.
  'expenses.record': ['ADMIN', 'ACCOUNTANT', 'BRANCH_MANAGER', 'CASHIER'],
  'accounting.manage': ['ADMIN', 'ACCOUNTANT'], // chart of accounts, opening balances, provisioning, period close
  // Payroll is confidential: not visible to branch managers.
  'payroll.view': ['ADMIN', 'ACCOUNTANT', 'AUDITOR', 'MANAGING_DIRECTOR'],
  'employees.view': ['ADMIN', 'ACCOUNTANT', 'AUDITOR', 'MANAGING_DIRECTOR'], // the staff register, without pay
  // Capture staff, their job and status (who may use the app). Not the IT administrator: whoever creates accounts
  // must not also be able to make up the employee an account needs.
  'employees.manage': ['ADMIN', 'ACCOUNTANT'],
  'payroll.manage': ['ADMIN', 'ACCOUNTANT'], // pay details, payroll runs; approval by a second person
  'data.import': ['ADMIN'], // bring customers, savings and loans in progress over from a previous system
  // Arrears follow-up: officers work their own portfolio; managers assign recovery staff.
  'followup.log': ['ADMIN', 'BRANCH_MANAGER', 'LOAN_OFFICER', 'CASHIER', 'COLLECTIONS_OFFICER'],
  'followup.assign': ['ADMIN', 'BRANCH_MANAGER'],
  // Restructure, top-up, early settlement and waivers: requested by staff, approved by a manager.
  'loans.modify': ['ADMIN', 'BRANCH_MANAGER', 'LOAN_OFFICER'],
  'waivers.approve': ['ADMIN', 'BRANCH_MANAGER', 'MANAGING_DIRECTOR'],
  'sms.manage': ['ADMIN', 'BRANCH_MANAGER'], // send messages, see the outbox; settings: admin
  'sms.broadcast': ['ADMIN', 'BRANCH_MANAGER'], // one message to many customers and/or staff (a manager: their branch)
  'momo.use': ['ADMIN', 'BRANCH_MANAGER', 'LOAN_OFFICER', 'CASHIER', 'COLLECTIONS_OFFICER'],
  'ops.settings': ['ADMIN'],
  'commission.manage': ['ADMIN', 'ACCOUNTANT'],
  'performance.view': ['ADMIN', 'BRANCH_MANAGER', 'ACCOUNTANT', 'AUDITOR', 'MANAGING_DIRECTOR', 'RISK_MANAGER', 'REPORTING_OFFICER'],
  'eod.run': ['ADMIN', 'IT_ADMIN'],
  'backups.manage': ['ADMIN', 'IT_ADMIN'],
  'sikaba.history': ['ADMIN'], // read everyone's conversations with Sikaba
  'groups.manage': ['ADMIN', 'BRANCH_MANAGER', 'LOAN_OFFICER'], // form groups, add and remove members
  'insights.ask': ['ADMIN', 'BRANCH_MANAGER', 'MANAGING_DIRECTOR', 'RISK_MANAGER'], // "Ask SikaDesk" analytics assistant; managers see their branch only
  // Collateral register: officers record what is pledged; a manager releases it.
  'collateral.manage': ['ADMIN', 'BRANCH_MANAGER', 'LOAN_OFFICER'],
  'collateral.release': ['ADMIN', 'BRANCH_MANAGER'],
  'creditcheck.record': ['ADMIN', 'BRANCH_MANAGER', 'LOAN_OFFICER'],
  'bureau.report': ['ADMIN', 'ACCOUNTANT', 'COMPLIANCE_OFFICER', 'REPORTING_OFFICER'], // monthly loan data file for the credit bureaus
  // Anti-money laundering: anyone who serves customers can raise a suspicion; only compliance sees the reports.
  'aml.raise': ['ADMIN', 'BRANCH_MANAGER', 'LOAN_OFFICER', 'CASHIER', 'ACCOUNTANT', 'COMPLIANCE_OFFICER', 'COLLECTIONS_OFFICER'],
  'compliance.view': ['ADMIN', 'AUDITOR', 'MANAGING_DIRECTOR', 'COMPLIANCE_OFFICER', 'RISK_MANAGER'],
  'compliance.manage': ['ADMIN', 'COMPLIANCE_OFFICER'], // watchlists, match decisions, suspicious reports, compliance settings
  // Cases register: anyone who serves customers logs a complaint, dispute or data request; managers own and resolve them.
  'cases.record': ['ADMIN', 'BRANCH_MANAGER', 'LOAN_OFFICER', 'CASHIER', 'ACCOUNTANT', 'COMPLIANCE_OFFICER', 'COLLECTIONS_OFFICER'],
  'cases.manage': ['ADMIN', 'BRANCH_MANAGER', 'MANAGING_DIRECTOR', 'COMPLIANCE_OFFICER'],
  // Savings products, fixed deposits, susu, interest and commission runs.
  'savings.products': ['ADMIN'],
  'deposits.manage': ['ADMIN', 'BRANCH_MANAGER', 'CASHIER'],
  'savings.runs': ['ADMIN', 'ACCOUNTANT'],
  // The software vendor's monthly bill: accountants see it, administrators pay it.
  'vendor.billing': ['ADMIN', 'ACCOUNTANT'],
  'vendor.pay': ['ADMIN'],
  'vendor.due': ['ADMIN', 'BRANCH_MANAGER', 'ACCOUNTANT', 'MANAGING_DIRECTOR'], // the amount owed to the vendor this month, on the dashboard
  'susu.collect': ['ADMIN', 'BRANCH_MANAGER', 'LOAN_OFFICER', 'CASHIER'], // daily susu collection by field agents
  // Investments: investors' money placed for a term. Branch staff see their branch; head office sees all.
  'investments.view': ['ADMIN', 'BRANCH_MANAGER', 'CASHIER', 'ACCOUNTANT', 'AUDITOR', 'MANAGING_DIRECTOR', 'REPORTING_OFFICER'],
  'investments.capture': ['ADMIN', 'BRANCH_MANAGER', 'CASHIER'], // register investors, capture investments, request early closing
  'investments.approve': ['ADMIN', 'BRANCH_MANAGER', 'MANAGING_DIRECTOR'], // approve investments and early closings (never their own)
  'investments.pay': ['ADMIN', 'BRANCH_MANAGER', 'CASHIER'], // pay interest and payouts from the due list
  'investments.products': ['ADMIN'], // investment products and the withholding tax rate
};

/**
 * Can this user (or role code) do it? A user carries the permissions of their role (loaded from the database,
 * where roles are edited); a bare role code falls back to the built-in defaults above.
 */
export const can = (who, permission) => {
  if (who && typeof who === 'object') return Array.isArray(who.permissions) ? who.permissions.includes(permission) : (PERMISSIONS[permission] ?? []).includes(who.role);
  return (PERMISSIONS[permission] ?? []).includes(who);
};

/** The built-in permissions of a role code. */
export const defaultPermissions = (role) => Object.keys(PERMISSIONS).filter((p) => PERMISSIONS[p].includes(role));

/** Every permission, grouped and explained for the roles page. Keys must match PERMISSIONS. */
const ALL_PERMISSION_GROUPS = [
  ['Customers', [
    ['business.view', 'See customers, loans and money', 'Customer, loan, collateral and payment records, the dashboard and collections (within the role\'s reach)'],
    ['customers.manage', 'Register and edit customers', 'Add customers, guarantors, photos and documents'],
    ['customers.verify', 'Verify customers (KYC)', 'Ghana Card check, KYC status, risk rating, blacklisting'],
    ['groups.manage', 'Solidarity groups', 'Form groups and add or remove members'],
    ['creditcheck.record', 'Record credit bureau checks', 'With the customer\'s written consent'],
  ]],
  ['Loans', [
    ['loans.apply', 'Apply for loans', 'Capture applications and print the loan documents'],
    ['loans.approve', 'Approve or reject loans', 'Within the role\'s approval limit (Operations settings)'],
    ['loans.disburse', 'Disburse loans', 'Pay out approved loans by cash, cheque, transfer, MoMo or collateral'],
    ['loans.modify', 'Restructure, top up, settle early, request waivers', ''],
    ['waivers.approve', 'Approve waivers', 'Of penalties, charges or interest'],
    ['loans.writeoff', 'Write off loans', 'Also applies held collateral first'],
    ['loans.correct', 'Correct disbursement dates', 'Rebuilds the schedule and penalties from the right date'],
    ['collateral.manage', 'Record collateral', 'Vehicles, land documents, equipment'],
    ['collateral.release', 'Release collateral', 'Or mark it sold to recover a debt'],
  ]],
  ['Cash and collections', [
    ['repayments.post', 'Post repayments', 'Also the offline field app; and ask to reverse a payment, with the reason'],
    ['repayments.reverse', 'Reverse repayments', 'With a reason'],
    ['refunds.manage', 'Refund overpayments', 'Pay back money received beyond what was owed, or move it to collateral'],
    ['collections.account', 'Take officers\' daily accounts', 'Check the money a loan officer hands over against what was recorded'],
    ['cheques.clear', 'Clear cheques', ''],
    ['cheques.cancel', 'Cancel cheques', ''],
    ['transactions.backdate', 'Backdate transactions', 'Record anything more than 3 days in the past'],
    ['followup.log', 'Log arrears follow-up', 'Calls, visits, promises to pay'],
    ['followup.assign', 'Assign recovery officers', ''],
    ['momo.use', 'MTN MoMo requests and payouts', ''],
    ['sms.manage', 'Customer text messages', 'Outbox and manual messages'],
    ['sms.broadcast', 'Broadcast text messages', 'One message to many customers and staff at once'],
  ]],
  ['Collateral', [
    ['accounts.manage', FEATURES.susu ? 'Open collateral and susu accounts' : 'Open collateral accounts', ''],
    ['savings.transact', 'Collateral payments and refunds', ''],
    FEATURES.susu && ['susu.collect', 'Susu collection', 'Daily collection sheet'],
    ['deposits.manage', FEATURES.fixedDeposits ? 'Fixed deposits' : 'Fixed deposits (pay out only)', FEATURES.fixedDeposits ? 'Open, pay out, break early' : 'Pay out or break the fixed deposits still running; no new ones'],
    ['savings.runs', FEATURES.susu ? 'Collateral interest and susu commission runs' : 'Collateral interest runs', ''],
    ['savings.products', 'Collateral products', ''],
  ]],
  ['Funding', [
    ['investments.view', 'View funders and facilities', 'Within the role\'s reach'],
    ['investments.capture', 'Register funders and capture facilities', 'Also asks for early closing'],
    ['investments.approve', 'Approve facilities and early closings', 'Never one they captured or asked for'],
    ['investments.pay', 'Pay interest to funders and payouts', 'From the payouts due list'],
    ['investments.products', 'Funding products', 'Terms, rates, early-closing rate, withholding tax'],
  ]],
  ['Accounting and finance', [
    ['accounting.view', 'View the books', 'Ledgers, trial balance, financial reports (own branch unless company-wide)'],
    ['accounting.post', 'Post vouchers and journals', ''],
    ['accounting.approve', 'Approve vouchers and cash counts', 'Never their own'],
    ['accounting.cashcount', 'Count cash', ''],
    ['expenses.record', 'Record expenses', 'Branch staff pay from their own branch\'s cash; above the voucher limit, someone else approves'],
    ['accounting.manage', 'Chart of accounts, opening balances, period close', ''],
    ['accounting.reopen', 'Re-open a closed period', ''],
    ['payroll.view', 'View payroll', 'Confidential: includes each employee\'s pay and bank details'],
    ['payroll.manage', 'Run payroll', 'Salaries, allowances and deductions; monthly runs'],
    ['commission.manage', 'Officer commission', ''],
    ['vendor.billing', 'See the software vendor bill', ''],
    ['vendor.pay', 'Pay the software vendor', ''],
    ['vendor.due', 'See what is owed to the software vendor this month', 'On the dashboard'],
  ]],
  ['Reports and oversight', [
    ['reports.view', 'Reports and dashboards', 'Within the role\'s reach'],
    ['performance.view', 'Staff performance', ''],
    ['insights.ask', 'Ask the AI assistant', ''],
    ['audit.view', 'Audit log', ''],
  ]],
  ['Compliance', [
    ['aml.raise', 'Report a suspicion', 'Only compliance sees the reports'],
    ['compliance.view', 'View compliance', 'Name matches, suspicious reports, cash transaction report'],
    ['compliance.manage', 'Manage compliance', 'Watchlists, match decisions, compliance settings'],
    ['bureau.report', 'Credit bureau data file', ''],
    ['cases.record', 'Log complaints and requests', 'Complaints, bureau disputes, data protection requests, data breaches'],
    ['cases.manage', 'Handle complaints and requests', 'Assign, resolve and close cases; the monthly report'],
  ]],
  ['Administration', [
    ['employees.view', 'View employees', 'The staff register: names, jobs, branches, status. Pay is shown only with View payroll'],
    ['employees.manage', 'Manage employees', 'Capture staff and end their employment, which decides who may use the app'],
    ['users.manage', 'Users', 'Create staff accounts, reset passwords and two-step sign-in'],
    ['roles.manage', 'Roles', 'Create roles and change their responsibilities'],
    ['branches.manage', 'Branches', ''],
    ['company.manage', 'Company settings', 'Fees, logo, contact details'],
    ['bankaccounts.manage', 'Company bank accounts', ''],
    ['products.manage', 'Credit products', ''],
    ['calendar.manage', 'Calendar and holidays', ''],
    ['ops.settings', 'Operations settings', 'Messages, approval limits, settlement, commission'],
    ['eod.run', 'Run end of day', ''],
    ['backups.manage', 'Backups', 'See backup status and start a backup'],
    ['sikaba.history', 'Sikaba chat history', 'Read every conversation staff have had with Sikaba'],
    ['data.import', 'Data import', 'Bring data over from an old system'],
  ]],
];
/** The permissions the role editor offers, grouped (those of a part that is switched off are left out). */
export const PERMISSION_GROUPS = ALL_PERMISSION_GROUPS.map(([group, list]) => [group, list.filter(Boolean)]);

/** Running the system: the permissions that carry no business duty (the IT administrator's). */
export const SYSTEM_ONLY_PERMISSIONS = ['users.manage', 'roles.manage', 'branches.manage', 'calendar.manage', 'company.manage', 'eod.run', 'backups.manage', 'audit.view'];
/** A new role with any business duty also sees the business's records (business.view). */
export const withBusinessView = (permissions) => (permissions.some((p) => p !== 'business.view' && !SYSTEM_ONLY_PERMISSIONS.includes(p)) && !permissions.includes('business.view') ? [...permissions, 'business.view'] : permissions);

/** Permissions a role must keep so nobody can lock the company out of user and role management. */
export const ADMIN_LOCKED_PERMISSIONS = ['users.manage', 'roles.manage'];
