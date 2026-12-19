---
title: Audit log
section: Administration
order: 13
routes: /admin/audit
who: Administrators, accountants, auditors (Audit log)
summary: Every sign-in, change and financial action in plain words: who did what, to which customer or loan, when, on which device and where.
perms: audit.view
---

## What it records

Every sign-in and every change or financial action: registering and editing customers, loan applications, approvals, pay-outs, repayments, reversals, settings, roles, transfers, corrections, imports, facilities… Nothing can be removed from it.

It also records **every report looked at** and **every download**: PDF, Excel or CSV of a report, statement, receipt or document. Choose **Activity** *Reports and exports* to see who looked at or downloaded what.

## Reading an entry

Entries are grouped by day, newest first. Each one is a plain sentence:

> **Kwasi Adabo** (Branch manager) took a repayment of GH₵350.00 on loan LN0000002 for Yaw Boakye (receipt RC00000002)

- The **time** is on the left; the **coloured label** on the right says what kind of activity it was: *Sign-in and security*, *Customers*, *Loans*, *Repayments and cash*, *Collateral*, *Funding*, *Accounting*, *Staff and payroll*, *Compliance*, *Text messages*, *Settings and set-up*, *Reports and exports* or *System*.
- Under the sentence, the first few details are shown in grey.
- Failed sign-ins and locked accounts are tinted red.

Click an entry to open it:

| Part | Shows |
|---|---|
| Details | Everything recorded, in words: amounts in cedis, dates as days, people and branches by name. An edit shows each changed item as *before → after*. Passwords and keys show only that they changed. |
| Open … | Goes to the loan, customer or other record. |
| Everything … did | Shows only that person's activity. |
| Device | e.g. *Phone · SM-A515F · Android 13 · Chrome 131*. |
| See where on the map | The device's own GPS position, with its accuracy. *Location not shared* if the user didn't allow it. |
| Technical details | For IT and auditors: the entry number, the action code (e.g. *repayment.create*), the record type and number, the IP address, and the details exactly as stored. |

## Filters

- **Search**: a loan number, receipt number, customer name or number, phone number or staff name.
- **Person**: one member of staff. Staff who have left show *(left)*.
- **Activity**: one kind of activity, from the list above.
- **From** / **To**: a range of days.

**Clear** removes all the filters. The number of matching entries shows on the right.

## Checking it has not been tampered with

Each entry is sealed into a chain within a minute of being written: it stores a fingerprint (hash) of its own contents and of the entry before it. If anyone changes or deletes an entry directly in the database, the fingerprints stop matching.

Press **Check integrity** to recompute the whole chain:

- **Green**: every sealed entry is unchanged and none is missing.
- **Red**: the first entry that no longer matches. Everything before it is intact. Report it to the board and keep an export as evidence.

Each check is itself recorded.

## Export

Choose **From** and **To** (and a person, activity or search if you want), then press **CSV** or **Excel**. The file has every matching entry in the period: *What happened* as the same plain sentence, the activity, the details in words, the user, device, the action code, the details as recorded, chain number and hash, for the external auditor or the Bank of Ghana. Each export is recorded.

> [!note]
> Device and location are reported by the user's own browser: treat them as evidence, not proof.
