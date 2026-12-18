---
title: IT administrator
section: Role guides
order: 7
who: IT administrators
summary: Keeping the system running (users, roles, branches, end of day, backups) without any view of customers or money.
roles: IT_ADMIN
---

## Your job in SikaDesk

You keep SikaDesk running: staff accounts, roles, branches, company details, the calendar, the nightly end of day and backups. You see **no customers, loans or money**, and you cannot approve, pay or post anything. That separation is deliberate: the person who creates accounts should not also be able to move money.

Unlike other staff, you don't need to be an active employee to sign in.

## Every day

- **Dashboard**: a red **Backups need attention** banner means the last backup failed or is too old. Open [Backups](help:backups) and act.
- **[End of day](help:end-of-day) → Recent runs**: last night's run must have finished. It marks overdue instalments, adds penalties and updates days late; if it failed, run it by hand.
- **Lock-outs**: five wrong passwords or codes lock an account for 15 minutes. [Users](help:users) → **Unlock**; for a lost phone, **Reset two-step**.

## When staff join, move or leave

1. The accountant (or an administrator) captures the person under [Employees](help:employees) first. You create accounts but can't capture employees, so nobody can both make up a person and give them a way in.
2. [Users](help:users) → **New user**: role and branch. A loan officer must also be given customers by the branch manager.
3. Someone moves branch: change the branch on their user. Someone leaves: **switch the account off the same day**, and ask the branch manager to [transfer their customers](help:transfer-customers).

## Roles

[Roles & responsibilities](help:roles) shows every permission and who holds it. Saving a role signs out everyone on it once, so warn them first. You can't take user or role management away from your own role, and one active user always keeps both. See [Roles and access](help:roles-and-access).

## Every month

- Record a **restore test** under [Backups](help:backups): prove a backup can be restored and note how long it took.
- Review users with the administrator: nobody who has left, nobody with more than their job needs.
- Read the [audit log](help:audit-log) for sign-ins at odd hours or from unexpected devices.

## Rules

- Never share an account, and never give yourself a business role to get a job done: ask a business user.
- Every change you make is in the audit log.
