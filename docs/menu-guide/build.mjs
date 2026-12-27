/**
 * Builds docs/SikaDesk-Menu-Guide.pdf: every item in SikaDesk's menu, what it is for, who sees it and what can be
 * done there. Who sees each item is worked out from the permissions in packages/shared, so it stays true when
 * permissions change. Run from the repo root:  node docs/menu-guide/build.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { DEFAULT_ROLE_SCOPE, PERMISSIONS, ROLES } from '../../packages/shared/src/index.js';

const here = dirname(fileURLToPath(import.meta.url));
const OUT_PDF = join(here, '..', 'SikaDesk-Menu-Guide.pdf');
const OUT_HTML = join(here, 'menu-guide.html');
const EDITION = 'December 2026';
const logo = `data:image/png;base64,${readFileSync(join(here, '..', 'workflow', 'vx-logo.png')).toString('base64')}`;

const SHORT = { ADMIN: 'Administrator', BRANCH_MANAGER: 'Branch manager', LOAN_OFFICER: 'Loan officer', CASHIER: 'Cashier', ACCOUNTANT: 'Accountant', AUDITOR: 'Auditor', IT_ADMIN: 'IT administrator', MANAGING_DIRECTOR: 'Managing director', COMPLIANCE_OFFICER: 'Compliance officer', RISK_MANAGER: 'Risk manager', COLLECTIONS_OFFICER: 'Collections officer', REPORTING_OFFICER: 'Reporting officer' };

/** The built-in roles that see a menu item by default, from the same rules the app uses. */
function whoSees({ perm, anyPerm, notPortfolio }) {
  const perms = perm ? [perm] : anyPerm ?? null;
  return ROLES.filter((r) => (!perms || perms.some((p) => (PERMISSIONS[p] ?? []).includes(r))) && !(notPortfolio && DEFAULT_ROLE_SCOPE[r] === 'PORTFOLIO'));
}

// Each menu item, in menu order: [label, menu rule, what it is for, what you see, what you can do, good to know]
const SECTIONS = [
  ['Operations', 'The day-to-day work with customers, loans and money.', [
    ['Dashboard', {}, 'Your starting point: the position today, what is waiting for you, and how your branch or the company is doing. Everyone has it; the figures are always limited to what your role may see (a loan officer sees their own customers, a branch manager their branch, head office everything).',
      ['<b>Banners</b> at the top when something needs doing: this month\'s payroll, the SikaDesk bill from Variable-X, backups needing attention, days of collections not yet accounted for (managers) or your own open days (officers).',
        '<b>Headline figures</b>: outstanding portfolio, PAR above 30 days with total arrears, to collect today (<i>My collections today</i> for officers) and disbursed this month.',
        '<b>Quick links</b>: applications pending approval, loans awaiting disbursement, loans in arrears and defaulters, customers.',
        '<b>Charts</b> of disbursements and collections, the list of defaulters, the funding section, and for managers the <b>management overview</b>: collection rate, a table of officers and the largest arrears.'],
      ['Click any card or banner to go straight to the screen behind it.'],
      'Read the banners first: they are the things that will go wrong if nobody acts today.'],
    ["Today's collections", { perm: 'collections.account', notPortfolio: true }, 'The money coming in today, minute by minute, before the officers come back to account for it. It refreshes every minute.',
      ['<b>At the top</b>: collected so far, the share of today\'s dues paid, customers paid, and what officers have recorded but not yet accounted for. Splits by method (cash, MoMo, bank, cheque), by purpose (loans, collateral) and by who took it.',
        '<b>Through the day</b>: money received in each hour.',
        '<b>By loan officer</b>: due, paid, customers paid and what each officer collected by method; their <b>Total</b> is what they should hand over.',
        '<b>Payments</b>: every payment of the day, with a total, and a split by branch. <b>Still to collect</b>: the ten customers with the most left to pay, with phone numbers.'],
      ['Choose another day to look back, or one loan officer to see only theirs.', 'Filter payments by branch, who entered them or method; open any loan\'s statement from its row.'],
      'Reversed receipts, and repayments from free collateral, locked collateral or a top-up, are left out because no money changed hands.'],
    ['Ask SikaDesk', { perm: 'insights.ask' }, 'Ask questions about the business in plain English and get answers from your own figures, for example <i>which branch has the worst PAR 30 this month?</i> <b>Hidden until an administrator switches it on</b> (Operations settings → Make Ask SikaDesk available).',
      ['A chat box; each answer is worked out from the live records within your reach.'],
      ['Type a question, read the answer, and ask follow-up questions in the same conversation.'],
      'It answers from the data; check any figure you will act on against the report it comes from.'],
    ['Collections', { perm: 'reports.view' }, 'What should be collected on a day, by officer and customer, and taking the payments from the list. Loan officers see <i>My collections</i>: only their customers.',
      ['<b>By loan officer</b>: customers to see, due, arrears brought forward, to collect, collected and the collection rate.',
        '<b>Collection list</b>: one row per loan with customer, phone, location, loan, how it repays, due today, arrears, collected and still to collect.'],
      ['Change the collection date, branch or officer; show <i>Still to collect</i>, <i>Collected</i> or everyone; search by customer, phone, loan or location.',
        '<b>Collect</b> on a row: amount, method and reference, then <b>Post payment</b>. The customer is texted a receipt.', 'Open a customer\'s loan statement from the row.'],
      'Without signal, use the Field app instead, where it has been switched on.'],
    ['Daily accounts', { perm: 'collections.account', notPortfolio: true }, 'Each evening every loan officer and collections officer hands over what they collected, and it is checked against what SikaDesk recorded, method by method.',
      ['<b>By day</b>: each officer with what was recorded under cash, mobile money and the other methods, and the account\'s status: <i>Agreed</i>, <i>Short</i>, <i>Over</i> or <i>Method</i> (the total agrees but the split does not).',
        '<b>Missed days</b>: days an officer took money and no account was taken. <b>Shortages</b> and <b>Overages</b>: the registers of differences still open. <b>Past</b>: earlier accounts.'],
      ['Take an account: enter what the officer hands over per method. Before you save, the form shows what will be short or over.',
        'Clear a shortage: <b>Paid back</b> (cash, MoMo or bank), <b>From pay</b> (deducted in the next payroll, never below zero net pay), or <b>Write off</b> with a reason.',
        'Clear an overage: post the payment that was missed and take the account again, <b>Refund</b> it, or ask to <b>Keep as income</b> (a second person approves).'],
      'Less cash counts as a shortage even if more mobile money makes the total agree. Overages never cancel shortages. Managers get a text at 18:00 listing days still open; the company can choose to stop officers collecting while an old day is open (Operations settings). Collateral money an officer brings in is handed over apart from collections: mixed in, it shows as an overage.'],
    ['Arrears', { perm: 'reports.view' }, 'Every loan with an instalment past due and unpaid, oldest first. Officers see <i>My arrears</i>. The menu badge counts loans in arrears.',
      ['Totals at the top and the days-late buckets (1–30, 31–60, 61–90, 91–180 and over 180 days); click a bucket to show only those loans.', 'One row per loan: customer, phone, amounts overdue, days late, officer.'],
      ['Filter by branch, officer, product and days late; open a loan to act on it.'],
      'Work it oldest first: the longer a loan is late, the harder it is to recover.'],
    ['Follow-up', { perm: 'followup.log' }, 'Where arrears are worked: every call, visit and promise to pay, with the next step.',
      ['Views such as <i>Due today</i> (promises falling today) and loans assigned to a recovery officer; the last contact and next step on each loan.'],
      ['<b>Log contact</b>: call or visit, outcome, a promised date and amount.', 'Assign a <b>recovery officer</b> (managers).', 'Send an <b>arrears notice</b> by SMS, or a <b>MoMo request</b> to the customer\'s MTN phone.'],
      'A promise without a date and an amount can\'t be checked: always fill both.'],
    ['Field app (offline)', { perm: 'repayments.post' }, 'Collecting payments and recording visits on a phone, with or without signal. Everything is saved on the phone first and sent once there is signal, each item exactly once. <b>Hidden until an administrator switches it on</b> (Operations settings → Make the Field app available).',
      ['Your collection list for the day: each customer with what is due, phone and location.', '<b>Recorded on this phone</b>: what is waiting to be sent, and what has gone.'],
      ['Open it with signal before going out: the list downloads. <b>Refresh list</b> downloads it again.', 'Record a loan <b>Payment</b> (cash or mobile money) or a <b>Visit</b> or <b>Call</b> with its outcome and any promise.', 'At the end of the day get to signal, check everything shows as sent, then hand over the money.'],
      'Add SikaDesk to the phone\'s home screen so it opens like an app. Don\'t clear the browser\'s data while items are still on the phone. It takes loan repayments only: collateral is paid at the branch, and any collateral a customer gives you goes to the branch the same day, apart from your collections. If a customer asks, collateral is security for their loan, not savings: it stays locked while they repay and is refunded at the branch once no loan is left to repay.'],
    ['Loan repayment', { perm: 'repayments.post' }, 'The quickest way to take a payment: find a customer with a running loan and post it.',
      ['Customers with running loans, with <b>Amt due</b> coloured by whether it is late.'],
      ['Search the customer, click <b>Take payment</b>, enter the amount, method and reference (MoMo transaction ID or slip number), and post.'],
      'Payments are taken on any day once the loan is paid out, also before the first due date (they count as paid in advance). A payment is never recorded twice: the same amount on the same loan asks first. The customer gets a text receipt; the receipt itself is kept under Receipts. Collateral is never taken here: use Record fee &amp; collateral, Add cash collateral or Pay in. A payment taken in error: on the loan\'s Repayments tab, <b>Ask to reverse</b> with the reason; a branch manager or administrator approves it, and any extra held for the customer is reversed with it.'],
    ['Customers', { perm: 'reports.view' }, 'The customer list. Officers see their own customers; managers their branch.',
      ['Customer number, name with photo, phone, business, branch and officer, KYC status, status (active, inactive or blacklisted) and date registered.'],
      ['<b>New customer</b>: register one. Click a row to open the customer\'s page: profile, loans, collateral account and statements, group, guarantors, documents, identity and screening, credit bureau checks and collateral. <b>Audit trail</b> on the page (for those who can see the audit log) lists everything done to the customer and every text sent to them.',
        'Search and filter by branch, officer (including unassigned), KYC status and status; download the list as Excel or PDF.',
        'Managers and administrators: tick customers and <b>Assign officer</b>; <b>Verify all KYC</b>.'],
      'A customer without a loan officer can\'t borrow: assign one first.'],
    ['Transfer customers', { perm: 'customers.manage', notPortfolio: true }, 'Move customers, with their open loans, from one loan officer to another, for example when an officer leaves or a market changes hands.',
      ['The officers of the branch and their customers.'],
      ['Choose the branch (administrators) and the officer the customers are now with (or <i>No loan officer</i> for unassigned ones), the officer to move them to, tick the customers, and transfer. Open loans, with their collections, arrears and follow-up, go with them.'],
      'Closed loans keep the officer who handled them. Every transfer is in the audit log.'],
    ['Groups', { perm: 'reports.view' }, 'Solidarity groups that borrow together.',
      ['The list of groups; each group\'s page with its members and their roles, its loans and payments.'],
      ['Form a group and add or remove members; apply for a group loan; record its fees and collateral; take one payment for the whole group (one receipt, each member\'s share printed from their loan).'],
      'Every member\'s KYC must be verified before a group loan is approved.'],
    ['Loans', { perm: 'reports.view' }, 'Every application and loan within your reach. The badge counts active loans.',
      ['Tabs: All, Active, Pending, Approved, Closed, Written off, Rejected. Columns: loan number, customer, product, principal, terms, outstanding, arrears, days late, paid out, next due, officer, status.'],
      ['<b>New loan</b>: take an application (borrower, product and terms, affordability, guarantor, schedule preview).', 'Search by loan, customer or phone; show defaulters only.', 'Open a loan: schedule, repayments, ledger, follow-up, assessment, security and documents; print the repayment schedule, loan statement, key facts, offer letter and agreement.'],
      'A loan keeps the rate and charges it was applied for, even if the product changes later.'],
    ['Approvals & disbursement', { anyPerm: ['loans.approve', 'loans.disburse'] }, 'Where loans are decided and paid out, and where other staff\'s exceptions wait for a second person.',
      ['Tabs, each with the number waiting: awaiting approval, group loans awaiting approval, approved awaiting disbursement, group loans awaiting disbursement, waivers, and reversals and write-offs.', 'Each row shows the loan, customer, terms, who captured it and whether the fee and collateral are paid.'],
      ['<b>Approve</b> or <b>Reject</b> after reading the loan\'s Assessment and Security tabs.', '<b>Disburse</b>: cash, mobile money, cheque, transfer or into the collateral account. The schedule starts and the customer is texted.', 'Decide waivers, reversals, restructures and write-offs.'],
      'Approve stays greyed out until the fees are paid and the customer\'s KYC is verified, and for a loan you captured yourself. Branch managers approve up to GH₵10,000 by default; above that head office; from GH₵50,000 two people.'],
    ['Receipts', { perm: 'reports.view' }, 'Every receipt issued: repayments (RC…), fees and collateral (UP…) and group payments (GR…).',
      ['Newest first, with date and time, customer, amount and method, and the total received above the list. Reversed receipts are struck through and not counted.'],
      ['Search by receipt number, customer, loan or phone; filter by type, method, branch and dates.', 'Open one to <b>Print</b> it on A5 or <b>Download</b> the PDF.'],
      'Receipts aren\'t shown on screen when a payment is posted: the confirmation gives the number, and the receipt is here.'],
    ['Overpayments', { anyPerm: ['repayments.post', 'refunds.manage'] }, 'Money customers paid beyond what they owed, held for them until it is refunded or moved to their collateral account.',
      ['Held overpayments, and those already refunded or moved to collateral with who settled them.'],
      ['<b>Record overpayment</b> found later (for example a transfer paid twice).', 'Managers, accountants and administrators: <b>Refund</b> it (cash, MoMo, transfer or cheque) or <b>Move to collateral</b>. Never the person who recorded it.'],
      'Overpaid money is owed to the customer (account 2040), never income.'],
    ['Cheque register', { perm: 'reports.view' }, 'Cheques written to pay out loans: issued, cleared or cancelled.',
      ['Each cheque with its number, bank account, payee, amount and status.'],
      ['Cashiers mark a cheque <b>Cleared</b> when the bank pays it.', 'Managers <b>Cancel</b> a cheque that won\'t be paid, and issue a replacement.'],
      null],
    ['Reports', { perm: 'reports.view' }, 'Every report you may run, in groups: Lending, Collateral, Funding, Accounting, Tax &amp; payroll, Bank of Ghana.',
      ['Group buttons with the number of reports in each, and a box to find a report by name.', 'Each report: filters at the top, a summary line, the table with totals.'],
      ['Run a report with its filters (dates, branch, officer, product, status…); search inside it for a customer or loan.', 'Export to <b>PDF</b> (with the letterhead and the filters used) or <b>Excel</b>.'],
      'Figures are always limited to your reach: branch staff see their branch, loan officers their own customers.'],
    ['Messages', { perm: 'sms.manage' }, 'Every text message sent to customers, staff and funders, and the morning review of reminders. The badge counts reminders waiting for review.',
      ['When, to whom, kind, message and status (Review, Queued, Sent, Failed, Skipped, Removed), and whether a sent text reached the phone. The texts used this month out of those included in the plan.'],
      ['At 07:00: <b>Review</b>, untick anyone who shouldn\'t get a reminder (just paid, in talks), then <b>Send selected</b>.', 'Filter, for example everything <i>Not delivered</i>; see why a customer didn\'t get a text.'],
      'Reminders nobody reviews are not sent that day. Receipts and payout notices are never held.'],
    ['Broadcast SMS', { perm: 'sms.broadcast' }, 'One text message to many customers and staff at once, or to one customer by their number.',
      ['The message box with a character count, who will get it, and the record of broadcasts sent with how many were delivered.'],
      ['Write the message, choose who gets it (a branch manager reaches only their branch), and send.'],
      'Never sent to blacklisted customers or those who switched texts off; each number gets it once; every broadcast is in the audit log, with the message and every number.'],
    ['Staff performance', { perm: 'performance.view' }, 'Each loan officer\'s portfolio, quality, disbursements, collections and follow-up, and the monthly officer commission.',
      ['A table of officers for the period chosen.', 'Commission for the month, as worked out from the rules in Operations settings.'],
      ['Compare officers; prepare and approve the month\'s commission (approval by someone other than who prepared it). Approved commission is added to that month\'s payroll.'],
      null],
    ['Cash collateral', { anyPerm: ['deposits.manage', 'susu.collect', 'savings.runs', 'savings.products'] }, 'Customers\' collateral accounts: money paid in is held as security for their loans, not as savings (the Bank of Ghana does not let a micro-credit company take deposits). Also the fixed deposits still running, interest and the collateral products.',
      ['Tabs: <b>Fixed deposits still running</b> (only while any are left), <b>Interest</b>, <b>Products</b>. Each customer\'s collateral balance, locked and free, is on their page.'],
      ['Pay in or refund collateral from the customer\'s page; pay out or break a fixed deposit still running (no new ones, no rollovers).', 'Accountants: pay last month\'s interest on cash collateral. Administrators: collateral products.'],
      'No refund while the customer is repaying a loan (the collateral can pay the loan instead); locked collateral is never refunded. Never record collateral as a loan repayment or call it savings, and don\'t promise interest unless the product pays it.'],
    ['Complaints & requests', { anyPerm: ['cases.record', 'cases.manage', 'compliance.view'] }, 'Customer complaints, credit bureau disputes, data protection requests and data breaches, each with an owner and a deadline.',
      ['Open cases with their kind, owner, deadline and status; the monthly report.'],
      ['Anyone who serves customers logs a case. Managers and administrators own and resolve it and record what the customer was told.'],
      'Deadlines: complaints and bureau disputes 10 days, data requests 21, data breaches 3.'],
    ['Compliance', { anyPerm: ['compliance.view', 'bureau.report', 'collateral.release', 'customers.verify'] }, 'Protecting the company against money laundering, sanctions breaches and unfair lending. What you see depends on your role.',
      ['Tabs: name matches against the sanctions and PEP lists, KYC reviews due, related parties, monitoring alerts, suspicious reports, cash transactions, the activity report, the credit bureau file, watchlists, collateral, data retention and the compliance settings.'],
      ['Decide name matches; close monitoring alerts or raise a suspicious report; file reports with the FIC and record the reference; download the credit bureau file; upload watchlists; set the debt-to-income limit, the bureau threshold and the other lending rules.'],
      'Never tip off: a customer must not learn that a report was raised or filed. Each month the compliance officer also checks that no deposits are taken: customers\' money only as cash collateral, no new fixed deposits, and every new funder a shareholder, related company or institution.'],
  ]],
  ['Funding', 'Money lent to the company by funders (lenders such as shareholders and institutions), and the interest and repayments due to them.', [
    ['Funding products', { perm: 'investments.view' }, 'The terms on which funders lend to the company.',
      ['Each product with its terms and rates, payout options, amount limits, the early-closing rate, the highest agreed rate, and withholding tax.'],
      ['Administrators create and change products; everyone else views them.'],
      'A running facility keeps the rate it started with.'],
    ['Funders', { perm: 'investments.view' }, 'The funder register: people and companies that lend to the company.',
      ['The list of funders; each funder\'s page with their facilities, payments and statement.'],
      ['<b>Register funder</b> with payout details and any tax exemption; print a funder statement.'],
      'Funders are shareholders, related companies and institutions lending under an agreement, never members of the public: the Bank of Ghana does not let a micro-credit company take deposits.'],
    ['Facilities', { perm: 'investments.view' }, 'Each facility (an amount lent by a funder), from capture to maturity. The badge counts facilities waiting for approval.',
      ['Facilities by status, the payment schedule of each, and instruction changes waiting.'],
      ['Capture a facility with the money received (receipt IR…); someone else approves it.', '<b>Change at maturity</b> (pay out, roll over the principal, or principal and interest) and <b>Close early</b>, each approved by a second person.', 'Print the certificate.'],
      'A change to what happens at maturity must be approved before the maturity date. Decline a facility that is really a member of the public depositing money.'],
    ['Payouts due', { perm: 'investments.view' }, 'Interest, maturities and early closings due to funders. The badge counts what is due.',
      ['What is due, with tax withheld and the amount to the funder; what has been paid.'],
      ['<b>Pay</b>: the payment advice (IP…) prints and the funder is texted.'],
      null],
  ]],
  ['Accounting', 'The company\'s books. Loans, repayments, fees, collateral, funding and payroll post here automatically: never re-enter them.', [
    ['Overview', { perm: 'accounting.view' }, 'The general ledger at a glance.',
      ['Cash position, entries waiting for approval, and the <b>control checks</b>: the loan portfolio, cash collateral, fixed deposits, borrowings from funders and suppliers must agree with their records.'],
      ['Start new vouchers; open what is waiting.'],
      'A control check that doesn\'t agree must be explained before the month is closed.'],
    ['Vouchers & journals', { perm: 'accounting.view' }, 'Payment, receipt and transfer vouchers and manual journals.',
      ['Every entry with its status, who posted and who approved it.'],
      ['Post a voucher or journal with attachments; approve others\' entries (never your own); print vouchers with sign-off boxes; reverse an entry with a reason.'],
      'Above the limit vouchers wait for someone else; journals always do. Nothing is deleted.'],
    ['Cash count', { perm: 'accounting.cashcount' }, 'Counting the cash in the branch at close of day.',
      ['Today\'s count by denomination against what the books say, and earlier counts.'],
      ['Cashiers record the count; a manager or accountant approves it. A difference is posted only once approved.'],
      'Record every till expense first, or the count will show a shortage.'],
    ['Bank reconciliation', { perm: 'accounting.view' }, 'Matching the bank statement to the books.',
      ['For the account chosen: statement lines, book entries, and what is not yet through the bank.'],
      ['Load or type the statement, match lines, and record bank charges and interest the books don\'t have.'],
      null],
    ['Financial reports', { perm: 'accounting.view' }, 'Trial balance, income statement, balance sheet, cash flow, general ledger and day book, tax and payroll schedules, and the Bank of Ghana returns.',
      ['The accounting groups of the Reports page.'],
      ['Run, view as PDF, print or download to Excel.'],
      'Run returns after the month is closed, or the figures can still change.'],
    ['Chart of accounts', { perm: 'accounting.view' }, 'Every ledger account with its balance.',
      ['Accounts by type with their codes and balances.'],
      ['Accountants and administrators add and edit accounts.'],
      'Collateral sits in 2010 Free cash collateral and 2020 Cash collateral held; funding in 2016 Borrowings from funders, 2017 Interest payable to funders and 5125 Interest to funders. Accounts still on their old default names take the new names by themselves.'],
    ['Month-end & year-end', { perm: 'accounting.view' }, 'Closing the books.',
      ['The month-end checklist, the loan loss provision against what PAR requires, and closed periods.'],
      ['Top up the provision; close the month so nothing more is posted into it; run year-end (profit moves to retained earnings).'],
      'Only an administrator can re-open a closed month.'],
  ]],
  ['Finance', 'Spending, suppliers, assets, staff pay and the company\'s tax and regulatory set-up.', [
    ['Expenses', { anyPerm: ['expenses.record', 'accounting.view'] }, 'Day-to-day spending: fuel, airtime, stationery, repairs.',
      ['Expenses by date and category, with their receipts and approval status.'],
      ['<b>Record expense</b>: category, amount, how it was paid, and a photo of the receipt. Branch staff pay from their own branch\'s cash; above the voucher limit someone else approves.'],
      'An expense in the books is never edited or deleted: the accountant reverses it and it is recorded again. One waiting for approval can simply be rejected.'],
    ['Expense categories', { perm: 'accounting.manage' }, 'The heads of spending and the ledger account each one posts to.',
      ['Each category with its account.'], ['Add and edit categories.'], null],
    ['Suppliers & bills', { perm: 'accounting.view' }, 'Suppliers, their bills, and paying them.',
      ['Tabs for suppliers, bills and payments.'],
      ['Add suppliers; enter bills with VAT, NHIL and GETFund; approve, reject or void them; pay suppliers with withholding tax.'],
      'A second person approves bills above the limit.'],
    ['Fixed assets', { perm: 'accounting.view' }, 'The asset register.',
      ['Each asset with cost, depreciation to date and book value.'],
      ['Add an asset; run the month\'s depreciation; dispose of an asset.'], null],
    ['Payroll', { perm: 'payroll.view' }, 'Monthly salaries with PAYE and SSNIT. Confidential.',
      ['<b>Payroll months</b>: each month\'s run with gross, PAYE, SSNIT, net pay and status. <b>Pay</b>: each current employee\'s salary and allowances (<i>Not set</i> for anyone whose pay hasn\'t been entered).'],
      ['Set pay: basic salary, allowances, deductions, bank or mobile money. Prepare a month, approve it (a second person), record the payment, print payslips.'],
      'On the 25th the month\'s payroll is prepared by itself. Approved commission is added and collection shortages agreed to come from pay are deducted. Employees with no pay set are left out.'],
    ['Budgets', { perm: 'accounting.view' }, 'Monthly income and expense budgets for a year.',
      ['Budgets by year; budget against actual.'], ['Create and approve a budget; compare it with the books month by month.'], null],
    ['Tax & payroll settings', { perm: 'accounting.view' }, 'The rates the books and payroll use.',
      ['VAT and levies, withholding tax on supplier payments, the payroll schedule days, SSNIT rates and ceiling, PAYE bands, Bank of Ghana minimums.'],
      ['Accountants and administrators change them when the law or the schedule changes.'], null],
    ['BoG return profiles', { perm: 'accounting.view' }, 'The company details, management and staff, and the advisory committee named in the Bank of Ghana return.',
      ['Current employees are listed from the employee register; key managers and committee members you add.'],
      ['Add qualifications, tick key managers, add committee members.'], null],
    ['Export (QuickBooks / Xero)', { perm: 'accounting.manage' }, 'Downloading the general ledger as an import file for Xero or QuickBooks.',
      ['The formats offered.'], ['Choose the format and period and download.'], null],
  ]],
  ['Administration', 'Setting up the company, its people and its rules, and keeping the system healthy.', [
    ['Credit products', { perm: 'products.manage' }, 'Every loan product and all its settings.',
      ['Products with their amount range, instalments and frequencies, interest method and rate, grace period, collateral %, penalties, default threshold, repayment order, processing fee and other charges.'],
      ['Create and edit products; earlier versions are kept.'],
      'A change applies to new applications only: running loans keep their terms.'],
    ['Branches', { perm: 'branches.manage' }, 'The company\'s branches.',
      ['Each branch with its code and phone number.'], ['Add and edit branches.'],
      'The branch phone number is put into customer texts (<i>No receipt? Call …</i>): keep it right.'],
    ['Employees', { anyPerm: ['employees.view', 'payroll.view'] }, 'The staff register. Apart from administrators, only current employees can use the app.',
      ['Tabs for current staff, those who left or are inactive, and all; staff number, name and position, branch, start date, app account and status. Payroll staff also see basic pay.'],
      ['<b>New employee</b>: name, branch, position, contact details, Ghana Card, SSNIT number, start date.', 'When someone leaves, give their <b>last day</b> or untick Active: their app account stops at once.'],
      'Pay is not set here but under Payroll → Pay. The IT administrator creates accounts but can\'t capture employees, so nobody can both invent a person and give them a way in.'],
    ['Users', { perm: 'users.manage' }, 'Staff accounts: who can sign in, with what role and branch.',
      ['Each account with role, branch, last sign-in and status (locked, two-step, new password due, can\'t sign in).'],
      ['<b>New user</b> for an employee; reset a password; unlock; reset two-step sign-in; see where someone is signed in; record the access review; move a leaving officer\'s customers.'],
      'Accounts unused for 90 days are switched off by themselves.'],
    ['Roles & responsibilities', { anyPerm: ['roles.manage', 'users.manage'] }, 'What each kind of staff member may do and how much they see.',
      ['The twelve built-in roles and any new ones, with their permissions and reach (whole company, branch, or own customers).'],
      ['Change a role\'s permissions; create a new role. Changes apply at the holders\' next sign-in and are logged.'],
      'Safeguards keep at least one person able to manage users and roles.'],
    ['Company settings', { perm: 'company.manage' }, 'The company\'s name, contact details and logo, and the fees paid before every loan is approved.',
      ['Details printed on receipts, statements and reports.'], ['Edit details; upload the logo; set the registration and software support fees.'], null],
    ['Bank accounts', { perm: 'bankaccounts.manage' }, 'The company\'s bank accounts that loans are paid out from and money is banked into.',
      ['Each account with its bank and ledger account.'], ['Add and edit accounts.'], null],
    ['Calendar & holidays', { perm: 'calendar.manage' }, 'Working days, how due dates move off non-working days, and public holidays.',
      ['Weekend days, the due-date rule and the holiday list with its greetings.'],
      ['Add holidays and their greeting texts; check how a date would move with the due-date checker.'], null],
    ['End of day', { perm: 'eod.run' }, 'The nightly run that marks overdue instalments, adds penalties and updates days late, PAR and defaulters.',
      ['Recent runs and whether they finished.'], ['Run it by hand when a night was missed.'], 'Check each morning that last night\'s run finished.'],
    ['Backups', { perm: 'backups.manage' }, 'Nightly backups of the database and uploaded files, and the copy kept off the server.',
      ['Recent backups with their size and fingerprint; restore tests. A red banner on every page when backups are not working.'],
      ['<b>Back up now</b>; record a restore test each month.'], null],
    ['Data import', { perm: 'data.import' }, 'Bringing customers, collateral balances, running loans and their payment history over from an old system.',
      ['The steps in order, with what each file needs.'], ['Upload each file, check the preview, and import; fix imported interest rates.'], 'Done once, when the company starts on SikaDesk.'],
    ['Operations settings', { perm: 'ops.settings' }, 'The rules of daily operations.',
      ['Text message wording and which texts go out (including the notice to a customer when a payment is reversed), reminder review, the morning review text to head office, holiday greetings, the receipt-check line, approval limits per role, the daily accounts controls (evening text, stopping officers collecting), whether the Field app, Ask SikaDesk and Sikaba are available (each off until switched on), early-settlement rebate and officer commission.'],
      ['Change any of them; every change is in the audit log.'], null],
    ['Software vendor', { perm: 'vendor.billing' }, 'The monthly SikaDesk bill from Variable-X Solutions.',
      ['This month\'s bill and its price band, earlier invoices, texts used, the yearly plan offer.'],
      ['Administrators <b>Pay</b> through Paystack (mobile money or card; Paystack\'s charge is added, and shown with the total to pay on the invoice and the dashboard card); ask for a yearly invoice (12 months for 10).'],
      'Due by the 12th; 5% a day is added from the 13th.'],
    ['Audit log', { perm: 'audit.view' }, 'Every sign-in, change and financial action in plain words: who did what, which customers it affected, the texts it sent, when, on which device and where.',
      ['One sentence per action, grouped by day, e.g. <i>Kwasi Adabo (Branch manager) took a repayment of GH₵350.00 on loan LN0000002 for Yaw Boakye</i>, with a label for the kind of activity.', 'Texts show the number and the message, e.g. <i>texted Kofi Kukubor on 233244123456: “Please call the office.”</i>', 'Click an entry for the details in words (changes as before → after), every customer affected, every text sent with its status, a link to the loan or customer, the device and the map.'], ['Filter by <b>Person</b>, <b>Activity</b> (e.g. Repayments and cash), <b>Search</b>, dates, or one customer (<b>All activity</b>, or <b>Audit trail</b> on the customer\'s page).', '<b>Suspicious activity</b> suggests what to look into (failed sign-ins, anything done from 20:00 to 06:00, on Saturdays, Sundays or public holidays, quick reversals, texts switched off or phone numbers changed before a payout, many downloads, access changes), each with why it matters, what to check and its entries; suggestions, not proof.', '<b>Summary</b> counts entries by person, activity and day; <b>Excel</b> adds sheets of every text sent and every customer affected, ready to filter or pivot.', 'Check the log hasn\'t been tampered with.'], 'Technical details (action code, IP, details as stored) are under each entry for IT and auditors.'],
    ['Sikaba chat history', { perm: 'sikaba.history' }, 'Every conversation staff have had with Sikaba, the in-app assistant (Sikaba itself shows only once an administrator switches it on under Operations settings).',
      ['Who asked what, when, on which screen, and the answer.'], ['Search and read conversations.'], 'Administrators only.'],
  ]],
  ['Help', null, [
    ['Help & manual', {}, 'The full user manual inside the app, for everyone.',
      ['Chapters for every screen, role guides for each role, and a search box.'],
      ['Click <b>Help</b> at the top right of any screen to open the chapter about it; search the manual; print a chapter or download the whole manual as a PDF.'],
      null],
  ]],
];

const esc = (s) => String(s);
const roleList = (codes) => (codes.length === ROLES.length ? '<b>Everyone</b>' : codes.map((c) => SHORT[c]).join(', '));
let n = 0;
const items = SECTIONS.map(([title, lede, list]) => `
<section class="sec"><h2>${title}</h2>${lede ? `<p class="lede">${lede}</p>` : ''}
${list.map(([label, rule, purpose, see, does, tip]) => `
<div class="item"><h3><span class="num">${++n}</span>${label}</h3>
<p class="purpose">${esc(purpose)}</p>
<p class="who"><b>Who sees it by default:</b> ${roleList(whoSees(rule))}</p>
<div class="cols"><div><h4>What you see</h4><ul>${see.map((x) => `<li>${x}</li>`).join('')}</ul></div>
<div><h4>What you can do</h4><ul>${does.map((x) => `<li>${x}</li>`).join('')}</ul></div></div>
${tip ? `<p class="tip"><b>Good to know:</b> ${tip}</p>` : ''}
</div>`).join('')}
</section>`).join('');

const toc = SECTIONS.map(([title, , list]) => `<div class="tocsec"><b>${title}</b><span>${list.map(([l]) => l).join(' · ')}</span></div>`).join('');

const html = `<!doctype html><html><head><meta charset="utf-8"><title>SikaDesk menu guide</title><style>
@page{size:A4;margin:14mm 13mm 16mm}
*{box-sizing:border-box}
body{font:9.8pt/1.45 Inter,"Helvetica Neue",Arial,sans-serif;color:#27262f;margin:0}
h1{font:700 26pt/1.1 "Arial Narrow",Arial,sans-serif;margin:5mm 0 2mm;color:#fff}
h2{font:700 16pt/1.2 "Arial Narrow",Arial,sans-serif;color:#012891;margin:0 0 1mm;padding-top:2mm;border-top:3px solid #012891;break-after:avoid}
h3{font:700 12pt/1.25 "Arial Narrow",Arial,sans-serif;color:#012891;margin:0 0 1.2mm;display:flex;align-items:center;gap:6px}
h4{font-size:8.6pt;text-transform:uppercase;letter-spacing:.04em;color:#5b5d6b;margin:0 0 1mm}
.num{display:inline-block;min-width:18px;height:18px;border-radius:99px;background:#012891;color:#fff;font:600 8pt/18px Inter,Arial,sans-serif;text-align:center;padding:0 4px}
.lede{color:#5b5d6b;margin:0 0 3mm}
.cover{background:linear-gradient(120deg,#012891,#1c4fd6 55%,#1f9d55);color:#fff;border-radius:10px;padding:9mm 10mm;margin-bottom:6mm}
.cover p{margin:1mm 0;color:#eef4ff}
.logo{background:#fff;border-radius:8px;padding:6px 12px;display:inline-block}.logo img{height:34px;display:block}
.sec{break-before:page}
.item{border:1px solid #e3e6ee;border-radius:8px;padding:3mm 4mm;margin:0 0 3.5mm;break-inside:avoid}
.purpose{margin:0 0 1.5mm}
.who{margin:0 0 2mm;font-size:8.8pt;color:#3d3f4a;background:#f3f6fc;border-radius:5px;padding:1.2mm 2.5mm}
.cols{display:grid;grid-template-columns:1fr 1fr;gap:5mm}
ul{margin:0;padding-left:4.5mm}li{margin:0 0 .8mm}
.tip{margin:2mm 0 0;font-size:9pt;background:#fff7e0;border-left:3px solid #c9a227;border-radius:4px;padding:1.5mm 3mm}
.intro p,.intro li{max-width:175mm}
.tocsec{display:grid;grid-template-columns:32mm 1fr;gap:3mm;padding:2mm 0;border-bottom:1px solid #e3e6ee}
.tocsec span{color:#3d3f4a}
.note{background:#eef4ff;border-left:4px solid #012891;border-radius:6px;padding:3mm 4mm;margin:4mm 0;font-size:9.4pt}
</style></head><body>
<div class="cover"><div class="logo"><img src="${logo}" alt="Variable-X Solutions"></div>
<h1>SikaDesk menu guide</h1>
<p>Every item in the menu: what it is for, who sees it, what is on the screen and what you can do there.</p>
<p>For the staff of First Time Grade Consult Ltd. · <b>${EDITION}</b></p></div>
<div class="intro">
<h2 style="border:0;padding:0">How the menu works</h2>
<ul>
<li><b>You see only what your role allows.</b> The menu is built from your role's permissions, so two people can see different menus. If you need a screen you don't have, ask an administrator: roles are changed under <i>Roles &amp; responsibilities</i>. This guide says which built-in roles see each item by default.</li>
<li><b>What you see on a screen is limited to your reach.</b> A loan officer sees their own customers, a branch manager their branch, head office every branch.</li>
<li><b>Sections</b> (Operations, Funding, Accounting, Finance, Administration, Help) open and close; a gold dot on a closed section means something inside is waiting.</li>
<li><b>Badges</b> beside an item count what is waiting: reminders to review, loans in arrears, facilities to approve, payouts due, backups needing attention.</li>
<li><b>Search the menu</b> with the box at the top: type what you want to do (for example <i>refund</i> or <i>trial balance</i>) and the matching items show.</li>
<li><b>On a phone</b> a bar at the bottom gives the most-used screens: Home, Collect, Arrears and Loans (managers get Ask in place of Arrears). The full menu is behind the menu button.</li>
<li><b>Help</b> at the top right of any screen opens the manual's chapter about that screen.</li>
</ul>
<h2 style="border:0;padding:0;margin-top:5mm">Contents</h2>
${toc}
<div class="note">Some screens are not in the menu because you reach them from another one: a customer's page (from Customers), a loan's page (from Loans), a new application (Loans → New loan), opening balances (Accounting → Overview, before the books are opened) and your own sign-in and security settings (your name at the top right).</div>
</div>
${items}
</body></html>`;

writeFileSync(OUT_HTML, html);
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' });
const page = await browser.newPage();
await page.setContent(html, { waitUntil: 'load' });
await page.pdf({ path: OUT_PDF, format: 'A4', printBackground: true, displayHeaderFooter: true, headerTemplate: '<span></span>',
  footerTemplate: '<div style="font-size:7.5pt;color:#8a8d99;width:100%;text-align:center">SikaDesk menu guide · page <span class="pageNumber"></span> of <span class="totalPages"></span></div>',
  margin: { top: '14mm', bottom: '16mm', left: '13mm', right: '13mm' } });
await browser.close();
console.log(`Wrote ${OUT_PDF}`);
