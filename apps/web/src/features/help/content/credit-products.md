---
title: Credit products
section: Administration
order: 1
routes: /products, /products/new, /products/:id
who: Administrators (Credit products)
summary: Every setting of a loan product: amounts and terms, interest method and rate basis, grace period, collateral, penalties, default threshold, allocation order, processing fee and other charges.
perms: products.manage
---

## The list

**Code**, **Name**, **Interest**, **Principal** range, **Instalments** range, **Grace**, **Frequencies**, **Processing fee**, **Other charges**, **Penalty**, **Status**. Changes apply to **new loans only**; existing loans keep the terms they were applied for.

## Product

| Field | Notes |
|---|---|
| Code | Blank: made from the name (e.g. *Teachers Salary Loan* → TSL). |
| Name *, Description | |
| Min principal / Max principal (GH₵) * | |
| Min instalments / Max instalments | |
| Frequencies | Daily, weekly, every two weeks, monthly — tick those allowed. |

## Interest

| Field | Options |
|---|---|
| Method | **Flat** (interest on the original amount; equal instalments — GH₵2,000 + GH₵520 over 12 months is 12 × GH₵210.00, odd pesewas on the last), **Reducing balance (equal instalments)**, **Reducing balance (equal principal)**. |
| Rate (%) * | |
| Rate basis | **Per year**, **per month**, **per period** (per instalment) or **per loan** (once on the amount). Reducing balance can't use per loan. |

> [!tip]
> "28% for 16 weeks" meaning 28% once on the amount needs **Flat** + **Per loan**: GH₵5,000 → GH₵1,400 interest, GH₵400 a week. Test with an application preview before using a new product.

## Cash collateral

**Collateral (% of the loan)**: paid into the customer's savings and locked before approval. **0 = no collateral** for this product. Frozen on each loan at application.

## Late payment & default

| Field | Means |
|---|---|
| Penalty | **None**; **Fixed amount once** per overdue instalment; **% once**; **% daily**; **% monthly** (of the overdue instalment). |
| Penalty amount (GH₵) / Penalty rate (%) | |
| Grace days | Days after the due date before a penalty applies. |
| Cap (% of instalment) | The most penalty an instalment can carry. |
| Defaulter after (days past due) | A loan this many days late is flagged a defaulter. |

## Repayment allocation order

The order a payment pays an instalment's parts: penalty, charges, interest, principal by default. Each component must appear exactly once.

## Processing fee

Choose whether the product has one: tick **Charge a processing fee on this product**, or leave it unticked for none.

| Field | Options |
|---|---|
| Charged as | **% of principal** (enter the **Fee rate**) or **Fixed amount** (enter the **Fee amount** in GH₵, the same on every loan). |

The fee is **deducted from the amount disbursed**: on a GH₵ 1,000 loan with a 2.5% fee the customer receives GH₵ 975 and still repays the full GH₵ 1,000 plus interest. The disbursement screen shows the amount to pay out. The fee can't take the whole of the smallest loan the product allows.

## Other charges

Insurance, admin or collection fees (the registration and software support fees are set in Company settings and don't go here):

| Field | Options |
|---|---|
| Name | |
| Type | **% of principal** or **Fixed amount** (Amount or Rate). |
| When charged | **Upfront deducted** (taken from the cash paid out), **Upfront paid** (paid by the customer at disbursement), **Capitalised** (spread evenly over the instalments), **Per instalment** (on every instalment; a % is of that instalment's principal plus interest). |

## Grace period before repayment

**Length** and **Unit** (days, weeks, months). Repayments start after it: the first payment is due one repayment period after it ends, moved off weekends and holidays. No interest is charged for the grace period.

**Save product**.
