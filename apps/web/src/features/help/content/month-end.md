---
title: Month-end & year-end
section: Accounting
order: 8
routes: /accounting/close
who: Accountants and administrators (period close); re-opening needs Re-open a closed period
summary: The loan loss provision, closing a period, year-end, and the book-keeping settings.
perms: accounting.view
---

## Month-end checklist

1. Make sure [end of day](help:end-of-day) has run for the last day of the month.
2. Check the control accounts on the [Accounting overview](help:accounting-overview).
3. [Bank reconciliation](help:bank-reconciliation) for each bank account.
4. [Fixed assets](help:fixed-assets) → run depreciation.
5. **Loan loss provision** (below).
6. Collateral interest ([Collateral → Interest](help:savings#interest)); [payroll](help:payroll) approved and paid.
7. Download the [credit bureau file](help:compliance#credit-bureau-file) and produce the Bank of Ghana returns.
8. **Close the period** (below).

## Loan loss provision

Required provision = principal outstanding in each loan class × its rate. **Loan classes: first day past due of each** sets where each class starts — OLEM from day 1, substandard 31, doubtful 61, loss 91 by default (Bank of Ghana); each must start later than the one before. The classes drive this provision and the *BoG: loan classification and provisioning* report. **Provision rates (% of principal outstanding)** default to 1%, 5%, 25%, 50%, 100% — check them against the current Bank of Ghana guidance for your licence tier.

The page shows, per **Branch**, the **Required** provision, what is **Held**, and the **Adjustment**. Run it at each month-end, after end of day: an increase is charged to *Loan loss provision expense*; a decrease releases it. Write-offs are charged against the allowance.

## Close a period

**Close through** a date → confirm. Nothing more can be posted dated on or before it: automatic postings dated in a closed period move to the next day with a note; manual entries are refused. Re-opening needs the *Re-open a closed period* responsibility (administrators).

## Year-end

Moves the year's income and expenses to **retained earnings** (per branch) and closes the year. The year's income statement still shows its figures. Run it once, after the last provision and adjustments for the year. The first year-end is available after the current financial year ends.

## Settings

| Setting | Means |
|---|---|
| Financial year starts in | The month the financial year begins. |
| Vouchers above this need approval (GH₵) | Payment, receipt and transfer vouchers above it wait for a second person. |
