---
title: Audit log
section: Administration
order: 13
routes: /admin/audit
who: Administrators, accountants, auditors (Audit log)
summary: Every sign-in, change and financial action in plain words: who did what, which customers it affected, the texts it sent (number and message), when, on which device and where. Summary and Excel to analyse it.
perms: audit.view
---

## What it records

Every sign-in and every change or financial action: registering and editing customers, loan applications, approvals, pay-outs, repayments, reversals, settings, roles, transfers, corrections, imports, facilities… Nothing can be removed from it.

It also records **every report looked at** and **every download**: PDF, Excel or CSV of a report, statement, receipt or document. Choose **Activity** *Reports and exports* to see who looked at or downloaded what.

## Reading an entry

Entries are grouped by day, newest first. Each one is a plain sentence:

> **Kwasi Adabo** (Branch manager) took a repayment of GH₵350.00 on loan LN0000002 for Yaw Boakye (receipt RC00000002)

- The **time** is on the left; the **coloured label** on the right says what kind of activity it was: *Sign-in and security*, *Customers*, *Loans*, *Repayments and cash*, *Collateral*, *Funding*, *Accounting*, *Staff and payroll*, *Compliance*, *Text messages*, *Settings and set-up*, *Reports and exports* or *System*.
- Under the sentence: the **customers** it affected and the **text** it sent (*Text to 233…*, or *250 texts* for a broadcast), then the first few details in grey.
- Failed sign-ins and locked accounts are tinted red.

Text messages say where they went and what they said:

> **Ama Mensah** (Branch manager) texted Kofi Kukubor (CUS000048) on 233244123456: “Please call the office.”

> **Ama Mensah** (Branch manager) sent a broadcast text to 250 people: “Dear {name}, our office is closed on Friday.”

Click an entry to open it:

| Part | Shows |
|---|---|
| Details | Everything recorded, in words: amounts in cedis, dates as days, people and branches by name. An edit shows each changed item as *before → after*. Passwords and keys show only that they changed. |
| Customers affected | Each customer the activity touched, with their number and phone: the customer of the loan or account, a group's members, everyone moved or verified together, and everyone texted. **All activity** shows everything done to that customer. |
| Texts sent | Each text: the number, the customer, the message as it went out, and whether it was sent and delivered (or why not). A repayment shows its receipt text; a payout its notice; a broadcast every text. **Show all** lists the rest when there are many. |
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
- **Customer**: press **All activity** beside a customer in an entry, or **Audit trail** on the customer's page. It shows everything done to that customer, their loans, accounts and groups, and every text sent to them. Press **×** on the customer to go back to everyone.

**Clear** removes all the filters. The number of matching entries shows on the right.

## Summary

The **Summary** tab counts the entries that match the filters, to see at a glance who did what:

- **Entries**, **People**, **Days** and the **busiest day**.
- **By person**: how many things each person did, with their three main kinds of activity. Click a name to see their entries.
- **By activity group** and **Most common activities**: what was done most, and by how many people. Click a group to see its entries.
- **By day**: a bar for each day; point at one for its count.

Use the filters with it, for example one branch's cashier for a month, or *Text messages* for a week.

## Checking it has not been tampered with

Each entry is sealed into a chain within a minute of being written: it stores a fingerprint (hash) of its own contents and of the entry before it. If anyone changes or deletes an entry directly in the database, the fingerprints stop matching.

Press **Check integrity** to recompute the whole chain:

- **Green**: every sealed entry is unchanged and none is missing.
- **Red**: the first entry that no longer matches. Everything before it is intact. Report it to the board and keep an export as evidence.

Each check is itself recorded.

## Export

Choose **From** and **To** (and a person, customer, activity or search if you want), then press **CSV** or **Excel**. Each export is recorded.

**Excel** is a workbook to analyse, with filter buttons on every sheet:

| Sheet | One row for |
|---|---|
| About | The company, the filters, and the totals: entries, people, customers affected, texts sent. |
| Entries | Each entry: date, time, person, role, activity group, activity, *What happened*, the record, the customers affected, the amount, the numbers texted and the message, the details in words, device, IP address and location, then the action code, details as recorded, chain number and hash for the external auditor or the Bank of Ghana. |
| Text messages | Each text: who sent it, the activity, the kind of text, the number, the customer, the message and its status. |
| Customers affected | Each customer an entry affected, with who did it and what, to see everything done to a customer. |
| By person | Each person's entries, in each activity group. |
| By activity | How often each activity happened, and by how many people. |
| By day | Entries and people each day. |

**CSV** is the Entries sheet on its own. Amounts are in cedis; dates are real dates, so they sort and filter.

> [!note]
> Device and location are reported by the user's own browser: treat them as evidence, not proof.
