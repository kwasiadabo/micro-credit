---
title: Customers
section: Customers & groups
order: 1
routes: /customers
who: Everyone who works with customers (officers see their own)
summary: The customer list: search, filters, downloading the list, assigning a loan officer, and verifying KYC in bulk.
perms: reports.view
---

## What it shows

Registered customers within your reach, newest first. Click a row to open the [customer page](help:customer-page).

| Column | Means |
|---|---|
| No. | Customer number (CUS…). |
| Name | First, other and last names, with the photo if taken. |
| Phone | Main phone. |
| Business | Business name, if any. |
| Branch / Officer | Where they bank, and their loan officer (*Unassigned* if none). |
| KYC | Pending, Verified or Rejected. |
| Status | Active, Inactive or Blacklisted. |
| Registered | Date registered. |

## Search and filters

- **Search** name, phone, customer number or ID number — every word must match, in any order.
- **Branch**, **Loan officer** (including **No officer (unassigned)**, and officers who have left, marked *(disabled)*), **KYC status**, **Status**.

## Buttons

- **New customer** → [Register a customer](help:customer-form).
- **Excel** / **PDF** → the customer list report with the filters chosen.
- **Verify all KYC** (administrators and branch managers) — see below.

## Assign customers to a loan officer

*Branch managers and administrators.* No loan can be booked until a customer has a loan officer.

1. Tick each customer to move. The box in the column heading ticks everyone on the page; ticks stay while you search or change page.
2. To move a whole portfolio, filter by the old officer, tick the page, then click **Select all … matching** to tick every page.
3. Click **Assign officer** (or **Clear** to start again).
4. Choose the **Loan officer** (same branch only). Keep **Move their open loans too** ticked so applications, approved and running loans — with their collections, arrears and follow-up — go with them. Closed loans keep the officer who handled them.
5. Add a **Reason** (optional, kept in the audit log) → **Assign**. The message says how many customers were assigned, how many loans moved and how many already had that officer.

For a bigger move use [Transfer customers](help:transfer-customers). When an officer leaves, an administrator can use the **Move customers** link under their name on [Users](help:users): it opens this list with all their customers ticked.

## Verify all KYC

*Administrators and branch managers (a manager affects only their branch).* Marks every pending customer **KYC verified** in one go.

> [!warning]
> Use it only when every pending identity has really been checked (for example after a branch-wide Ghana Card review). Bank of Ghana and FIC rules expect each identity to be checked.

1. **Verify all KYC**: the window shows how many will be verified and who is left as they are — blacklisted customers, KYC rejected, and anyone with a possible or confirmed sanctions or PEP match (deal with those one by one).
2. Give the **Reason** (at least 10 characters), tick *I confirm these customers' identities have been checked* → **Verify**. If the number changed meanwhile, you're asked to check again.

Only the KYC status changes; no Ghana Card check is recorded, so reports still show whose card was actually checked. The audit log keeps the reason and the list of customers.
