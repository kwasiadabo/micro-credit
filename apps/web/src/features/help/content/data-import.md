---
title: Data import
section: Administration
order: 10
routes: /admin/import
who: Administrators (Data import)
summary: Bringing customers, collateral balances, running loans and their payment history over from an old system; fixing imported interest rates.
perms: data.import
---

## Steps, in order

Export each list from the old system, copy it into the template (any column order), **Check**, compare the totals with the old system's reports, then **Import**. Every file is checked before anything is saved.

1. **Customers** — names, phone, ID, branch, loan officer… A Ghana Card number already registered, or repeated in the file, is listed as an error on its row.
2. **Collateral balances** — each customer's collateral balance.
3. **Loans in progress** — each running loan with its terms, dates, amount repaid so far or balance still owed, and any cash collateral (which must be covered by the customer's free collateral — import collateral first). Each gets a new loan number; the old one is kept.
4. **Payment history** (optional) — the old system's individual payments on imported loans: old loan number, payment date, amount, and the old receipt number and method if known. They list the loan's *amount repaid before the import* one payment at a time on its Repayments tab; balances don't change. A file is refused if a loan's payments add up to more than it was imported as having repaid, if a payment is dated after the import, or if it was already imported.

Take a [backup](help:backups) before a large import. After importing, the accountant opens the books ([Opening balances](help:opening-balances)).

## Fix imported interest rates

For loans uploaded with the rate as a fraction (0.26 instead of 26):

1. Choose the **Branch** and **Rates below (%)** (imported rates under this are treated as fractions). The list shows each loan's rate, total to repay and balance owed, before and after.
2. **What the upload gave**:
   - **The upload gave the amount repaid so far** — kept; the balance rises.
   - **The upload gave the balance still owed** — kept; the extra interest counts as repaid before the import.

> [!warning]
> If the upload had an amount-repaid column, choose **amount repaid**: choosing balance owed counts interest the customer never paid as paid.

3. Tick the loans, give the **Reason** (at least 10 characters) → **Fix now**. Each rate is multiplied by 100 and the loan is corrected: schedule rebuilt, payments applied again, account adjusted; penalties stay as imported. A loan can't be fixed twice. A loan fixed the wrong way is put right with [Correct loan → Repaid before the import](help:loan-corrections).
