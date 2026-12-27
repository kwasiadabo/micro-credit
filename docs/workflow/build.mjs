/**
 * Builds docs/SikaDesk-Workflow-by-Role.pdf: who does what, step by step, for every built-in role.
 * Run from the repo root:  node docs/workflow/build.mjs
 * Edit the content below when a workflow changes, then rebuild and commit the PDF with it.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const here = dirname(fileURLToPath(import.meta.url));
const OUT_PDF = join(here, '..', 'SikaDesk-Workflow-by-Role.pdf');
const OUT_HTML = join(here, 'workflow.html');
const EDITION = 'December 2026 · matches the user manual v1.45';
const logo = `data:image/png;base64,${readFileSync(join(here, 'vx-logo.png')).toString('base64')}`;

// The twelve built-in roles: short label, chip colour, reach.
const R = {
  ADMIN: ['Administrator', '#1f4fa8', 'Whole company'],
  IT: ['IT administrator', '#5b5d6b', 'System only'],
  MD: ['Managing director', '#6b3fa0', 'Whole company'],
  BM: ['Branch manager', '#2185e5', 'Their branch'],
  LO: ['Loan officer', '#0b8f6a', 'Their own customers'],
  CASH: ['Cashier', '#c77700', 'Their branch'],
  COLL: ['Collections officer', '#b5452e', 'Their branch'],
  ACC: ['Accountant', '#0a7f99', 'Whole company'],
  COMP: ['Compliance officer', '#8a2f5c', 'Whole company'],
  RISK: ['Risk manager', '#7a5a00', 'Whole company, read only'],
  REP: ['Regulatory reporting officer', '#3d6b2e', 'Whole company, read only'],
  AUD: ['Auditor', '#27262f', 'Whole company, read only'],
  SYS: ['System', '#9aa0ad', 'Automatic'],
};
const chip = (k) => `<span class="chip" style="background:${R[k][1]}">${R[k][0]}</span>`;
const who = (ks) => ks.split(' ').map(chip).join(' ');
const table = (rows) => `<table class="steps"><thead><tr><th style="width:6%">Step</th><th style="width:26%">Who</th><th>What happens</th></tr></thead><tbody>${rows
  .map(([w, t], i) => `<tr><td class="n">${i + 1}</td><td>${who(w)}</td><td>${t}</td></tr>`)
  .join('')}</tbody></table>`;

const ROLES = [
  ['ADMIN', 'Sets up the company, products, users and rules; approves above branch limits; decides compliance matters; pays the SikaDesk bill through Paystack.'],
  ['IT', 'Users, roles, branches, calendar, end of day and backups. Sees no customers or money and approves nothing.'],
  ['MD', 'Approves the largest loans (second approver on committee loans), waivers and funding facilities; reads the books, payroll, compliance and performance.'],
  ['BM', 'Runs a branch: approvals up to GH₵10,000, identity checks, reminders review, reversals, waivers, write-offs, daily accounts and cash counts.'],
  ['LO', 'Registers customers, applies for loans, collects in the field (offline too, once the Field app is switched on) and follows up arrears. Location must be on.'],
  ['CASH', 'Fees and collateral, payouts, repayments, collateral payments, fixed deposits still running, funders and payouts, cheques, till expenses and the cash count.'],
  ['COLL', 'Recovers late loans across the branch: repayments, MoMo requests, follow-up and promises; escalates to the branch manager.'],
  ['ACC', 'Vouchers, bank reconciliation, payroll, suppliers, month-end and year-end, financial reports; checks the SikaDesk bill in the books.'],
  ['COMP', 'Watchlists and name matches, Verify ID and KYC, monitoring alerts, suspicious and cash transaction reports, cases, the credit bureau file, the no-deposit-taking check.'],
  ['RISK', 'Watches PAR, concentration, write-offs and officers; writes the monthly risk note. Posts and approves nothing.'],
  ['REP', 'Bank of Ghana returns and the credit bureau file after the month is closed; management packs.'],
  ['AUD', 'Reads everything (audit log, receipts, books, payroll, compliance) and changes nothing.'],
];

const PHASES = [
  ['1. Setting up the company', 'Done once, in this order, before the first customer.', [
    ['ADMIN IT', '<b>Company settings</b>: name, address, phone, a real email (Paystack sends receipts there), logo, registration fee.'],
    ['ADMIN IT', '<b>Branches</b> and <b>Calendar &amp; holidays</b> (weekend days, how due dates move, public holidays).'],
    ['ADMIN', '<b>Bank accounts</b>, <b>Credit products</b> (amount range, instalments, frequencies, interest method and rate, grace, collateral %, penalties, default threshold, charges).'],
    ['ACC', 'Adds staff to the <b>Employees</b> register (everyone except administrators and IT administrators), then sets each one\'s pay under <b>Payroll → Pay</b>.'],
    ['ADMIN IT', '<b>Roles &amp; responsibilities</b> and <b>Users</b>: each person with a role and a branch; they choose their own password at first sign-in.'],
    ['ADMIN', '<b>Operations settings</b>: message wording and review, approval limits, credit committee amount, rebate, commission. Under <b>Daily accounts &amp; apps</b>: the <b>Field app</b> and the <b>AI helpers</b> (<b>Ask SikaDesk</b> for managers\' questions about the business, <b>Sikaba</b> the in-app guide) stay off and hidden until the company decides to make each available.'],
    ['ADMIN COMP', '<b>Compliance → Settings and Watchlists</b>: debt-to-income limit, bureau threshold, cash transaction threshold, two-step sign-in roles; UN sanctions and PEP lists.'],
    ['ADMIN', '<b>Collateral products</b> and <b>Funding products</b>, if used; <b>Data import</b> from the old system.'],
    ['ACC', '<b>Opening balances</b> (once): cash, bank, fixed assets, borrowings and capital.'],
  ]],
  ['2. A loan, from first visit to closing', 'Each step is done by a different person; the system refuses a step out of turn.', [
    ['LO', 'Registers the customer: Ghana Card (GHA-123456789-0), phone, income and expenses, guarantors, photo, ID copy.'],
    ['SYS', 'Screens the name against the sanctions and PEP lists; a possible match stops loans.'],
    ['COMP', 'Decides any name match; PEPs and high-risk customers need enhanced due diligence.'],
    ['BM COMP', '<b>Verify ID</b> (never the person who registered the customer).'],
    ['LO', 'Credit bureau check with written consent when the amount needs one; the application → <b>Submit for approval</b>; prints the key facts statement, offer letter and agreement.'],
    ['CASH', '<b>Record fee &amp; collateral</b>: registration fee and cash collateral (collateral the customer already has counts).'],
    ['BM MD ADMIN', 'Approves within their limit (branch manager GH₵10,000 by default); from GH₵50,000 two different approvers.'],
    ['CASH', '<b>Disburse</b>: cash, MoMo, cheque, transfer or into the collateral account. The schedule starts and the customer is texted.'],
    ['LO CASH COLL', 'Take repayments; each is applied to the oldest instalment and texts a receipt.'],
    ['SYS', 'Nightly end of day: overdue instalments, penalties, days late, PAR, defaulters, promises kept or broken.'],
    ['SYS', 'Paid in full: the loan closes; a manager releases collateral.'],
  ]],
  ['3. The day\'s cash', 'Every cedi in or out goes through SikaDesk the moment it moves.', [
    ['BM', '07:00 <b>Messages → Review</b>: untick anyone who should not get a reminder, then <b>Send selected</b>.'],
    ['LO', 'Takes loan repayments with <b>Loan repayment</b> or Collections, on any day once the loan is paid out (before the first due date they count as paid in advance). Where an administrator has switched the <b>Field app</b> on, opens it with signal and records repayments and visits, even offline. Collateral is never taken in the Field app: it is paid at the branch.'],
    ['CASH', 'Counter payments, payouts, collateral payments; records every till expense with its receipt.'],
    ['LO CASH COLL', '<b>A payment taken in error</b>: <b>Ask to reverse</b> on the loan\'s Repayments tab, with the reason. It is never edited or deleted, and never cancelled out with a second payment.'],
    ['BM', 'Approves or rejects the request on <b>Approvals</b> (never their own). Approving cancels the payment, reverses its entries and any extra held for the customer with it, and texts the customer the new balance; the correct payment is then posted. Refused if that extra was already refunded or moved to collateral.'],
    ['CASH LO', 'Customers\' money is taken only as <b>cash collateral</b> for their loans (with the fees, on a loan, or <b>Pay in</b>), never as a repayment and never called savings. Refunds only when no loan is being repaid. Collateral handed to an officer goes to the branch that day, apart from collections.'],
    ['LO COLL', 'Hand over the day\'s money, split by cash and MoMo; every payment taken is posted first.'],
    ['BM ACC', '<b>Daily accounts</b>: count each officer\'s money per method. Less cash counts as short even when the total agrees.'],
    ['SYS', '07:00: head office gets the morning review text: payments reversed the day before and their total, reversals waiting for approval, and Suspicious activity findings.'],
    ['SYS', '18:00: a text to managers names officers with days not accounted for; the dashboard shows the same. Optionally, an officer with an old open day is stopped from collecting.'],
    ['BM ACC', '<b>Shortages</b>: paid back, taken from pay, or written off with a reason. <b>Overages</b>: accounted for (post the missing payment), refunded, or kept as income with a second approver.'],
    ['CASH', 'Marks cleared cheques; counts the till (<b>Cash count</b>).'],
    ['BM', 'Approves the cash count (a difference posts only then) and branch vouchers within the limit.'],
    ['ACC', 'Reconciles bank and MoMo statements against what was recorded.'],
  ]],
  ['4. Arrears to write-off', 'The earlier the follow-up, the cheaper the recovery.', [
    ['SYS', 'Marks the instalment overdue overnight; prepares the reminder for review.'],
    ['LO', 'Calls or visits; logs a promise to pay with date and amount.'],
    ['BM', 'Assigns the worst loans to a collections officer (<b>Follow-up</b>).'],
    ['COLL', 'Works assigned loans and broken promises; records payments; escalates with a recommendation.'],
    ['BM MD', 'Decides: waiver, restructure, guarantor demand, collateral applied.'],
    ['BM', 'Writes off past the default threshold (collateral applied first); later recoveries are recorded on the loan.'],
    ['ACC RISK', 'Provision covers the loss; the risk manager tracks write-offs by officer and product.'],
  ]],
  ['5. Compliance and complaints', 'Never tip off: the customer must not learn a report was raised.', [
    ['LO CASH BM ACC COLL', '<b>Raise a concern</b> about a suspicious transaction (staff see only that it was received).'],
    ['SYS', 'Monitoring alerts on unusual patterns; cash transactions at or above GH₵50,000 are listed.'],
    ['COMP', 'Investigates; closes with a reason or files on FIC goAML and records the reference.'],
    ['LO CASH ACC COLL', 'Record complaints and other cases.'],
    ['COMP BM MD', 'Resolve cases in time: complaints and bureau disputes 10 days, data requests 21, data breaches 3.'],
  ]],
  ['6. Funding', 'Money lent to the company for a fixed term at a fixed rate by funders: shareholders, related companies and institutions under an agreement, never the public.', [
    ['ADMIN', 'Funding products (terms, rates, early-closing rate) and the withholding tax rate.'],
    ['CASH BM', 'Register the funder; capture the facility with the money received (receipt IR…).'],
    ['BM MD ADMIN', 'Approve (never their own), declining anything that is really a member of the public depositing money; approve early closings and changes at maturity.'],
    ['SYS', 'Interest falls due; maturity pays out or rolls over as instructed.'],
    ['CASH BM', '<b>Payouts due → Pay</b>: the payment advice (IP…) prints; the funder is texted.'],
  ]],
  ['7. Payroll and month-end', 'The books close only when the control accounts agree.', [
    ['SYS ACC', 'The 25th: the payroll is prepared, with collection shortages marked <i>From pay</i> deducted; the accountant checks it.'],
    ['MD ADMIN', 'Reviews; a second person approves it; the accountant records the payment.'],
    ['ACC', 'Open shortages and overages reviewed against <i>Cash shortages and overages</i> (5110).'],
    ['ACC', 'Control accounts, depreciation, loan loss provision, interest on cash collateral; SSNIT by the 14th and PAYE by the 15th of the next month.'],
    ['ACC', 'Checks <b>Software vendor bills</b>: the Paystack payment, its charge in <i>Bank charges</i>, prepaid software left.'],
    ['ACC', '<b>Close the month</b>; only an administrator can reopen it.'],
    ['REP COMP', 'Bank of Ghana returns and the credit bureau file; FIC filings.'],
    ['COMP', '<b>No deposit taking</b>: customers\' money held only as cash collateral, no new fixed deposits, every new funder a shareholder, related company or institution.'],
    ['MD RISK', 'Financial reports, staff performance and commission, borrowings from funders; the risk note. <b>Ask SikaDesk</b> for questions in plain words, where an administrator has switched it on.'],
    ['MD RISK BM', '<b>Dashboard → date box</b>: the last day of the month, to see the portfolio, PAR, arrears and defaulters as they stood then and compare with the month before (unpaid penalties left out).'],
    ['AUD', 'Samples from the <b>audit log</b>, which reads as plain sentences: filter by <b>Person</b>, <b>Activity</b> or customer, search a loan or receipt, see every text sent (number and message) and every customer affected, count it in <b>Summary</b> or the Excel workbook, start from the <b>Suspicious activity</b> suggestions; check four eyes, reversals with reasons, backdating, receipt numbers.'],
  ]],
  ['8. The SikaDesk bill, paid through Paystack', 'Variable-X receives the whole bill: Paystack\'s charge is added on top.', [
    ['SYS', 'From the 25th: the light-red <b>SikaDesk bill</b> card (administrators, MD, branch managers, accountants) shows this month so far.'],
    ['SYS', 'The 1st: the bill VX-<i>yyyymm</i> is raised (NIL during a yearly plan); administrators are texted. The card and the invoice show Paystack\'s charge on top and the <b>total to pay through Paystack</b>.'],
    ['ADMIN', '<b>Software vendor → Pay</b>: the bill, any late charge, Paystack\'s charge and <b>You pay</b>.'],
    ['ADMIN', '<b>Continue to Paystack</b>: pays by mobile money or card; Paystack emails a receipt to the company email.'],
    ['SYS', 'Confirms with Paystack that the exact amount was paid (on return, by Paystack\'s notice and every minute); only then marks the bill <b>PAID</b>.'],
    ['SYS', 'Posts: the bill to <i>Software subscription</i> (or <i>Prepaid</i> for a yearly plan), Paystack\'s charge to <i>Bank charges</i>, the total from the <i>Mobile money wallet</i>.'],
    ['ACC', 'Checks it at month-end. From the 13th, 5% of the bill is added each day while unpaid.'],
  ]],
  ['9. Keeping the system healthy', 'The IT administrator\'s routine; administrators can do it too.', [
    ['SYS', 'Nightly backup (01:15) and end of day (23:30).'],
    ['IT ADMIN', 'Checks the backups banner and last night\'s run; runs end of day by hand if needed.'],
    ['IT ADMIN', 'Unlocks accounts, resets two-step sign-in, switches leavers off the same day.'],
    ['BM ADMIN', '<b>Transfer customers</b> from a leaver to another officer.'],
    ['IT', 'Monthly restore test, recorded under Backups; review users and roles with the administrator.'],
  ]],
];

const CALENDAR = [
  ['Every day', 'BM reviews reminders at 07:00 · approvals (BM, MD, ADMIN) · COMP name matches, alerts, cases · CASH count and BM approval · BM daily accounts, with the 18:00 text of missed days · IT backups and end of day'],
  ['Every week', 'BM staff performance and arrears, open shortages and overages · ACC bank and MoMo reconciliation, supplier bills · RISK PAR movement (dashboard date box: this week against last)'],
  ['1st–12th', 'ADMIN pays the SikaDesk bill through Paystack (5% a day from the 13th)'],
  ['14th / 15th', 'ACC pays SSNIT / PAYE for last month'],
  ['25th', 'Payroll prepared with shortage deductions (ACC; second approver) · next SikaDesk bill card turns light red'],
  ['Month-end', 'ACC shortages, overages and 5110, control accounts, depreciation, provision, collateral interest, close · REP and COMP returns, bureau file, FIC filings · MD and RISK review · IT restore test'],
  ['Year-end', 'ACC year-end close · ADMIN reviews products, limits, roles, holidays, the SikaDesk yearly plan · COMP full KYC refresh of high-risk customers'],
];

const html = `<!doctype html><html><head><meta charset="utf-8"><title>SikaDesk workflow by role</title><style>
@page{size:A4;margin:14mm 13mm 16mm}
*{box-sizing:border-box}
body{font:10.2pt/1.45 Inter,"Helvetica Neue",Arial,sans-serif;color:#27262f;margin:0}
h1{font:700 26pt/1.1 "Arial Narrow",Arial,sans-serif;margin:10mm 0 3mm;color:#165ea6}
h2{font:700 15pt/1.2 "Arial Narrow",Arial,sans-serif;color:#165ea6;margin:7mm 0 1mm;break-after:avoid}
.lede{color:#5b5d6b;margin:0 0 3mm}
.cover{background:linear-gradient(120deg,#1c6fd6,#2185e5 45%,#0bc2d9);color:#fff;border-radius:10px;padding:9mm 10mm;margin-bottom:6mm}
.cover h1{color:#fff;margin:5mm 0 2mm}
.cover p{margin:1mm 0;color:#eef7ff}
.logo{background:#fff;border-radius:8px;padding:6px 12px;display:inline-block}.logo img{height:34px;display:block}
.chip{display:inline-block;color:#fff;border-radius:99px;padding:1px 7px;font-size:8.2pt;font-weight:600;margin:1px 0;white-space:nowrap}
table{border-collapse:collapse;width:100%}
th{font-size:8.5pt;text-align:left;color:#5b5d6b;border-bottom:1.5px solid #c9d3e3;padding:4px 6px}
td{border-bottom:1px solid #e3e6ee;padding:4.5px 6px;vertical-align:top}
tr{break-inside:avoid}
td.n{color:#165ea6;font-weight:700;text-align:center}
.roles td:first-child{width:30%}
.phase{break-inside:auto}
.note{background:#fff4e6;border-left:4px solid #c77700;border-radius:6px;padding:3mm 4mm;margin:4mm 0;font-size:9.5pt}
.pb{break-before:page}
footer{position:fixed;bottom:-10mm;left:0;right:0;font-size:8pt;color:#8a8d99;text-align:center}
</style></head><body>
<div class="cover"><div class="logo"><img src="${logo}" alt="Variable-X Solutions"></div>
<h1>SikaDesk workflow by role</h1>
<p>Who does what, step by step, in the micro-credit system by Variable-X Solutions. For First Time Grade Consult Ltd.</p>
<p><b>${EDITION}</b></p></div>
<h2>The twelve built-in roles</h2>
<p class="lede">Duties are split so that no one person can create, approve and pay out the same money. An administrator can change roles under Roles &amp; responsibilities; the menu always shows what your role allows.</p>
<table class="roles"><thead><tr><th>Role and reach</th><th>Responsible for</th></tr></thead><tbody>
${ROLES.map(([k, d]) => `<tr><td>${chip(k)}<br><span style="font-size:8.5pt;color:#5b5d6b">${R[k][2]}</span></td><td>${d}</td></tr>`).join('')}
</tbody></table>
<div class="note"><b>Four eyes everywhere.</b> The person who captures a loan, voucher, journal, bill, payroll, facility, waiver or cash count can never approve it, administrators included. Mistakes are reversed with a reason, never deleted, and every action is in the audit log. Whoever took a wrong payment (officer or cashier) asks to reverse it with the reason; a branch manager or administrator approves it.</div>
${PHASES.map(([t, l, rows], i) => `<section class="phase${i === 0 ? ' pb' : ''}"><h2>${t}</h2><p class="lede">${l}</p>${table(rows)}</section>`).join('')}
<section class="pb"><h2>10. The calendar</h2><p class="lede">When each role's recurring work falls.</p>
<table><thead><tr><th style="width:18%">When</th><th>Who and what</th></tr></thead><tbody>
${CALENDAR.map(([w, t]) => `<tr><td><b>${w}</b></td><td>${t.replace(/\b(ADMIN|IT|MD|BM|LO|CASH|COLL|ACC|COMP|RISK|REP|AUD)\b/g, (k) => chip(k))}</td></tr>`).join('')}
</tbody></table>
<div class="note">The full explanation of each role, with self-check questions, is in the document <i>SikaDesk roles and responsibilities: an expert guide</i>, and in the app under <b>Help → Role guides</b>.</div></section>
</body></html>`;

writeFileSync(OUT_HTML, html);
// Uses the installed Google Chrome; set CHROME_PATH to use another browser.
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' });
const page = await browser.newPage();
await page.setContent(html, { waitUntil: 'load' });
await page.pdf({ path: OUT_PDF, format: 'A4', printBackground: true, displayHeaderFooter: true, headerTemplate: '<span></span>',
  footerTemplate: '<div style="font-size:7.5pt;color:#8a8d99;width:100%;text-align:center">SikaDesk workflow by role · page <span class="pageNumber"></span> of <span class="totalPages"></span></div>',
  margin: { top: '14mm', bottom: '16mm', left: '13mm', right: '13mm' } });
await browser.close();
console.log(`Wrote ${OUT_PDF}`);
