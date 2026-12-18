---
title: Payroll
section: Finance
order: 3
routes: /finance/payroll, /finance/payroll/:id
who: Accountants and administrators run it (Run payroll); auditors view (View payroll). Confidential.
summary: Employees, monthly payroll with PAYE and SSNIT, approval, payment, payslips, the monthly schedule and commission.
perms: payroll.view
---

> [!warning]
> Payroll is confidential: only those with *View payroll* see it (accountants, administrators, auditors by default). Branch managers don't.

## Employees

Tab **Employees** → add or open one:

| Field | Notes |
|---|---|
| Staff no. | Given automatically. |
| First name * / Last name * | |
| Branch, Position, Start date | |
| App account | The account they sign in with (one each; usually chosen on the [Users](help:users) screen). Apart from administrators, only active employees can use the app, so deactivating an employee or giving them an end date that has passed stops their account at once. Approved commission is added to the pay of the linked account. *Does not use the app* otherwise. |
| Ghana Card (TIN), SSNIT number | For the PAYE and SSNIT returns. |
| Phone, Bank, Account number, Mobile money | How they're paid. |
| Basic salary (GH₵ a month) * | |
| Allowances, Other deductions | Allowances are added to gross pay; other deductions (staff loan, welfare, union dues) come off after tax. |

## A month's payroll

Tab **Payroll months** → **Prepare payroll** for a month. It uses each active employee's current pay. For each: **Basic**, **Allowances**, **Gross pay**, **SSNIT employee** (5.5%), **Chargeable** income, **PAYE** (GRA bands), **Other deductions**, **Net pay**, and the **SSNIT employer** contribution. Approved officer commission for the month is added. A loan officer's collection shortage that was agreed to come from pay ([Daily accounts](help:daily-accounts) → Shortages) is deducted as *Collection shortage*, never more than leaves the net pay at zero; approving the payroll clears it (booked to Cash shortages and overages), discarding the payroll makes it owed again.

- A draft can be **discarded** and prepared again after changes.
- **Approve** (someone other than who prepared it): books the salary costs, PAYE, SSNIT and tier 2, and net pay owed.
- **Pay net salaries** → **Paid from** (bank or cash account), **Date**, **Reference** → **Record payment**: books the money paid out.
- **Payslips** print as PDF, one per page.

## The monthly schedule

On the **prepare day** (25th by default) the system prepares the month's payroll by itself (*Prepared by the monthly schedule*). Payroll staff are texted when it's ready, on **pay day** (28th) if it's still waiting, and on the reminder day (10th) of the next month to pay over **PAYE** (due the 15th) and **SSNIT** (due the 14th). A dashboard banner shows the next step. Change the days or switch it off in [Tax & payroll settings](help:tax-payroll-settings).

Commission approved after the 25th: discard the draft and prepare it again.

## Paying PAYE and SSNIT

Pay GRA and SSNIT with a [payment voucher](help:vouchers-journals) against the PAYE payable and SSNIT payable accounts. The **PAYE schedule** and **SSNIT contribution schedule** reports give the figures for the returns.
