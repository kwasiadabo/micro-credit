---
title: Vouchers & journals
section: Accounting
order: 3
routes: /accounting/journals, /accounting/journals/:id, /accounting/new/:kind
who: Accountants and administrators post; branch managers and accountants approve (never their own); others view
summary: Payment, receipt and transfer vouchers, manual journals, approval, attachments and reversal.
perms: accounting.view
---

## The list

Every entry in the general ledger: automatic postings from loans, collateral and facilities, and the vouchers and journals people enter. Tabs **All entries** and **Awaiting approval**; filter **From** / **To**; search by number, details, payee or reference.

Columns: **Date**, **No.** (JV…), **Kind** (disbursement, repayment, payment voucher…), **Details**, **Branch**, **Amount**, **Status** (posted, pending, rejected, reversed), **By**.

## New entries

From the [Accounting overview](help:accounting-overview): **Payment**, **Receipt**, **Transfer** or **Journal**.

| Kind | For | You enter |
|---|---|---|
| Payment voucher | Money out: rent, utilities, transport, a supplier paid without a bill. | **Date**, **Reference** (invoice, cheque or slip no.), **From** (cash, bank or MoMo account), the expense lines (**To** account, **Amount**, details), **Branch**. |
| Receipt voucher | Money in that isn't a loan or collateral transaction: other income, capital, a loan from a bank. | From whom, **To** (cash, bank or MoMo), the income/liability lines. |
| Transfer | Money moved between cash, bank and MoMo (e.g. banking the day's cash). | **From**, **To**, **Amount**. |
| Journal | Anything else: corrections, accruals, reclassifications. | Debit and credit lines that balance. |

**Branch**: which branch's books carry it; lines take it unless you change them. **Details** * describes it.

## Approval

- Payment, receipt and transfer vouchers **above the approval limit** wait for someone else's approval; below it they post at once. The limit is set in [Month-end & year-end → Settings](help:month-end).
- **Journals always wait for approval.**
- Branch managers approve their branch's vouchers within the limit; accountants and administrators approve any. **Never your own.**

Open an entry → **Approve** (posts it) or **Reject** (with a reason).

## An entry's page

Details (date, number, kind, narration, branch, who entered and approved it), the **Ledger lines** (account, branch, debit, credit), any attached document (upload the invoice or slip), and **Print** — vouchers print with sign-off boxes.

## Reversing

Nothing is deleted. **Reverse** → *Why is it being reversed?* → a new journal posts the mirror image; both stay in the books and link to each other. An automatic posting is corrected at its source (reverse the repayment, correct the loan…), not here.
