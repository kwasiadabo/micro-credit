---
title: Auditor
section: Role guides
order: 6
who: Auditors (internal or external)
summary: Read everything, change nothing: where to look for evidence.
roles: AUDITOR
---

## Your access

You see every branch — loans, customers, books, payroll, compliance and the audit log — and can print and export, but you cannot create, change, approve or delete anything. Buttons for actions are hidden from you, and the server refuses them.

## Where to look

| To check | Go to |
|---|---|
| Who did what, when, from which device and where | [Audit log](help:audit-log) |
| Every receipt issued, and the total received | [Receipts](help:receipts) |
| Loans: portfolio, PAR, arrears, defaulters, disbursements, write-offs | [Reports](help:reports-catalogue) |
| Customers, balances, statements | [Reports](help:reports-catalogue), [customer page](help:customer-page) |
| Vouchers and journals with their approvers | [Vouchers & journals](help:vouchers-journals) |
| Ledger against records (control checks) | [Accounting overview](help:accounting-overview) |
| Trial balance, income statement, balance sheet | [Financial reports](help:financial-reports) |
| Payroll runs and payslips | [Payroll](help:payroll) |
| Name matches, suspicious reports, cash transactions, collateral | [Compliance](help:compliance) |
| Facilities, payouts, withholding tax | [Facility reports](help:reports-catalogue#funding) |
| Collection shortages and overages: paid back, from pay, written off, refunded or kept | Ledger account *Cash shortages and overages* (5110), [audit log](help:audit-log) |

## Reading the audit log

- Each entry is a plain sentence, e.g. *Kwasi Adabo (Branch manager) approved loan LN0000002 for Yaw Boakye*, grouped by day with a label for the kind of activity.
- Under each entry are the customers it affected and the text it sent. Texts show the number and the message as it went out, and whether it was delivered.
- Click an entry for the details in words, every customer affected, every text sent, a link to the loan or customer, the device (e.g. *Phone · SM-A515F · Android 13 · Chrome 131*) and the location if the user allowed it. **Technical details** shows the action code, IP address and the details exactly as stored.
- Use **Person** and **Activity** to follow one member of staff, or one kind of work such as *Repayments and cash*; **Search** finds a loan, receipt, customer or staff name. **All activity** beside a customer (or **Audit trail** on their page) shows everything done to that customer.
- **Suspicious activity** suggests what to look into: failed sign-ins, anything done from 20:00 to 06:00, at weekends or on public holidays, quick or frequent reversals, texts switched off or phone numbers changed before money moved, many downloads, write-offs and waivers, access changes and far-apart sign-ins. Each says why it matters and what to check, with **See the entries**. They are suggestions, not proof.
- **Morning review text**: at 07:00 head-office staff who can see the audit log are texted a summary of the day before (payments reversed, reversals waiting for approval, Suspicious activity findings), on the phone number on their user account. Nothing is sent on a quiet day; an administrator can switch it off under [Operations settings](help:operations-settings) → Text messages.
- **Summary** counts the matching entries by person, activity and day. **Excel** gives the same counts plus a sheet of every text sent and every customer affected, ready to filter or pivot.
- Device and location are reported by the user's own browser: treat them as evidence, not proof.
- Corrections keep their before-and-after figures in the details.

## Tips

- Every reversal keeps the original and a reason; compare reversals against the person who posted the original.
- Look for the four-eyes rule: the approver of a loan, voucher, bill, payroll or facility must differ from the person who captured it.
