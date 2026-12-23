---
title: Loan repayment
section: Cash & collections
order: 2
routes: /loan-repayment
who: Loan officers (their customers), cashiers and branch managers (their branch), administrators
summary: Find a customer with a running loan and take their payment; Amt due coloured by whether it is late.
perms: repayments.post
---

## What it shows

Only customers with a **running loan** within your reach — a loan officer sees just their own customers. Columns: **Customer** (name, number, phone), **Loan**, **Amt due**, **Balance**.

### Amt due

What the customer owes **now**, worked out from the schedule as of today. Its colour says whether it is late:

| Colour | Means | Shows |
|---|---|---|
| Red | Overdue | The overdue amount plus anything due today, and how many days late. |
| Amber | Due today, nothing late | Today's instalment. |
| Green | Nothing due yet | The next instalment and its date. |

**Payments on any day.** A repayment is taken on any day once the loan is paid out, including before the first instalment is due: it goes to the first instalment and is counted as paid in advance. The same goes for **Post repayment** on the loan's page, **Record group payment**, **MoMo request** and payments sent from [Field collections](help:field-app). To pay off a whole loan early with the rebate on interest not yet due, use **Settle early** on the loan's page instead.

## Taking a payment

1. Type part of the name, phone, customer number or loan number to find the customer.
2. Click **Take payment**. (The statement icon beside it opens the customer's **Loan statement** — every payment so far and the balance — to check before taking the money.)
3. Tap **Arrears** or **Full settlement** to fill in the amount, or type it.
4. Choose the **Method** (cash, mobile money, bank transfer, cheque, collateral), add the **Reference** if there is one, and the **Payment date** (today; more than three days back needs *Backdate transactions*).
5. **Post repayment**.

The payment goes to the oldest instalment first; the receipt (RC…) is kept under [Receipts](help:receipts); the customer is texted.

## A payment is never recorded twice

- Pressing **Post** twice, or a slow network sending it again, records it **once**, with one receipt.
- After a payment the screen refreshes at once (Arrears, Collections, the loan), so a paid loan doesn't stay on the list.
- The same amount again on the same loan for the same day within 10 minutes, or a MoMo/bank reference already used, stops with **This looks like a payment already recorded** and the earlier receipt. Choose **Don't record it**, or **Record it as well** if the customer really paid again. Collateral payments and refunds and group loan repayments work the same way.

> [!note]
> The old address *Repayments* now opens [Receipts](help:receipts). This page is **Loan repayment** in the menu.
