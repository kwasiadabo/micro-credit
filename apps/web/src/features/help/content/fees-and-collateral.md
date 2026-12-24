---
title: Fees and collateral
section: Lending
order: 7
who: Cashiers, loan officers, branch managers, administrators
summary: The registration fee, cash collateral before approval, collateral the customer already has, collateral on running loans, reversing it, applying it and releasing it.
perms: loans.apply, loans.approve, loans.disburse, repayments.post
---

## What every applicant pays before approval

| Item | Set where | Notes |
|---|---|---|
| Registration fee | [Company settings](help:company-settings) | Income; not refunded if the application is rejected. Every applicant, each member of a group loan too. |
| Cash collateral | Each [credit product](help:credit-products) (% of the loan) | 0% means none. Paid into the customer's collateral and **locked** until the loan is repaid or rejected. |

The **Approve** button stays greyed out until these are recorded.

## Record fee & collateral

Loan page (pending) → **Record fee & collateral**.

1. The box lists the registration fee and cash collateral (with its %) and the **total to receive**.
2. Choose **Method**: cash, mobile money, bank transfer, cheque, or **From the customer's collateral** (takes the fee from collateral and locks collateral where it already is — needs enough free collateral).
3. **Payment date** and **Reference** (for MoMo, transfer or cheque).
4. **Record**. Receipt **UP…** is issued, kept under [Receipts](help:receipts); the loan can now be approved.

### Take it with the application

On the [new loan application](help:new-loan), when a fee or collateral applies, the **Fee & collateral** box lets you take the payment straight away: tick **Take the payment now**, choose the **Method** (and **Reference** for MoMo, transfer or cheque), then **Submit and record payment**. It is dated today, with the same receipt **UP…**. If the payment can't be taken (for example not enough free collateral), nothing is saved: fix it, or untick the box and record it later on the loan page.

### When the customer already has collateral

If the customer has money **free in their collateral account** (often collateral released from a loan they repaid), or the application **tops up a loan** that holds collateral, the banner and the box say so, and **Use the GH₵… the customer already has as collateral for this loan** is ticked.

- The box then shows *Less collateral the customer already has*, the **collateral top-up to collect** (if the new loan needs more), and the **total to receive now** — the fees plus the top-up only.
- Collateral held on the loan being topped up **moves** to the new loan. If the top-up is rejected, it goes back to the old loan.
- Untick the box to collect the full collateral in cash instead.
- The receipt shows the split and counts only money received now.

## Collateral on an approved or running loan

For a loan paid out (or brought over from the old system) without its collateral: loan → **Security** tab → **Add cash collateral**.

| Field | Notes |
|---|---|
| Amount (GH₵) * | |
| How it was paid | Cash, mobile money, bank transfer, cheque: the money goes into collateral and is locked. **From the customer's collateral (lock money already saved)**: locks that much of what they've saved (only if free). |
| Date received | |
| Reference | e.g. MoMo transaction ID. |

**Record collateral** issues a receipt number. You can add more than once; each is listed under **Collateral payments added to this loan**.

## Reverse a collateral payment recorded in error

*Branch managers and administrators.* Security tab → *Collateral payments added to this loan* → **Reverse** → reason (at least 5 characters) → **Reverse GH₵…**. Loan officers and cashiers see **Ask to reverse** instead: a branch manager or administrator approves it on [Approvals](help:approvals#reversals-restructures-and-write-offs).

- Paid in cash, MoMo, bank or cheque: the amount comes out of the customer's collateral again and its accounting entry is reversed, as if it had never been taken. If the money was really received, pay it back.
- Locked from collateral: the money is simply unlocked and stays in collateral.
- The payment stays listed, crossed out, with who reversed it, when and why.
- Collateral already used to pay the loan can't be reversed: reverse that repayment first.
- Collateral paid **with the registration fee** isn't reversed this way: reject the application instead (the collateral returns to free collateral).

## Where collateral goes

| Event | Collateral |
|---|---|
| Recorded | Locked in the customer's collateral (shown as *Held as collateral*). It can't be refunded. |
| Application rejected | Released to free collateral (the fee is kept). |
| Loan fully repaid | Released to free collateral. |
| Customer falls behind | A manager can **Apply collateral** to the loan. |
| Write-off | Any held is applied first. |
| Restructure | Stays locked against the new loan. |

The customer page's **Collateral** card shows each loan's cash collateral: *Not paid yet*, *Held as collateral*, *Applied to the loan* or *Released*. [Compliance → Collateral](help:compliance) and the **Cash collateral** report list every loan's.

## Other security (items)

Vehicles, land documents, equipment pledged as well as cash: Security tab → **Add item** — type, description, registration/plot/serial number, owner, the loan it secures, market and forced-sale value, valuation date and valuer, insured until, documents held and where they're kept. A manager **Releases** it when the loan is repaid, or marks it **Sold to recover** a debt.
