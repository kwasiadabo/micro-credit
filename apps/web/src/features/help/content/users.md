---
title: Users
section: Administration
order: 3
routes: /admin/users
who: Administrators (Users)
summary: Staff accounts: only for active employees (administrators excepted); creating them, roles and branches, passwords, unlocking, two-step resets, and moving an officer's customers.
perms: users.manage
---

> Apart from administrators, **only active employees of the company can use the app**. Every other account belongs to an employee in the [Employees](help:employees) register. When the employee is deactivated or their end date passes, their account stops working at once — they are signed out and can't sign in again.

## The list

**Name** (with the employee's staff number and position under it), **Email** (their username), **Role**, **Branch**, **Last sign-in**, **Status**. *New password due* shows beside someone who hasn't yet chosen their own password.

*Not an employee — can't sign in* (or *Employee has left — can't sign in*) shows beside an account with no active employee. A note above the list says when there are any: open each one and choose the employee it is for, or untick **Active**.

## Add or edit a user

Add the person under [Employees](help:employees) first if they aren't there yet (an accountant or administrator does this).

| Field | Notes |
|---|---|
| Employee * | The active employee this account is for. Only employees without an account are offered — one account each. For a new user, choosing one fills in the name, email, phone and branch from the employee record. Optional only for the **Administrator** role. |
| Full name * | |
| Email * | Their username for signing in. |
| Phone | Needed for staff text messages and broadcasts. |
| Role * | See [Roles & responsibilities](help:roles). |
| Branch | Required for branch and portfolio roles. |
| Password | A first password. **Must choose their own password at first sign-in** is ticked by default. |
| Active | Untick to stop someone signing in (keep the account for the record). |

**Save** (it stays greyed out until an employee is chosen).

## Helping someone

- **Forgotten password**: open them → set a new password; they choose their own at next sign-in.
- **Locked out** (five wrong tries): **Unlock**.
- **Lost phone with two-step sign-in**: **Reset two-step** — check who is asking first. They set it up again at next sign-in.

## Sessions

**Sessions** on a user lists the devices they are signed in on. **End** one, or **Sign out everywhere** (for example when a phone is lost or stolen).

## Unused accounts and the access review

Staff accounts not signed into for 90 days (set in [Compliance settings](help:compliance)) are switched off at end of day and show **Disabled: unused**. Turn one back on with **Active** in the user's form. Administrators are never switched off automatically; they are flagged instead.

At least every quarter, open **Reports → User access review**. It lists every login with role, branch, two-step sign-in, last sign-in and open sessions, and flags accounts to look at. Check each against the staff list, correct what is wrong, then press **Record access review** here and say what was done. The report shows when the last review was recorded.

## When someone leaves

1. In [Employees](help:employees), give them a last day or untick **Active**: their account stops working straight away. You can also untick **Active** here (their history stays either way).
2. Loan officer: under their role, the **Move customers** link opens [Customers](help:customers) filtered to them with all their customers ticked → **Assign officer**; or use [Transfer customers](help:transfer-customers).

## Location

The first time someone opens SikaDesk, the browser asks to share location. Ask staff to **Allow** so their actions show where they were done. Field roles with *Location required* must allow it. Location works only on the secure (https) address.
