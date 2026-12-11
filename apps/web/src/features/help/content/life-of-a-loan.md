---
title: The life of a loan
section: Getting started
order: 5
who: Everyone
summary: Every step from registering a customer to closing the loan, who does each, and what the system does in between.
---

## The steps

| # | Who | Step | Chapter |
|---|---|---|---|
| 1 | Loan officer | **Register the customer**: profile, Ghana Card, phone, income, guarantor, photo. The name is screened against sanctions and PEP lists. | [Register a customer](help:customer-form) |
| 2 | Branch manager | **Verify the identity** (Ghana Card in person and with the NIA). Never the person who registered them. | [The customer page](help:customer-page) |
| 3 | Loan officer | **Apply**: product, amount, frequency, instalments, affordability, guarantor, purpose. The schedule, APR and cost of credit are shown. | [New loan application](help:new-loan) |
| 4 | Cashier | **Fees & collateral**: registration fee, software support fee, and cash collateral if the product requires it. Receipt UP…. | [Fees and collateral](help:fees-and-collateral) |
| 5 | Branch manager (head office above the limit) | **Approve** — only once the fees are paid, never by the person who captured it. Above the debt-to-income limit or without a required bureau check, a reason or the check is needed first. | [Approvals & disbursement](help:approvals) |
| 6 | Cashier | **Disburse**: cash, cheque, bank transfer, MoMo or into savings. The repayment schedule starts; the customer is texted. | [Approvals & disbursement](help:approvals) |
| 7 | Cashier / loan officer | **Collect** repayments; each goes to the oldest instalment first. Receipts RC…. | [Loan repayment](help:loan-repayment), [Collections](help:collections) |
| 8 | Loan officer / branch manager | **Follow up** arrears: calls, visits, promises to pay, MoMo requests, waivers, restructures. | [Arrears follow-up](help:follow-up) |
| 9 | System | **Close**: paid in full, the loan closes and its cash collateral is released into free savings. | — |

## What happens every night

At 23:30 the **end-of-day** run (see [End of day](help:end-of-day)):

- marks instalments past their due date as overdue;
- adds late-payment penalties as the product sets them;
- updates each loan's days late, arrears and portfolio-at-risk bucket;
- flags loans past their product's default threshold as defaulters;
- checks promises to pay (kept or broken);
- takes the susu commission at the end of each cycle;
- makes investment interest and maturities fall due.

A repayment updates its own loan straight away; the overnight run brings everything else up to date. The dashboard's heading line says when it last ran.

## Statuses a loan passes through

| Status | Means |
|---|---|
| Pending | Applied for; waiting for fees and approval. |
| Approved | Approved; waiting to be paid out. |
| Rejected | Not approved (the fee is kept; collateral goes back to free savings). |
| Active | Paid out and being repaid. |
| Closed | Fully repaid (or settled early, or topped up). |
| Written off | Uncollectable; taken off the books. Later recoveries can still be recorded. |
| Restructured | Replaced by a new loan on new terms. |

## Other paths a loan can take

- **Top up**: a new, larger loan that first pays off the old one. See [Loan actions](help:loan-actions).
- **Settle early**: pay everything today, with a rebate on interest not yet due.
- **Restructure**: a new loan for the balance on new terms; arrears are carried as a charge.
- **Write off**: any collateral held is applied first; the rest comes off the books.
- **Correct loan**: an administrator fixes a loan booked with the wrong amount, rate, term or dates. See [Correct a loan](help:loan-corrections).
