---
title: Employees
section: Administration
order: 2.5
routes: /employees
who: Accountants and administrators capture staff (Manage employees); managing directors and auditors view (View employees).
summary: The staff register: capturing people, their job and branch, linking their app account, and ending employment when they leave. Pay is kept under Payroll.
perms: employees.view
---

The register of everyone who works for the company. It stands on its own: capturing a person here doesn't need, or show, their pay.

> [!note]
> Apart from administrators and IT administrators, **only current employees can use the app**. Capture the person here first, then create their account under [Users](help:users).

## The list

Tabs **Current**, **Left or inactive** and **All**, and a search box (name, staff number, position, branch, phone, account email). Each row shows **Staff no.**, **Name** and position, **Branch**, **Started**, **App account** and **Status** (*Employed*, *Left* with the last day, or *Inactive*). Those who also see payroll get a **Basic pay** column, with *Not set* for someone whose pay hasn't been entered yet.

## Add or edit an employee

**New employee**, or click a row:

| Field | Notes |
|---|---|
| Staff no. | Blank gives the next EMP number. |
| First name * / Last name * | |
| Branch, Position | Blank branch means head office. |
| Phone, Email | Choosing this employee for a new account on the Users screen fills these in. |
| Ghana Card (TIN), SSNIT number | Used for the PAYE and SSNIT returns. |
| Start date | Payroll includes them from this month. |
| Last day | Fill in when they leave. |
| Active | Untick to switch the person off at once. |
| App account | The account they sign in with, one each. Usually chosen on the [Users](help:users) screen instead. |

## When someone leaves

Give them a **Last day** (or untick **Active**). From the day after, their app account stops working and they are signed out everywhere; their history stays. If they held customers, [transfer them](help:transfer-customers) to another officer. Payroll stops including them after the month of their last day.

## Pay

Salary, allowances, deductions and bank or mobile money details are confidential and kept under [Payroll](help:payroll#pay), where only those with *Run payroll* change them. Someone whose pay isn't set yet is left out of the payroll, and the Payroll page says so.

## Who can do what

- **Manage employees** (accountants and administrators by default): capture and edit people, and end their employment. An administrator can give it to another role, such as an HR officer, under [Roles & responsibilities](help:roles): that role then captures staff without seeing pay.
- **View employees** (also managing directors and auditors): see the register.
- The IT administrator creates accounts but can't capture employees, so nobody can both make up a person and give them a way in.
- Every change is in the [audit log](help:audit-log).
