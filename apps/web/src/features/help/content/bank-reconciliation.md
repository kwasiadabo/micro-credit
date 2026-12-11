---
title: Bank reconciliation
section: Accounting
order: 5
routes: /accounting/bank
who: Accountants and administrators (View the books; posting needs Post vouchers)
summary: Loading the bank statement, matching it to the books, and recording bank charges and interest.
perms: accounting.view
---

## Choose the account

**Bank account**, the **As at** date and the **Statement closing balance**. The page shows the book balance and the difference still to explain.

## Load the statement

**Load bank statement**: download the statement from internet banking as **CSV** and choose the file, or paste it. It needs a header row with **Date**, **Description**, **Reference** and either **Amount** (negative for money out) or **Debit** and **Credit** columns.

## Match

The **Statement** tab lists each line, matched or not.

- **Match automatically** pairs statement lines with ledger entries of the same amount and close date.
- **Match** on a line: choose the ledger entry with the same amount. *No unmatched entry in the books has this amount* means it's probably something the books don't have yet.
- **Unmatch** undoes a pair.

## Record what the books don't have

Bank charges, interest earned, direct debits: **Record bank item in the books** → the account (e.g. Bank charges), details → it posts a journal and matches the line.

## Not through the bank yet

**Not through the bank: payments** and **Deposits**: book entries the bank hasn't shown yet (cheques not presented, deposits in transit). With these, the statement closing balance and the book balance reconcile.
