---
title: Roles & responsibilities
section: Administration
order: 4
routes: /admin/roles
who: Administrators (Roles); those with Users can view
summary: What each kind of staff member may do and how much they see; changing roles and creating new ones.
perms: roles.manage, users.manage
---

## The list

Every role, how far it reaches, how many people hold it, how many responsibilities it has, and a **Location** badge if location is required.

## Changing a role

Open it and tick or untick **responsibilities**. They're grouped — Customers, Loans, Cash and collections, Collateral, Facilities, Accounting and finance, Reports and oversight, Compliance, Administration — each with a short explanation. **All** and **None** work per group. Unsaved additions show in green, removals in red.

| Setting | Means |
|---|---|
| Name *, Code, Description | Code made from the name (e.g. *Credit analyst* → CA). |
| Reach | **Whole company** (every branch), **Their branch**, or **Their own customers** (a portfolio, like a loan officer — can be given customers). |
| Location required | Tick for field roles (on for Loan officer). Holders see *Turn on location to continue* until their device shares its position, and can't record payments or change anything without a position less than 15 minutes old. Viewing isn't affected. |

**Save**. People on the role are signed out once and get the new menu when they sign back in. Every change is in the audit log.

## New role

**New role** → name it, choose **Start from** to copy the closest existing role (or *Nothing (empty role)*), then add or take away what differs. Assign it to people on [Users](help:users).

A role that may approve loans needs an **approval limit** in [Operations settings](help:operations-settings) before it can approve anything.

## Safeguards

- Built-in roles can be changed but not removed.
- A role still held by someone can't be removed or switched off (*Move its users to another role first*).
- You can't take user or role management away from your own role (*Your own role must keep this*), and at least one active user always keeps both.

## Main responsibilities

| Group | Responsibilities |
|---|---|
| Customers | See customers, loans and money (every role but the IT administrator); register and edit customers; verify customers (KYC); solidarity groups; record credit bureau checks. |
| Loans | Apply; approve or reject (within the limit); disburse; restructure, top up, settle, request waivers; approve waivers; write off; correct disbursement dates (correct loans); record and release collateral. |
| Cash and collections | Post repayments (and ask to reverse them); reverse repayments; take officers' daily accounts; clear and cancel cheques; backdate transactions; log follow-up; assign recovery officers; MTN MoMo; text messages; broadcasts. |
| Collateral | Open accounts; payments in and refunds; fixed deposits still running; interest runs; collateral products. |
| Facilities | View; register funders and capture facilities; approve facilities, early closings and changes; pay payouts; funding products. |
| Accounting and finance | View the books; post vouchers; approve vouchers and cash counts; count cash; chart, opening balances, period close; re-open a period; payroll view and run; officer commission; software vendor bill and payment. |
| Reports and oversight | Reports and dashboards; staff performance; Ask SikaDesk; audit log. |
| Compliance | Report a suspicion; view and manage compliance; credit bureau file. |
| Administration | Users; roles; branches; company settings; bank accounts; calendar; credit products; operations settings; end of day; data import; backups. |
