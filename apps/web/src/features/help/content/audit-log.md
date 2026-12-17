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
| Details | What changed — e.g. the before-and-after figures of a correction, the reason for a reversal. |
| Device | e.g. *Phone · SM-A515F · Android 13 · Chrome 131*, and the IP address. |
| Location | The device's own GPS position, with its accuracy; click to open the map. *Not shared* if the user didn't allow location. |

## Filters

**Action contains**, **Record type**, **From** / **To**.

> [!note]
> Device and location are reported by the user's own browser: treat them as evidence, not proof.
