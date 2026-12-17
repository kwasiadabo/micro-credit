---
title: Audit log
section: Administration
order: 13
routes: /admin/audit
who: Administrators, accountants, auditors (Audit log)
summary: Every sign-in, change and financial action: who, when, what, on which device and where.
perms: audit.view
---

## What it records

Every sign-in and every change or financial action: creating and editing customers, loans, payments, reversals, approvals, settings, roles, transfers, corrections, imports, investments… Nothing can be removed from it.

It also records **every report viewed** (*report.view*) and **every export** — PDF, Excel or CSV of a report, statement, receipt or document (*report.export*) — with the report, the filters used and the format. Choose **Record type** *Report* to see who looked at or downloaded what.

## Columns

| Column | Means |
|---|---|
| When | Date and time. |
| User | Who did it (or the system). |
| Action | e.g. *loan.approve*, *repayment.reverse*, *settings.update*. |
| Record | The type and number of the record changed. |
| Details | What changed. An edit shows each changed field as *field: old → new*; other actions show what was recorded, e.g. the reason for a reversal. Passwords and keys show only that they changed. |
| Device | e.g. *Phone · SM-A515F · Android 13 · Chrome 131*, and the IP address. |
| Location | The device's own GPS position, with its accuracy; click to open the map. *Not shared* if the user didn't allow location. |

## Filters

**Action contains**, **Record type**, **From** / **To**.

## Checking it has not been tampered with

Each entry is sealed into a chain within a minute of being written: it stores a fingerprint (hash) of its own contents and of the entry before it. If anyone changes or deletes an entry directly in the database, the fingerprints stop matching.

Press **Check integrity** to recompute the whole chain:

- **Green**: every sealed entry is unchanged and none is missing.
- **Red**: the first entry that no longer matches. Everything before it is intact. Report it to the board and keep an export as evidence.

Each check is itself recorded (*audit.verify*).

## Export

Choose **From** and **To** (and a **Record type** if you want), then press **CSV** or **Excel**. The file has every entry in the period with its user, details, device, chain number and hash, for the external auditor or the Bank of Ghana. Each export is recorded (*audit.export*).

> [!note]
> Device and location are reported by the user's own browser: treat them as evidence, not proof.
