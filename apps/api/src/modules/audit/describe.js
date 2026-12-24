/**
 * The audit log in plain words: each entry becomes a sentence ("Ama Mensah (Cashier) took a repayment of GH₵360.00
 * on loan LN0000048 for Kofi Kukubor"), an activity group, the record it concerns (with a link where the app has a
 * page for it) and its details as labelled lines. Nothing here changes what is stored: the log stays as recorded.
 */
import { Op } from 'sequelize';
import { displayDate } from '@mc/shared';
import {
  Account, Branch, CreditProduct, Customer, Employee, Group, GroupLoan, Investment, Investor, Journal, Loan, Role, Supplier, User,
} from '../../models/index.js';

/** Activity groups, in the order the filter lists them. */
export const CATEGORIES = [
  ['signin', 'Sign-in and security'],
  ['customers', 'Customers'],
  ['loans', 'Loans'],
  ['money', 'Repayments and cash'],
  ['collateral', 'Collateral'],
  ['funding', 'Funding'],
  ['accounting', 'Accounting'],
  ['staff', 'Staff and payroll'],
  ['compliance', 'Compliance'],
  ['messages', 'Text messages'],
  ['setup', 'Settings and set-up'],
  ['reports', 'Reports and exports'],
  ['system', 'System'],
];

/*
 * Each activity: [group, what was done]. The phrase follows the person's name. {record} is the record it concerns
 * ("loan LN0000048 for Kofi Kukubor"); {key} is a detail, formatted (money, dates, names). A part in [ ] is left out
 * when a detail inside it is missing.
 */
const A = {
  // Sign-in and security
  'auth.login': ['signin', 'signed in'],
  'auth.logout': ['signin', 'signed out'],
  'auth.logout_all': ['signin', 'signed out on every device'],
  'auth.session_end': ['signin', 'was signed out[ ({reason})]'],
  'auth.login_failed': ['signin', 'failed to sign in[ as {username}][ ({reason})]'],
  'auth.login_blocked': ['signin', 'was stopped from signing in[ ({reason})]'],
  'auth.account_locked': ['signin', 'was locked out after too many wrong attempts'],
  'auth.code_failed': ['signin', 'entered a wrong two-step sign-in code'],
  'auth.change_password': ['signin', 'changed their password'],
  'auth.password_ok': ['signin', 'confirmed their password'],
  'auth.mfa_enabled': ['signin', 'turned on two-step sign-in'],
  'auth.mfa_disabled': ['signin', 'turned off two-step sign-in'],
  'auth.mfa_recovery_codes': ['signin', 'made new two-step recovery codes'],
  'user.create': ['staff', 'added the user {record}[ as {role}]'],
  'user.update': ['staff', 'changed the user {record}'],
  'user.unlock': ['signin', 'unlocked the user {record}'],
  'user.reset_two_step': ['signin', 'reset two-step sign-in for {record}'],
  'user.sessions_end': ['signin', 'signed {record} out of every device'],
  'access.review': ['signin', 'reviewed the access of {record}'],
  'role.create': ['setup', 'created the role {record}'],
  'role.update': ['setup', 'changed what the role {record} may do'],
  'role.delete': ['setup', 'removed the role {record}'],

  // Customers
  'customer.create': ['customers', 'registered the customer {record}'],
  'customer.update': ['customers', 'changed the details of {record}'],
  'customer.assign_officer': ['customers', 'moved [{customers} ]customers to the loan officer {officer}'],
  'customer.document_upload': ['customers', 'uploaded [a {docType} ]document for {record}'],
  'customer.credit_check': ['customers', 'recorded a credit bureau check for {record}'],
  'customer.id_verify': ['customers', 'checked the Ghana Card of {record}'],
  'customer.kyc_review': ['customers', 'reviewed the identity checks (KYC) of {record}'],
  'customer.kyc_bulk_verify': ['customers', 'marked the identity checks (KYC) of several customers as verified'],
  'customer.edd_approve': ['compliance', 'approved enhanced checks for the high-risk customer {record}'],
  'customer.anonymise': ['compliance', 'removed the personal details of {record}'],
  'customer.consent': ['customers', 'recorded the consent of {record}'],
  'customer.consent_withdraw': ['customers', 'recorded that {record} withdrew consent'],
  'customer.sms_off': ['messages', 'stopped text messages to {record}'],
  'customer.sms_on': ['messages', 'turned text messages back on for {record}'],
  'guarantor.create': ['customers', 'added a guarantor for {record}'],
  'group.create': ['customers', 'created the group {record}'],
  'group.update': ['customers', 'changed the group {record}'],
  'group.member_add': ['customers', 'added a member to the group {record}'],
  'group.member_remove': ['customers', 'removed a member from the group {record}'],
  'group.member_role': ['customers', 'changed a member\'s role in the group {record}'],

  // Loans
  'loan.apply': ['loans', 'applied for {record}[ of {principal}]'],
  'loan.recommend': ['loans', 'gave a recommendation on {record}'],
  'loan.approve_first': ['loans', 'gave the first of two approvals for {record}'],
  'loan.approve': ['loans', 'approved {record}'],
  'loan.reject': ['loans', 'turned down {record}'],
  'loan.disburse': ['loans', 'paid out {record}[: {net} by {method}]'],
  'loan.upfront_paid': ['money', 'took the fees and collateral for {record}[ (receipt {receiptNo})]'],
  'loan.terms_accept': ['loans', 'recorded that the customer accepted the terms of {record}'],
  'loan.document_issue': ['loans', 'printed the [{docType} ]document for {record}'],
  'loan.correct': ['loans', 'corrected how {record} was booked'],
  'loan.restructure': ['loans', 'restructured {record}[ into {newLoan}]'],
  'loan.settle_early': ['money', 'settled {record} early'],
  'loan.write_off': ['loans', 'wrote off {record}'],
  'loan.recovery': ['money', 'recorded money recovered on the written-off {record}'],
  'loan.prior_payment_reverse': ['money', 'reversed a payment from the old system on {record}'],
  'loans.recalc_flat_instalments': ['loans', 'gave older flat loans equal instalments'],
  'migration.rate_fix': ['loans', 'fixed the imported interest rate of {record}'],
  'waiver.request': ['loans', 'asked for a waiver on {record}[ of {amount}]'],
  'waiver.approve': ['loans', 'approved a waiver on {record}[ of {amount}]'],
  'waiver.reject': ['loans', 'turned down a waiver on {record}'],
  'followup.log': ['loans', 'logged a follow-up on {record}'],
  'followup.assign': ['loans', 'gave {record} to a recovery officer'],
  'cheque.clear': ['money', 'marked the payout cheque for {record} as cleared'],
  'cheque.cancel': ['money', 'cancelled the payout cheque for {record}'],
  'cheque.reissue': ['money', 'reissued the payout cheque for {record}'],
  'group_loan.apply': ['loans', 'applied for {record}[ of {principal}][ for {members} members]'],
  'group_loan.approve_first': ['loans', 'gave the first of two approvals for {record}'],
  'group_loan.approve': ['loans', 'approved {record}'],
  'group_loan.reject': ['loans', 'turned down {record}'],
  'group_loan.disburse': ['loans', 'paid out {record}'],
  'group_loan.upfront_paid': ['money', 'took the fees and collateral for {record}'],
  'product.create': ['setup', 'created the loan product {record}'],
  'product.update': ['setup', 'changed the loan product {record}'],
  'product.version': ['setup', 'changed the terms of the loan product {record}'],
  'product.schedule_change': ['setup', 'scheduled a change to the loan product {record}[ from {effectiveFrom}]'],
  'product.cancel_change': ['setup', 'cancelled a scheduled change to the loan product {record}'],

  // Repayments and cash
  'repayment.post': ['money', 'took a repayment of {amount} on {record}[ (receipt {receiptNo})]'],
  'repayment.reverse': ['money', 'reversed a repayment on {record}[ (receipt {receiptNo})][, with the extra held for the customer ({overpaymentNo})]'],
  'group_repayment.post': ['money', 'took a group repayment[ of {amount}] on {record}'],
  'group_repayment.reverse': ['money', 'reversed a group repayment on {record}'],
  'field.sync': ['money', 'sent [{items} ]item(s) recorded offline in the Field app'],
  'momo.collect': ['money', 'sent a mobile money payment request[ of {amount}] for {record}'],
  'momo.payout': ['money', 'paid out {record} by mobile money[: {amount}]'],
  'overpayment.hold': ['money', 'held an overpayment'],
  'overpayment.refund': ['money', 'refunded an overpayment[ of {amount}]'],
  'overpayment.reverse': ['money', 'reversed an overpayment[ of {amount}] with the payment it came with'],
  'overpayment.to_savings': ['money', 'moved an overpayment to the customer\'s collateral account'],
  'collection_account.take': ['money', 'took the daily account of {officer}[ for {date}]: [{status}]'],
  'collection_account.change': ['money', 'changed the daily account of {officer}[ for {date}]: [{status}]'],
  'shortage.recover': ['money', 'recorded a collection shortage paid back'],
  'shortage.from_pay': ['money', 'set a collection shortage to be taken from pay'],
  'shortage.waive': ['money', 'wrote off a collection shortage'],
  'overage.refund': ['money', 'refunded a collection overage'],
  'overage.keep_request': ['money', 'asked to keep a collection overage as income'],
  'overage.keep': ['money', 'approved keeping a collection overage as income'],
  'overage.keep_reject': ['money', 'turned down keeping a collection overage as income'],
  'cash_count.create': ['money', 'counted the cash[: {counted} against {expected} expected]'],
  'cash_count.approve': ['money', 'approved a cash count'],
  'cash_count.reject': ['money', 'rejected a cash count'],
  'susu.collect': ['money', 'took a susu contribution on {record}'],

  // Collateral
  'account.open': ['collateral', 'opened the account {record}'],
  'account.deposit': ['collateral', 'took a collateral payment of {amount} on {record}'],
  'account.withdraw': ['collateral', 'refunded {amount} of collateral from {record}'],
  'loan.collateral_added': ['collateral', 'took collateral of {amount} for {record}[ (receipt {receiptNo})]'],
  'loan.collateral_moved': ['collateral', 'moved collateral for {record}'],
  'loan.collateral_reversed': ['collateral', 'reversed a collateral payment[ of {amount}] for {record}'],
  'collateral.add': ['collateral', 'recorded a pledged item[ ({type})]'],
  'collateral.release': ['collateral', 'released a pledged item'],
  'collateral.sell': ['collateral', 'marked a pledged item as sold'],
  'fixed_deposit.open': ['collateral', 'opened a fixed deposit'],
  'fixed_deposit.close': ['collateral', 'closed a fixed deposit'],
  'savings.interest_run': ['collateral', 'paid interest on collateral accounts'],
  'savings_product.create': ['setup', 'created the collateral product {name}'],
  'savings_product.update': ['setup', 'changed the collateral product {name}'],

  // Funding
  'investor.create': ['funding', 'registered the funder {record}'],
  'investor.update': ['funding', 'changed the funder {record}'],
  'investment.capture': ['funding', 'captured the facility {record}[ of {amount}]'],
  'investment.approve': ['funding', 'approved the facility {record}'],
  'investment.reject': ['funding', 'turned down the facility {record}'],
  'investment.pay': ['funding', 'paid [{kind} ]to the funder on {record}[: {net}]'],
  'investment.early_close_request': ['funding', 'asked to close the facility {record} early'],
  'investment.early_close': ['funding', 'closed the facility {record} early'],
  'investment.early_close_decline': ['funding', 'turned down closing the facility {record} early'],
  'investment.instruction_change_request': ['funding', 'asked to change what happens at maturity on {record}'],
  'investment.instruction_change': ['funding', 'approved a change to what happens at maturity on {record}'],
  'investment.instruction_change_decline': ['funding', 'turned down a change to what happens at maturity on {record}'],
  'investment_product.create': ['setup', 'created the funding product {name}'],
  'investment_product.update': ['setup', 'changed the funding product {name}'],
  'investment_settings.update': ['setup', 'changed the funding settings'],

  // Accounting
  'journal.create': ['accounting', 'entered the journal {record}'],
  'journal.approve': ['accounting', 'approved the journal {record}'],
  'journal.reject': ['accounting', 'rejected the journal {record}'],
  'journal.reverse': ['accounting', 'reversed the journal {record}'],
  'journal.attachment': ['accounting', 'attached a document to {record}'],
  'voucher.payment': ['accounting', 'entered a payment voucher {record}[ of {total}]'],
  'voucher.receipt': ['accounting', 'entered a receipt voucher {record}[ of {total}]'],
  'voucher.transfer': ['accounting', 'entered a transfer {record}[ of {total}]'],
  'voucher.journal': ['accounting', 'entered a journal voucher {record}[ of {total}]'],
  'expense.receipt': ['accounting', 'attached a receipt to {record}'],
  'expense_category.create': ['setup', 'added the expense type {name}'],
  'expense_category.update': ['setup', 'changed an expense type'],
  'gl_account.create': ['setup', 'added the ledger account {name}'],
  'gl_account.update': ['setup', 'changed a ledger account'],
  'bank.statement_import': ['accounting', 'imported a bank statement'],
  'bank.match': ['accounting', 'matched a bank statement line'],
  'bank.unmatch': ['accounting', 'unmatched a bank statement line'],
  'bank.auto_match': ['accounting', 'matched bank statement lines automatically'],
  'bank.record_item': ['accounting', 'recorded a bank statement item in the books'],
  'books.open': ['accounting', 'entered the opening balances'],
  'books.provision': ['accounting', 'booked the loan loss provision'],
  'books.close': ['accounting', 'closed the books[ through {through}]'],
  'books.reopen': ['accounting', 'reopened the books[ from {through}]'],
  'books.year_end': ['accounting', 'closed the financial year'],
  'books.settings': ['setup', 'changed the accounting settings'],
  'ledger.export': ['reports', 'exported the ledger[ from {from} to {to}]'],
  'asset.create': ['accounting', 'added the fixed asset {assetNo}[ costing {cost}]'],
  'asset.depreciate': ['accounting', 'booked depreciation[ through {through}][: {total}]'],
  'asset.dispose': ['accounting', 'disposed of a fixed asset'],
  'budget.create': ['accounting', 'created the budget {name}'],
  'budget.update': ['accounting', 'changed a budget'],
  'budget.approve': ['accounting', 'approved a budget'],
  'bill.create': ['accounting', 'entered the supplier bill {billNo}[ of {total}]'],
  'bill.approve': ['accounting', 'approved a supplier bill'],
  'bill.reject': ['accounting', 'rejected a supplier bill'],
  'bill.void': ['accounting', 'voided a supplier bill'],
  'supplier.create': ['accounting', 'added the supplier {record}'],
  'supplier.update': ['accounting', 'changed the supplier {record}'],
  'supplier.pay': ['accounting', 'paid a supplier[ {amount}]'],
  'bank_account.create': ['setup', 'added the bank account[ {accountName} at {bankName}]'],
  'bank_account.update': ['setup', 'changed a company bank account'],
  'vendor.year_requested': ['accounting', 'asked for the yearly SikaDesk plan[ ({amount})]'],
  'vendor.year_cancelled': ['accounting', 'cancelled the yearly SikaDesk plan request'],
  'vendor.payment_started': ['accounting', 'started paying the SikaDesk bill[ {invoiceNo}][ ({amount})] through Paystack'],
  'vendor.bill_paid': ['accounting', 'paid the SikaDesk bill[ {invoiceNo}][ ({amount})]'],
  'vendor.payment_duplicate': ['accounting', 'was flagged: the SikaDesk bill[ {invoiceNo}] was paid twice'],

  // Staff and payroll
  'employee.create': ['staff', 'added the employee {record}'],
  'employee.update': ['staff', 'changed the employee {record}'],
  'payroll.create': ['staff', 'prepared the payroll[ for {period}]'],
  'payroll.approve': ['staff', 'approved the payroll[ for {period}][: {net} net]'],
  'payroll.pay': ['staff', 'paid the payroll[: {net} net]'],
  'payroll.discard': ['staff', 'discarded a payroll draft'],
  'commission.create': ['staff', 'worked out officer commission[ for {period}]'],
  'commission.approve': ['staff', 'approved officer commission'],
  'commission.discard': ['staff', 'discarded an officer commission draft'],

  // Compliance
  'compliance.match_review': ['compliance', 'decided a watchlist name match for {record}'],
  'compliance.str_raise': ['compliance', 'raised a suspicious transaction report'],
  'compliance.str_decide': ['compliance', 'decided a suspicious transaction report'],
  'compliance.watchlist_upload': ['compliance', 'uploaded a watchlist'],
  'compliance.watchlist_remove': ['compliance', 'removed a watchlist'],
  'compliance.settings': ['setup', 'changed the compliance settings'],
  'monitoring.review': ['compliance', 'reviewed a monitoring alert'],
  'case.open': ['compliance', 'opened a complaint or case'],
  'case.update': ['compliance', 'updated a complaint or case'],
  'case.resolve': ['compliance', 'resolved a complaint or case'],
  'case.close': ['compliance', 'closed a complaint or case'],
  'case.reopen': ['compliance', 'reopened a complaint or case'],
  'bureau.submit': ['compliance', 'sent the credit bureau file'],
  'bureau.acknowledge': ['compliance', 'recorded the credit bureau\'s answer'],
  'request.create': ['loans', 'asked for approval[: {summary}]'],
  'request.approve': ['loans', 'approved a request[: {summary}]'],
  'request.reject': ['loans', 'turned down a request[: {summary}]'],
  'request.cancel': ['loans', 'cancelled their request[: {summary}]'],

  // Text messages
  'sms.send': ['messages', 'texted {record}'],
  'sms.broadcast': ['messages', 'sent a broadcast text[ to {total} people]'],
  'sms.release': ['messages', 'sent reminders that were waiting for review'],
  'sms.remove': ['messages', 'removed reminders that were waiting for review'],
  'sms.test': ['messages', 'sent a test text'],

  // Settings and set-up
  'company.update': ['setup', 'changed the company details'],
  'company.logo_upload': ['setup', 'uploaded the company logo'],
  'company.logo_remove': ['setup', 'removed the company logo'],
  'settings.update': ['setup', 'changed the company settings'],
  'ops.settings': ['setup', 'changed the operations settings'],
  'finance.settings': ['setup', 'changed the tax and payroll settings'],
  'branch.create': ['setup', 'added the branch {record}'],
  'branch.update': ['setup', 'changed the branch {record}'],
  'holiday.create': ['setup', 'added the holiday[ {name}][ on {date}]'],
  'holiday.update': ['setup', 'changed a holiday'],
  'holiday.delete': ['setup', 'removed a holiday'],
  'import.customers': ['setup', 'imported[ {rows}] customers from the old system'],
  'import.savings': ['setup', 'imported[ {rows}] collateral balances from the old system'],
  'import.loans': ['setup', 'imported[ {rows}] loans from the old system'],
  'import.payments': ['setup', 'imported[ {rows}] payments from the old system'],

  // Reports, exports and system
  'report.view': ['reports', 'looked at the report {title}'],
  'report.export': ['reports', 'downloaded {title}[ as {format}]'],
  'audit.export': ['reports', 'downloaded the audit log[ from {from} to {to}]'],
  'audit.verify': ['system', 'checked that the audit log has not been tampered with'],
  'insights.ask': ['reports', 'asked Ask SikaDesk a question'],
  'sikaba.ask': ['reports', 'asked Sikaba a question'],
  'sikaba.history_view': ['reports', 'read a Sikaba conversation'],
  'eod.run': ['system', 'ran the end of day[ for {date}]'],
  'backup.request': ['system', 'asked for a backup'],
  'backup.restore_test': ['system', 'recorded a backup restore test'],
};

const PREFIX_CATEGORY = { auth: 'signin', user: 'staff', customer: 'customers', loan: 'loans', group: 'customers', group_loan: 'loans', repayment: 'money', account: 'collateral', investment: 'funding', investor: 'funding', journal: 'accounting', voucher: 'accounting', payroll: 'staff', compliance: 'compliance', sms: 'messages', report: 'reports', import: 'setup' };

/** The activity codes in a group, for the filter. */
export function actionsIn(category) {
  return Object.entries(A).filter(([, [c]]) => c === category).map(([k]) => k);
}

// --- Formatting details ---------------------------------------------------------------------------------

const LABELS = {
  amount: 'Amount', principal: 'Amount lent', net: 'Net amount', total: 'Total', receiptNo: 'Receipt', method: 'Paid by', reference: 'Reference', reason: 'Reason', notes: 'Notes', note: 'Note',
  loanNo: 'Loan', customerNo: 'Customer number', registrationFee: 'Registration fee', supportFee: 'Software support fee', collateral: 'Collateral', heldNow: 'Collateral held now',
  disbursementDate: 'Paid out on', paymentDate: 'Payment date', date: 'Date', from: 'From', to: 'To', through: 'Through', period: 'Period', status: 'Result',
  recorded: 'Recorded in SikaDesk', declared: 'Handed over', difference: 'Difference', expected: 'Expected', counted: 'Counted', officer: 'Loan officer', customers: 'Customers',
  alreadyAssigned: 'Already with that officer', loansMoved: 'Loans moved', newLoan: 'New loan', carried: 'Carried over', investmentNo: 'Facility', investor: 'Funder number', ratePct: 'Interest rate (%)',
  termMonths: 'Term (months)', payoutFrequency: 'Interest paid', fundedBy: 'Received by', adviceNo: 'Payment advice', kind: 'Kind', docType: 'Document', username: 'Username tried', attempts: 'Wrong attempts',
  role: 'Role', email: 'Email', phone: 'Phone', name: 'Name', active: 'Active', branchId: 'Branch', officerId: 'Loan officer', journalNo: 'Journal', billNo: 'Bill', invoiceNo: 'Invoice', penalty: 'Late charge',
  charge: 'Paystack charge', billAmount: 'Bill', momoReference: 'Mobile money reference', items: 'Items sent', failed: 'Items not saved', rows: 'Rows', format: 'Format', title: 'Report', path: 'Page',
  added: 'Responsibilities added', removed: 'Responsibilities removed', scope: 'Reach', code: 'Code', members: 'Members', groupLoanNo: 'Group loan', groupNo: 'Group number', minPrincipal: 'Smallest loan',
  maxPrincipal: 'Largest loan', collateralPct: 'Collateral (% of the loan)', interestMethod: 'Interest method', rateBasis: 'Rate charged', frequencies: 'Repayment frequencies', minInstalments: 'Fewest instalments',
  maxInstalments: 'Most instalments', graceDays: 'Grace period', totals: 'Split', PRINCIPAL: 'Principal', INTEREST: 'Interest', CHARGES: 'Charges', PENALTY: 'Penalty', withholding: 'Tax withheld',
  cost: 'Cost', assetNo: 'Asset', summary: 'Request', effectiveFrom: 'From', versionNo: 'Version', staffNo: 'Staff number', fields: 'Fields changed', audience: 'Sent to', optedOut: 'Left out (opted out)',
  noPhone: 'Left out (no phone)', duplicate: 'Left out (same number twice)', staff: 'Staff', length: 'Characters', ok: 'Intact', entries: 'Entries', accepted: 'Accepted', error: 'Error',
  registration: 'Registration fee', firstName: 'First name', lastName: 'Last name', otherNames: 'Other names', idNumber: 'ID number', idType: 'ID type', address: 'Address', city: 'Town', gender: 'Gender',
  dateOfBirth: 'Date of birth', altPhone: 'Other phone', occupation: 'Occupation', monthlyIncome: 'Monthly income', monthlyExpenses: 'Monthly expenses', bankName: 'Bank', bankBranch: 'Bank branch',
  accountName: 'Account name', accountNumber: 'Account number', companyName: 'Company name', acceptedDate: 'Accepted on', witnessName: 'Witness', kinds: 'Consent given for', previous: 'Before',
  fieldApp: 'Field app', askSikaDesk: 'Ask SikaDesk', sikaba: 'Sikaba', enabled: 'Switched on',
  monthlyFee: 'Monthly fee', band: 'Price band', type: 'Type', terms: 'Terms', minAmount: 'Smallest amount', maxAmount: 'Largest amount', earlyRatePct: 'Early-closing rate (%)', payoutOptions: 'Interest paid',
};
/** Details kept for IT and auditors only: ids and fingerprints that mean nothing to a reader. */
const HIDDEN = /^(?!branchId$|officerId$)(\w*Ids?|path|sha256|.*Sha256|documentId|.*DocId|signedDocumentId|waiverId|guarantorId|customerIds|customerId|employeeId|userId|savingsProductId|referenceId|hash|query|loanId|groupId|productId|fromOfficers|permissions|sessionsRevoked|passwordChanged)$/;
const MONEY = /^(amount|principal|net|total|collateral|registrationFee|supportFee|recorded|declared|difference|expected|counted|cost|minPrincipal|maxPrincipal|billAmount|penalty|charge|monthlyFee|withholding|heldNow|balancing|minAmount|maxAmount|minBalance|carried|writeOffAmount|basicSalary|allowances|deductions|monthlyIncome|monthlyExpenses|registration|PRINCIPAL|INTEREST|CHARGES|PENALTY)$|(Amount|Fee|Total)$/;
/** Activities whose "total" is a count of people or items, not money. */
const COUNTS = { 'sms.broadcast': ['total'] };
const ENUM_WORDS = { PDF: 'PDF', XLSX: 'Excel', CSV: 'CSV', GHS: 'GHS', SMS: 'SMS', MOBILE_MONEY: 'mobile money', BANK_TRANSFER: 'bank transfer', MATURITY: 'at maturity', ROLLOVER_ALL: 'roll over everything', PAYOUT: 'pay out', SCREEN: 'on screen', PER_LOAN: 'for the whole loan', PER_MONTH: 'a month', PER_YEAR: 'a year', PER_PERIOD: 'per instalment', FLAT: 'flat', AGREED: 'agreed', SHORT: 'short', OVER: 'over', METHOD: 'wrong method split', COMPANY: 'whole company', BRANCH: 'their branch', PORTFOLIO: 'their own customers' };

const ghs = (minor) => `GH₵${(Number(minor) / 100).toLocaleString('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/** Labels that read differently for some activities. */
const LABELS_FOR = { 'loan.terms_accept': { method: 'How accepted', by: 'Recorded by' }, 'customer.consent': { method: 'How given' } };
const humanKey = (k, ctx) => LABELS_FOR[ctx?.action]?.[k] ?? LABELS[k] ?? k.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
const humanEnum = (v) => ENUM_WORDS[v] ?? v.replace(/_/g, ' ').toLowerCase();

function fmt(key, v, ctx) {
  if (v == null || v === '') return '';
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (typeof v === 'number') {
    if (MONEY.test(key) && !(COUNTS[ctx.action] ?? []).includes(key)) return ghs(v);
    if (key === 'branchId') return ctx.names.branch.get(v) ?? `#${v}`;
    if (key === 'officerId') return ctx.names.user.get(v) ?? `#${v}`;
    return v.toLocaleString('en-GH');
  }
  if (typeof v === 'string') {
    if (v.includes(' → ')) return v.split(' → ').map((x) => fmt(key, x.trim(), ctx)).join(' → ');
    if ((key === 'format' && /^(pdf|xlsx|csv)$/i.test(v)) || key === 'currency') return v.toUpperCase() === 'XLSX' ? 'Excel' : v.toUpperCase();
    if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return displayDate(v);
    if (/^\d{4}-\d{2}-\d{2}T/.test(v)) return `${displayDate(v.slice(0, 10))} ${v.slice(11, 16)}`;
    if (key === 'role' && ctx.names.role.has(v)) return ctx.names.role.get(v);
    if (/^[A-Z][A-Z0-9_]+$/.test(v) && !/\d{3}/.test(v)) return humanEnum(v);
    if (MONEY.test(key) && /^-?\d+$/.test(v)) return ghs(v);
    return v;
  }
  if (Array.isArray(v)) {
    if (!v.length) return 'none';
    if (v.every((x) => x && typeof x === 'object' && 'months' in x)) return v.map((t) => `${t.months} months at ${t.ratePct}%`).join(', ');
    if (v.every((x) => typeof x !== 'object')) return v.map((x) => (typeof x === 'string' ? (key === 'fields' ? humanKey(x) : fmt(key, x, ctx)) : x)).join(', ');
    return `${v.length} item${v.length === 1 ? '' : 's'}`;
  }
  if (typeof v === 'object') return Object.entries(v).filter(([k, x]) => !HIDDEN.test(k) && x != null && x !== '').map(([k, x]) => `${humanKey(k, ctx)} ${fmt(k, x, ctx)}`).join(', ');
  return String(v);
}

/** The details as [label, value] lines, without the technical ones. */
function detailLines(details, ctx) {
  if (!details || typeof details !== 'object') return [];
  const out = [];
  for (const [k, v] of Object.entries(details)) {
    if (HIDDEN.test(k) || v == null || v === '') continue;
    if (k === 'changes' && typeof v === 'object') {
      for (const [f, c] of Object.entries(v)) out.push([humanKey(f, ctx), `${fmt(f, c?.from, ctx) || '—'} → ${fmt(f, c?.to, ctx) || '—'}`]);
      continue;
    }
    if (k === 'was' && typeof v === 'object') { out.push(['Before', fmt(k, v, ctx)]); continue; }
    const value = fmt(k, v, ctx);
    if (value) out.push([humanKey(k, ctx), value]);
  }
  return out;
}

// --- Records -----------------------------------------------------------------------------------------------

const TYPE_WORDS = { CreditProduct: 'loan product', CompanyBankAccount: 'bank account', GlAccount: 'ledger account', EodRun: 'end of day', ApprovalRequest: 'request', MonitoringAlert: 'monitoring alert', BureauSubmission: 'credit bureau file', SuspiciousReport: 'suspicious report', WatchlistEntry: 'watchlist', OfficerShortage: 'collection shortage', OfficerOverage: 'collection overage', CollectionAccount: 'daily account', VendorInvoice: 'SikaDesk bill', PayrollRun: 'payroll', CommissionRun: 'commission', SavingsRun: 'collateral interest run', SmsMessage: 'text message', AiConversation: 'question', FixedAsset: 'fixed asset', SupplierPayment: 'supplier payment', BankStatementLine: 'bank statement line', UserSession: 'session', RestoreTest: 'restore test', AuditLog: 'audit log' };
const typeWord = (t) => TYPE_WORDS[t] ?? (t ?? '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
const fullName = (p) => [p?.firstName, p?.lastName].filter(Boolean).join(' ');
const idsOf = (rows, type) => [...new Set(rows.filter((r) => r.entityType === type && r.entityId != null && /^\d+$/.test(String(r.entityId))).map((r) => Number(r.entityId)))];

/** Names for the records on a page of entries, looked up once per type: Map type → Map id → { label, link }. */
async function recordNames(rows) {
  const out = new Map();
  const put = (type, list) => out.set(type, new Map(list.map(([id, label, link]) => [String(id), { label, link }])));
  const find = (model, type, opts) => { const ids = idsOf(rows, type); return ids.length ? model.findAll({ where: { id: ids }, ...opts }) : []; };
  const cust = { model: Customer, as: 'customer', attributes: ['id', 'firstName', 'lastName'] };
  put('Loan', (await find(Loan, 'Loan', { attributes: ['id', 'loanNo'], include: [cust] })).map((l) => [l.id, `loan ${l.loanNo}${l.customer ? ` for ${fullName(l.customer)}` : ''}`, `/loans/${l.id}`]));
  put('Customer', (await find(Customer, 'Customer', { attributes: ['id', 'customerNo', 'firstName', 'lastName'] })).map((c) => [c.id, `${fullName(c)} (${c.customerNo})`, `/customers/${c.id}`]));
  put('User', (await find(User, 'User', { attributes: ['id', 'name'] })).map((u) => [u.id, u.name, null]));
  put('Branch', (await find(Branch, 'Branch', { attributes: ['id', 'name'] })).map((b) => [b.id, b.name, null]));
  put('CreditProduct', (await find(CreditProduct, 'CreditProduct', { attributes: ['id', 'name'] })).map((p) => [p.id, p.name, null]));
  put('Group', (await find(Group, 'Group', { attributes: ['id', 'name', 'groupNo'] })).map((g) => [g.id, `${g.name} (${g.groupNo})`, `/groups/${g.id}`]));
  put('GroupLoan', (await find(GroupLoan, 'GroupLoan', { attributes: ['id', 'groupLoanNo'], include: [{ model: Group, as: 'group', attributes: ['name'] }] })).map((g) => [g.id, `group loan ${g.groupLoanNo}${g.group ? ` for ${g.group.name}` : ''}`, `/group-loans/${g.id}`]));
  put('Investment', (await find(Investment, 'Investment', { attributes: ['id', 'investmentNo'], include: [{ model: Investor, as: 'investor', attributes: ['name'] }] })).map((i) => [i.id, `${i.investmentNo}${i.investor ? ` (${i.investor.name})` : ''}`, `/investments/${i.id}`]));
  put('Investor', (await find(Investor, 'Investor', { attributes: ['id', 'name'] })).map((i) => [i.id, i.name, `/investments/investors/${i.id}`]));
  put('Account', (await find(Account, 'Account', { attributes: ['id', 'accountNo', 'customerId'], include: [cust] })).map((a) => [a.id, `${a.accountNo}${a.customer ? ` of ${fullName(a.customer)}` : ''}`, a.customerId ? `/customers/${a.customerId}` : null]));
  put('Journal', (await find(Journal, 'Journal', { attributes: ['id', 'journalNo'] })).map((j) => [j.id, j.journalNo, `/accounting/journals/${j.id}`]));
  put('Employee', (await find(Employee, 'Employee', { attributes: ['id', 'firstName', 'lastName', 'staffNo'] })).map((e) => [e.id, `${fullName(e)} (${e.staffNo})`, null]));
  put('Supplier', (await find(Supplier, 'Supplier', { attributes: ['id', 'name'] })).map((s) => [s.id, s.name, null]));
  put('Role', (await find(Role, 'Role', { attributes: ['id', 'name'] })).map((r) => [r.id, r.name, null]));
  return out;
}

/** Names for ids and codes inside details (branch, officer, role), looked up once for the page. */
async function detailNames(rows) {
  const branchIds = new Set();
  const userIds = new Set();
  for (const r of rows) {
    const d = r.details;
    if (d && typeof d === 'object') {
      if (Number.isInteger(d.branchId)) branchIds.add(d.branchId);
      if (Number.isInteger(d.officerId)) userIds.add(d.officerId);
    }
  }
  const [branches, users, roles] = await Promise.all([
    branchIds.size ? Branch.findAll({ where: { id: [...branchIds] }, attributes: ['id', 'name'] }) : [],
    userIds.size ? User.findAll({ where: { id: [...userIds] }, attributes: ['id', 'name'] }) : [],
    Role.findAll({ attributes: ['code', 'name'] }),
  ]);
  return { branch: new Map(branches.map((b) => [b.id, b.name])), user: new Map(users.map((u) => [u.id, u.name])), role: new Map(roles.map((r) => [r.code, r.name])) };
}

/** Fills a phrase: {record} and {detail} placeholders, dropping [ ] parts whose details are missing. */
function fill(phrase, values) {
  const one = (s) => s.replace(/\{(\w+)\}/g, (_, k) => values[k] ?? '');
  const withOptional = phrase.replace(/\[([^\]]*)\]/g, (_, part) => {
    const keys = [...part.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
    return keys.every((k) => values[k]) ? one(part) : '';
  });
  return one(withOptional).replace(/\s+/g, ' ').replace(/\s+([:.,)])/g, '$1').replace(/:\s*$/, '').trim();
}

/** Reports looked at by their title, not their web address. */
function reportTitle(d, reportTitles) {
  if (d?.title) return `“${d.title}”`;
  const key = String(d?.path ?? '').replace(/^\/?reports\//, '').split(/[/?]/)[0];
  return reportTitles?.[key] ? `“${reportTitles[key]}”` : `“${String(d?.path ?? 'a page').replace(/^\//, '')}”`;
}

/**
 * Adds { summary, category, categoryLabel, record, lines, who } to each entry of a page.
 * `reportTitles` maps report keys to their titles (optional).
 */
export async function describeEntries(rows, { reportTitles } = {}) {
  const plain = rows.map((r) => (r.toJSON ? r.toJSON() : r));
  const [records, names] = await Promise.all([recordNames(plain), detailNames(plain)]);
  const roleOf = (code) => names.role.get(code) ?? (code ? humanEnum(code).replace(/^\w/, (c) => c.toUpperCase()) : null);
  const catLabel = Object.fromEntries(CATEGORIES);
  return plain.map((r) => {
    const d = r.details && typeof r.details === 'object' ? r.details : {};
    const ctx = { action: r.action, names };
    const known = A[r.action];
    const category = known?.[0] ?? PREFIX_CATEGORY[r.action.split('.')[0]] ?? 'system';
    const rec = records.get(r.entityType)?.get(String(r.entityId)) ?? null;
    const recordLabel = rec?.label ?? (d.loanNo ? `loan ${d.loanNo}` : d.customerNo ? `customer ${d.customerNo}` : d.investmentNo ?? d.journalNo ?? d.groupLoanNo ?? d.name ?? (r.entityId != null ? `${typeWord(r.entityType)} #${r.entityId}` : typeWord(r.entityType)));
    const values = { record: recordLabel, title: reportTitle(d, reportTitles) };
    for (const [k, v] of Object.entries(d)) if (!HIDDEN.test(k)) values[k] = fmt(k, v, ctx);
    if (r.action.startsWith('auth.') && d.reason) values.reason = { bad_password: 'wrong password', unknown_user: 'no such username', disabled: 'account switched off', locked: 'account locked', not_employed: 'no longer employed' }[d.reason] ?? humanEnum(String(d.reason));
    const phrase = known?.[1] ?? `did “${r.action.replace(/[._]/g, ' ')}” on {record}`;
    const who = r.user?.name ?? (r.userId ? `User #${r.userId}` : r.action === 'auth.login_failed' ? 'Someone' : 'SikaDesk');
    const role = r.user ? roleOf(r.user.role) : null;
    return {
      ...r,
      who,
      whoRole: role,
      summary: `${who}${role ? ` (${role})` : ''} ${fill(phrase, values).replace(/\b(customer|group|user|employee|loan|role|branch|investor) \1\b/gi, '$1')}`,
      category,
      categoryLabel: catLabel[category] ?? 'Other',
      record: rec ? { label: rec.label, link: rec.link } : null,
      lines: detailLines(d, ctx),
    };
  });
}

/** Search words that name a loan, customer or person: the matching records, as OR conditions on the log. */
export async function recordMatches(q) {
  const like = { [Op.like]: `%${q}%` };
  const [loans, customers, users] = await Promise.all([
    Loan.findAll({ where: { loanNo: like }, attributes: ['id'], limit: 50 }),
    Customer.findAll({ where: { [Op.or]: [{ customerNo: like }, { firstName: like }, { lastName: like }, { phone: like }] }, attributes: ['id'], limit: 50 }),
    User.findAll({ where: { name: like }, attributes: ['id'], limit: 20 }),
  ]);
  const or = [];
  if (loans.length) or.push({ entityType: 'Loan', entityId: loans.map((l) => String(l.id)) });
  if (customers.length) or.push({ entityType: 'Customer', entityId: customers.map((c) => String(c.id)) });
  if (users.length) or.push({ userId: users.map((u) => u.id) });
  return or;
}

/** An activity's name without its details, for counting: "Took a repayment on loan", "Registered the customer". */
export function activityName(action, entityType) {
  const known = A[action];
  if (!known) return action.replace(/[._]/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
  const word = entityType && /\{record\}/.test(known[1]) ? typeWord(entityType) : '';
  let s = fill(known[1].replace(/\[[^\]]*\]/g, '').replace(/\s*\b(?:of|to|for|on|as|from|with|by|at|in|under)?\s*[“"]?\{(?!record\})\w+\}[”"]?/g, ''), { record: word }).replace(/\b(customer|group|user|employee|loan|role|branch|investor) \1\b/gi, '$1');
  if (!word) s = s.replace(/\s+(on|of|for|to|the|a|from|with|by|as)$/i, '').replace(/\s+(on|of|for|to|the|a|from)$/i, '');
  return s.trim().replace(/^\w/, (c) => c.toUpperCase());
}

/** The activity group of an action, as describeEntries gives it. */
export function categoryOf(action) {
  return A[action]?.[0] ?? PREFIX_CATEGORY[action.split('.')[0]] ?? 'system';
}
