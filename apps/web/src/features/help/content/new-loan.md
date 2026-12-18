---
title: New loan application
section: Lending
order: 3
routes: /loans/new
who: Loan officers, branch managers, administrators (Apply for loans)
summary: Taking an application: the borrower, product and terms, affordability, guarantor, the schedule preview, and collateral the customer already has.
perms: loans.apply
---

## Before you start

- The customer must be registered and **assigned to a loan officer**. If they are unassigned, a warning shows and **Submit for approval** stays greyed out: choose their officer first (Edit customer → Loan officer, or [Customers](help:customers) → tick → **Assign officer**). This applies to every loan, each member of a group loan and top-ups.
- A customer with a possible sanctions or PEP name match can't borrow until compliance decides.
- If the product requires a **guarantor** and the customer has none on file, you can add one right on this page.
- For amounts from the credit bureau threshold, record a **credit bureau check** on the customer page (with written consent).

## Borrower

Type at least 2 letters of the name, phone or customer number and pick the customer. **Change** picks another. Starting from a customer's page fills this in.

## Loan terms

| Field | What to enter |
|---|---|
| Credit product * | The product. Its limits (amount, instalments, frequencies) apply. |
| Principal (GH₵) * | The amount lent, within the product's range. |
| Repayment frequency * | Daily, weekly, every two weeks or monthly — as the product allows. |
| Number of instalments * | Within the product's range. |
| First payment date (optional) | Leave blank: it is calculated from the product's grace period (one repayment period after the grace period ends, moved off weekends and holidays). |
| Purpose | What the money is for, e.g. *Restock provisions shop*. |

## Loan officer's recommendation

Optional here: **Recommended**, **Recommended for a smaller amount** or **Not recommended**, and why. It can be given later on the loan's **Assessment** tab. A loan not recommended is approved only with a written reason; Compliance settings can require a recommendation before any individual loan is approved.

## Affordability

| Field | Means |
|---|---|
| Income a month (GH₵) | Taken from the customer's record; change it if needed. |
| Expenses a month (GH₵) | Living and business expenses. |
| Other lenders a month (GH₵) | Repayments to other lenders. Blank = from the credit bureau check. |

The box shows what share of income the repayments take. It turns red above the **debt-to-income limit** (50% by default): the loan can still be applied for, but the approver must give a written reason. If income isn't entered, affordability isn't checked and the approver sees that.

## Guarantor

Choose one of the customer's guarantors (required by some products; the box then shows **Guarantor \***). **Submit for approval** stays greyed out until one is chosen.

- **Add guarantor** opens a small form: **Full name \***, **Phone \***, **Relationship**, **ID number**, **Occupation**, **Address** → **Save guarantor**. The guarantor is added to the customer's record (seen on their [customer page](help:customer-page), and offered for later loans) and chosen for this loan.
- When the product needs a guarantor and the customer has none, the form opens by itself as soon as the product is chosen.
- If the customer has exactly one guarantor, they are chosen for you.

## Schedule preview

On the right: every instalment with its due date, principal, interest, charges, total and balance, plus the **APR** (interest and every fee, per year) and the total cost of credit. Choose a product and enter the principal to see it.

Below it, an amber note shows what the customer must pay **before approval**: the registration fee and cash collateral if the product requires it.

### Collateral the customer already has

If the product needs collateral and the customer has money free in their collateral account (for example collateral released from a repaid loan), or this is a top-up of a loan that holds collateral, a green note says how much they already have and asks them to use it — with a **collateral top-up** for the rest if needed. The choice is made when the fees are recorded ([Fees and collateral](help:fees-and-collateral)).

## Take the fee and collateral now

If you can take payments and a fee or collateral applies, a **Fee & collateral** box appears under Affordability. Tick **Take the payment now**, choose the **Method** (and **Reference** for MoMo, transfer or cheque) and, if offered, whether to use the collateral the customer already has. The button becomes **Submit and record payment**: the application and the payment (dated today, receipt **UP…**) are saved together, and the loan is ready for approval. If the payment fails, nothing is saved. Leave the box unticked to record the payment later on the loan page.

## Submit

If the customer's KYC isn't verified yet, an amber note says so: you can still submit, but the loan can't be approved or paid out until a manager verifies their identity.


Click **Submit for approval**. The loan is created as **Pending** with a loan number. Then:

1. Print the **key facts statement**, **offer letter** and **loan agreement** from the loan's **Cost & documents** tab and have the customer sign.
2. The cashier records the fee and collateral (unless it was taken with the application).
3. A manager approves; the cashier disburses.

## Top-up applications

From a running loan's **Top up** action, the page title reads *Top-up loan application* and shows roughly what settles the current loan today (after the rebate on interest not yet due). On payout the new loan first pays off the old one; the customer receives the rest. See [Loan actions](help:loan-actions#top-up).

> [!note]
> The product's terms (rate, charges, penalties, collateral %) are frozen on the loan at application. Later product changes don't affect it.
