---
title: Software vendor
section: Administration
order: 12
routes: /admin/vendor
who: Administrators pay; accountants view
summary: The monthly SikaDesk bill from Variable-X Solutions, its price bands and recording its payment.
perms: vendor.billing
---

## How SikaDesk is charged

One **monthly fee**, set by the number of **active loans** (loans with money still owed) on the last day of the month. Each band includes a number of texts.

| Active loans | Monthly | Texts included |
|---|---|---|
| Up to 150 | GH₵450 | 1,200 |
| 151 – 300 | GH₵600 | 2,500 |
| 301 – 499 | GH₵725 | 4,000 |
| 500 – 749 | GH₵950 | 6,000 |
| 750 – 1,000 | GH₵1,200 | 8,000 |
| 1,001 – 1,500 | GH₵1,450 | 12,000 |
| Over 1,500 | Enterprise, agreed (from GH₵1,800) | Agreed |

- You move **up** a band only after **3 months in a row** above its limit, so one busy month costs nothing extra. You move **down** as soon as you're back.
- Any discount agreed with Variable-X Solutions is shown on the bill.
- Customers pay no software fee: their registration fee is the company's own income.

## What you owe this month

At the top of the page:

- **Bill for <month>**: the latest invoice line by line: the *SikaDesk plan* (band and active loans), any *discount*, *extra texts* (texts above the allowance × the price each), the **bill**, any **late charge to date** and **to pay today**. Below it, its status: **Paid** (date and MoMo reference), **Not paid yet** (due date and days left), **Not paid: N days late**, or **Nothing to pay**. Older unpaid bills are listed with the total owing today. **Record payment** and **Invoice** are here too.
- **<This month> so far**: next month's bill if the month ended today: the band for today's active loans, the discount and the extra texts so far. A note shows when you're above your band but not yet for 3 months.
- **SikaDesk price bands**: the table above, with this month's band marked.

## Alerts on screen

Administrators, branch managers and accountants see the **SikaDesk bill** card on the dashboard: what is to pay now and this month's bill so far. While a bill waits to be paid, a banner shows on **every screen**: amber with the due date (it can be hidden for the day), and **red once late**, when it can't be hidden. Branch managers see the amounts only; administrators pay it here.

## The monthly invoice

On the **1st of each month** an invoice is raised for the previous month: **the plan fee** plus any **extra texts** (below). Its number is **VX-** and the month (e.g. *VX-202612* for December 2026). Administrators see it on the dashboard and are texted (on the 1st, two days before it's due, and on the first day it's late).

The list: **Month** (with the invoice number), **Plan** (fee and active loans), **Extra texts**, **Bill**, **Due by** (the 12th), **Late charge**, **To pay / paid**, **Status**. Bills from before the monthly plan show *loans × fee* instead.

**Invoice** on a row opens the invoice PDF: from Variable-X Solutions to the company, the plan line, any discount and extra texts, any late charge, the total to pay (or what was paid, with the MoMo reference) and how to pay.

## Extra texts

Your band includes a number of texts every month (see [Messages](help:messages)). Texts never stop when they run out: the ones above the allowance are added to the month's invoice as **extra texts × the price each** (normally GH₵0.05). **This month so far** includes the extra texts sent so far.

## Paying

1. Pay the amount shown by **mobile money to 050 000 8001** (Variable-X Solutions) **by the 12th**.
2. **Record payment** → **MoMo transaction ID** * and **Paid on**.

From the **13th, 5% of the bill is added each day** until it's paid; the dashboard banner turns red.

In the books the plan goes to the *Software subscription* expense, extra texts to *Communication* and any late charge to its own expense. Support fees collected from customers before the monthly plan (in *Software support fees payable*) are cleared first by the next plan payment.
