---
title: End of day
section: Administration
order: 8
routes: /admin/eod
who: Administrators (Run end of day)
summary: The nightly run that marks overdue instalments, adds penalties and updates days late; running it by hand; equal instalments for older flat loans.
perms: eod.run
---

## What it does

Every night at **23:30**, for the business date:

- marks instalments past their due date as overdue;
- adds late-payment penalties as each loan's product sets them (never twice for the same day);
- updates each loan's outstanding, arrears, days late and PAR bucket;
- flags loans past their product's default threshold as defaulters;
- checks promises to pay (kept or broken);
- takes susu commission for cycles that ended;
- makes investment interest and maturities fall due, makes rollovers, and sends maturity reminders.

It's safe to run again for the same date: nothing is charged twice.

## Running it by hand

**Business date** (today by default) → **Run end of day**. Use it if the nightly run failed or the server was down.

## Recent runs

**Business date**, **Status** (completed, running, failed with the error), **Loans processed**, **Penalties accrued**, **New defaulters**, **Started**, **Triggered by** (system or a person).

> [!warning]
> If the dashboard's *last end-of-day run* isn't yesterday, days late, arrears and penalties are out of date. Run it here and tell whoever runs the server if it keeps failing.

## Equal instalments for older flat loans

Flat loans now have equal instalments: GH₵2,000 + GH₵520 over 12 months is 12 × GH₵210.00, where older loans show 209.99 with 210.11 at the end.

1. **Check loans** lists running flat loans still on the uneven split (**Loan**, **Instalments**, **Before**).
2. **Yes, recalculate** gives them equal instalments. Each keeps its total principal and interest, due dates, charges and penalties, so what the customer owes doesn't change; payments already made are applied again.

Check that last night's [backup](help:backups) exists first.
