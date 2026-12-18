---
title: Roles and what each can see
section: Getting started
order: 4
who: Everyone; administrators change roles
summary: Built-in roles, reach, the responsibilities each holds, and the four-eyes rule.
---

## Roles, responsibilities and reach

Each user has one **role**. A role has:

- **Responsibilities** (permissions): what its holders may do, e.g. *Approve or reject loans*, *Post repayments*, *Run payroll*. The menu shows only screens a responsibility allows, and the server refuses everything else.
- **Reach** (scope): how much of the company they see — **Whole company**, **Their branch**, or **Their own customers** (a portfolio, like a loan officer).
- Optionally **Location required**: holders must share their device's location to record anything.

Administrators manage roles under [Roles & responsibilities](help:roles); the built-in roles below are where SikaDesk starts, and your company may have changed them.

## The four-eyes rule

Duties are split so that no single person can create, approve and pay out the same money. **The person who captures something is never the person who approves it.** This applies to loans, vouchers and journals, supplier bills, payroll, waivers, reversals, restructures and write-offs (while *Second approver* is on in Operations settings), officer commission, investments, early closings and maturity changes, and customer identity verification.

## Built-in roles

| Role | Reach | Main responsibilities |
|---|---|---|
| Administrator | Whole company | Everything: settings, products, users and roles, approvals at any size, compliance decisions, data import, backups, software vendor. |
| Branch manager | Their branch | Register and verify customers, approve loans up to their limit, disburse, reverse repayments, waivers, write-offs, restructures, follow-up assignment, cash counts and branch vouchers, investments approval, text messages and broadcasts, backdating. |
| Loan officer | Their own customers | Register customers, apply for loans, collect repayments (also offline), log follow-up, record collateral items and credit bureau checks, MoMo requests. Location required. |
| Cashier | Their branch | Fees and collateral, disbursements, repayments, savings deposits and withdrawals, fixed deposits, cheque clearing, cash count, investors and investment payouts. |
| Accountant | Whole company | Books, vouchers and journals, bank reconciliation, month-end, payroll, suppliers, tax returns, Bank of Ghana returns, savings interest runs, credit bureau file. |
| Auditor | Whole company, read only | Reports, books, payroll, compliance records, audit log. Cannot create, change, approve or delete anything. |
| IT administrator | Whole company | Runs the system: users, roles, branches, company settings, calendar, end of day, backups, audit log. Sees no customers, loans or money, and approves, pays or posts nothing. Give it to whoever looks after the system, so the Administrator role is only for those who need business powers too. |
| Managing director | Whole company | Reports, the books, payroll, staff performance, compliance records and the audit log; approves loans (within the limit set for the role), waivers and investments; Ask SikaDesk. |
| Compliance officer | Whole company | Name matches, watchlists, suspicious reports, KYC decisions, enhanced due diligence, cases and complaints, credit bureau file, compliance settings, audit log. |
| Risk manager | Whole company, read only | Reports, the books, staff performance, compliance records, Ask SikaDesk, audit log. |
| Collections officer | Their branch | Arrears and follow-up, taking repayments (MoMo too), logging complaints and suspicions. |
| Regulatory reporting officer | Whole company, read only | Reports, the books and Bank of Ghana returns, the credit bureau file, staff performance, investments. |

Every role but the IT administrator has **See customers, loans and money**; a role given any business responsibility gets it automatically.

**Reports → Roles and permissions** prints every permission against every role, with each role's reach and how many people hold it: the segregation of duties on one page for the board, the auditors or the Bank of Ghana.

> [!note]
> The full, current list of responsibilities and which role holds each is on [Roles & responsibilities](help:roles). It always shows your company's settings, including roles created since installation.

## Approval limits

A role that may approve loans needs an **approval limit** in [Operations settings → Approval limits](help:operations-settings): the largest loan (or group loan total) it may approve alone. Branch managers start at GH₵10,000; administrators and the managing director have no limit. Above a role's limit the loan goes to someone with a higher limit (head office). From the **credit committee** amount (GH₵50,000 by default) two different people must approve.

## Backdating

Recording a transaction dated more than three days in the past needs the **Backdate transactions** responsibility (branch managers and administrators by default). This stops counter staff quietly entering old dates.

## When roles change

When an administrator saves a role, everyone on it is signed out once and gets the new menu when they sign back in. Every change is in the [audit log](help:audit-log).
