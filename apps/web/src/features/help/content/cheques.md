---
title: Cheque register
section: Cash & collections
order: 7
routes: /cheques
who: Everyone with Reports; cashiers clear, managers cancel
summary: Disbursement cheques: issued, cleared or cancelled; clearing them, cancelling them and issuing a replacement.
perms: reports.view
---

## What it shows

Every cheque issued to pay out a loan — a loan paid with several cheques has a row for each: **Cheque no.**, **Date**, **Payee**, **Amount**, **Drawn on** (company bank account), **Loan**, **Customer**, **Status**, and when it was **Cleared / cancelled**.

Tabs: **Issued** (not yet cleared), **Cleared**, **Cancelled**, **All**. Filter by **Bank account** and **Cheque date from / To**; search by cheque number, payee or loan number.

## Clearing

*Cashiers, branch managers, administrators.* When the bank pays a cheque: **Clear** on its row (or tick several and clear them together; the box in the heading ticks every issued cheque) → **Cleared on** date → **Mark cleared**.

## Cancelling

*Branch managers and administrators.* For a cheque that won't be paid (lost, misspelt, stale): **Cancel** → **Reason** (e.g. *Payee name misspelt*). The money goes back to the bank in the books and the loan shows the customer **has not been paid** that cheque's amount until a replacement is issued. When a loan was paid with several cheques, only the cancelled one is affected; the others stand.

## Issuing a replacement

Loan page → Details → Disbursement cheques → **Issue replacement** on the cancelled cheque's row (it is for that cheque's amount): **Draw on** (bank account), **New cheque number**, **Cheque date**, **Payee name** → issue. The loan's payout is restored.

> [!tip]
> The **Cheques disbursed** report lists the same with totals, as PDF or Excel.
