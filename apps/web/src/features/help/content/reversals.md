---
title: Reverse a payment taken in error
section: Lending
order: 7
who: Loan officers, cashiers and collections officers (ask); branch managers and administrators (approve)
summary: The whole process for a payment entered wrongly: asking to reverse with a reason, approval, what reversing does, when it is refused, and how reversals are watched.
---

A payment taken in error is never edited or deleted. It is **reversed** with a reason, and the correct payment is then posted again. The reversed payment stays on the loan, struck through, with who reversed it, when and why.

## Who does what

| Person | What they can do |
|---|---|
| **Loan officer, cashier, collections officer** | **Ask to reverse** a payment within their reach, with a reason (at least 5 characters). It always needs approval. |
| **Branch manager, administrator** | Approve or reject the requests on [Approvals](help:approvals). While *Second approver* is off they can also reverse directly; while it is on, someone else approves theirs. |
| **The person who asked** | Can't approve their own request, but can **Withdraw** it while it waits. |

## Step by step

1. Open the loan and go to the **Repayments** tab.
2. Next to the wrong payment click **Ask to reverse** (managers: **Reverse**), type the reason and send it.
3. The request waits: it shows in an amber box on the loan page, managers see it on **Approvals**, and it is counted in the next morning's review text to head office.
4. A branch manager or administrator approves it. Then:
   - the payment is cancelled, and the loan's balance and schedule are worked out again;
   - the accounting entries are reversed;
   - any extra held for the customer with that payment ([overpayment](help:overpayments)) is reversed with it;
   - the customer is texted that the receipt was cancelled as an error, with the new balance (*Payment reversal notices* in [Operations settings](help:operations-settings); switch it off there to stop these texts).
5. If money was really received but entered wrongly (wrong amount, wrong loan or wrong date), post the correct payment with **Post repayment**.

## When it is refused

- The extra held with the payment was already **refunded** or **moved to collateral**: that money has already been dealt with, so undoing the payment alone would leave the books wrong. The request box says so and can't be sent.
- The payment is outside the person's branch or reach.
- The day's books are closed for that date.

## Other kinds of payment

| Payment | How |
|---|---|
| **Group payment** | Reverse it from the group loan ([Groups](help:groups)): every member's part is reversed together. |
| **Previous-system payment** | **Reverse** on the loan's previous payments. No text is sent. |
| **Collateral payment** | Loan → **Security** tab → **Reverse** ([Fees and collateral](help:fees-and-collateral)). No text is sent. |
| **Expense or manual journal** | The accountant: **Vouchers & journals** → **Reverse**, with a reason ([Vouchers & journals](help:vouchers-journals)). |
| **Wrong loan terms** (amount, rate, dates) | Not a reversal: use [Correct loan](help:loan-corrections), or **Schedule → Edit instalments**. |

## How reversals are watched

- **[Audit log](help:audit-log)**: every request, approval and reversal, with the reason and the text sent to the customer.
- **Suspicious activity** (Audit log): many reversals by one person, and payments reversed within two days of being taken, above all by the person who took them.
- **Morning review text** at 07:00 to head office: how many payments were reversed the day before and their total, and how many reversals are waiting for approval.
