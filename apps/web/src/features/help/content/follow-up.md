---
title: Arrears follow-up
section: Cash & collections
order: 5
routes: /followup
who: Loan officers, cashiers, branch managers, administrators (Log arrears follow-up)
summary: Working arrears: last contact, promises to pay, next steps, recovery officers and arrears notices by SMS.
perms: followup.log
---

## What it shows

Loans in arrears with the **Last contact**, any **Promise** to pay, the **Next step**, **Arrears**, **Days late** and **Officer**.

## Views

| View | Loans |
|---|---|
| Due today | With a promise or next step falling today. |
| Never contacted | In arrears with no follow-up logged. |
| Assigned to me | Where you are the recovery officer. |
| All in arrears | Everything. |

Narrow by days late: **Any days late**, **Over a week late**, **Over 30 days (PAR30)**, **Over 90 days**.

## Logging contact

**Log** on a row (or **Follow-up** on the loan page):

| Field | Notes |
|---|---|
| What happened | Call, Visit, SMS, Letter, Note, or Promise (to pay). |
| Outcome | Reached, No answer, Switched off, Wrong number, Promised, Paid, Refused, Not found, Travelled, Other. |
| Promised date * / Promised amount * | When they promise to pay. |
| Next follow-up | When to try again. |
| Notes | What the customer said. |

## Promises to pay

At end of day the system checks every promise that has fallen due: **kept** if the promised amount was paid by the date, otherwise **broken**. Promise reminders are texted to the customer on the morning they fall due (they wait on [Messages](help:messages) for review like other reminders).

## Recovery officer

*Branch managers and administrators (Assign recovery officers).* On a loan's Follow-up tab choose a **Recovery officer** to take over chasing it; *Not assigned* means the loan officer follows up.

## Arrears notice by SMS

**Send arrears notice by SMS** texts the customer how many days overdue they are and the amount unpaid. Automatic arrears notices on the days set in [Operations settings](help:operations-settings) also go out each morning.

## MoMo request

From the loan, send a payment prompt to the customer's MTN phone ([Loan actions](help:loan-actions#momo-request)).
