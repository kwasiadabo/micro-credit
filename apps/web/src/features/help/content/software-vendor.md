---
title: Software vendor
section: Administration
order: 12
routes: /admin/vendor
who: Administrators pay; accountants view
summary: The monthly SikaDesk bill from Variable-X Solutions, its price bands, paying (a receipt number from SikaDesk, confirmed by Variable-X), the yearly plan (12 months for 10) and the report.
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

- **Bill for <month>**: the latest invoice line by line: the *SikaDesk plan* (band and active loans), any *discount*, *extra texts* (texts above the allowance × the price each), the **bill**, any **late charge to date** and **to pay today**. Below it, its status: **Paid** (date, MoMo reference and the confirmed receipt), **Waiting for the vendor to confirm** (paid, receipt entered), **Not paid yet** (due date and days left), **Not paid: N days late**, or **Nothing to pay**. If Variable-X did not confirm a payment, its reason is shown in red. Older unpaid bills are listed with the total owing today. **Record payment** and **Invoice** are here too.
- **<This month> so far**: next month's bill if the month ended today: the band for today's active loans, the discount and the extra texts so far. A note shows when you're above your band but not yet for 3 months.
- **Yearly plan**: the offer (12 months for the price of 10, at today's plan), a yearly invoice waiting to be paid or confirmed, or the months a paid one covers. See [The yearly plan](help:software-vendor#the-yearly-plan).
- **SikaDesk price bands**: the table above, with this month's band marked.

## Alerts on screen

Administrators, branch managers and accountants see the **SikaDesk bill** card on the dashboard, in **light red**:

- **From the 25th of each month**: this month's bill so far, so you can get the money ready.
- **From the 1st**, when the bill is raised: the bill to pay, its due date (the 12th) and how to pay. It stays after the 12th while unpaid, marked late.
- **After you record the payment**, it still shows, as *waiting for Variable-X to confirm*.
- **Once Variable-X confirms the payment**, the card comes off the dashboard until the next 25th.

The card also shows the yearly offer, or the months your yearly plan covers. While a bill waits to be paid, a banner shows on **every screen**: amber with the due date (it can be hidden for the day), and **red once late**, when it can't be hidden. Branch managers see the amounts only; administrators pay it here.

## The monthly invoice

On the **1st of each month** an invoice is raised for the previous month: **the plan fee** plus any **extra texts** (below). Its number is **VX-** and the month (e.g. *VX-202612* for December 2026). Administrators see it on the dashboard and are texted (on the 1st, two days before it's due, and on the first day it's late).

The list: **Month** (with the invoice number), **Plan** (fee and active loans), **Extra texts**, **Bill**, **Due by** (the 12th), **Late charge**, **To pay / paid**, **Status**. Bills from before the monthly plan show *loans × fee* instead.

**Invoice** on a row opens the invoice PDF: from Variable-X Solutions to the company, the plan line, any discount and extra texts, any late charge, the total to pay (or what was paid, with the MoMo reference and the receipt number) and how to pay. It also shows the yearly offer.

## Extra texts

Your band includes a number of texts every month (see [Messages](help:messages)). Texts never stop when they run out: the ones above the allowance are added to the month's invoice as **extra texts × the price each** (normally GH₵0.05). **This month so far** includes the extra texts sent so far.

## Paying

1. Pay the amount shown by **mobile money to 050 000 8001** (Variable-X Solutions) **by the 12th**.
2. **Record payment** → **MoMo transaction ID** * and **Paid on**.

SikaDesk gives the payment a **receipt number** (e.g. *VXR-2612-K7M4QP*) from this month's **receipt register**. At the start of each month the system issues a batch of these numbers. Each is used once, and Variable-X can see every number issued. The bill now shows **Confirming**: the money has left and late charges stop at the payment date.

Variable-X gets a text with the payment details, the receipt number and a **link**. The link shows that the receipt number came from your SikaDesk, together with the amount, MoMo ID and date. Variable-X checks its mobile money for the payment, then **confirms** or **refuses** it through the link (or its vendor console). It's reminded daily while a payment waits 2 days or more. The bill counts as **paid** once confirmed.

> [!warning]
> Enter the MoMo transaction ID exactly as it appears on the payment message: that's what Variable-X looks for.

If Variable-X **refuses** the payment (for example, no money arrived with that MoMo ID), the bill is **due again**, with the reason shown in red. The payment is taken out of the books, and administrators get a text. The receipt number stays in the register marked *refused*. Check with Variable-X, then record the payment again: it gets a new receipt number.

From the **13th, 5% of the bill is added each day** until it's paid; the dashboard banner turns red.

## The yearly plan

Pay for **the whole year at once** and pay for only **10 months** (2 months free). Under **Yearly plan**:

1. **Ask for a yearly invoice** (administrators). It's priced at **today's monthly plan × 10**, and that price holds for the 12 months even if you move up a band. Its number is **VX-Y** and the month you asked for it (e.g. *VX-Y202612*).
2. Pay it by mobile money **within 12 days** and record it with the MoMo ID, as above: it gets a receipt number and Variable-X confirms it. There's no late charge. If it isn't paid by its date, **the offer lapses** and billing stays monthly. You can ask again later at the plan then. **Withdraw** takes back a yearly invoice you won't pay.
3. Its **12 months start from the month you record the payment** (or after a yearly plan already running). For those months the monthly bill charges only **extra texts above the allowance**, shown as *Plan paid in the yearly plan*.

If Variable-X refuses a yearly payment, its months are no longer covered and their unpaid monthly bills get the plan fee back.

## In the books

- **Monthly plan**: *Software subscription* (expense). Extra texts go to *Communication*, and any late charge to *Software support late charges*.
- **Yearly plan**: paid into **Prepaid software subscription** (1320, an asset). As each covered month's bill is raised, **a twelfth** moves to *Software subscription*; the last month takes any rounding left. In the cash flow statement it counts as an expense paid.
- A payment Variable-X refuses is reversed, together with any twelfths already moved.
- Support fees collected from customers before the monthly plan (in *Software support fees payable*) are cleared first by the next plan payment.

## The report

**Report: paid, owing and prepaid** on the Bills card opens **Software vendor bills** ([Reports](help:reports-catalogue)): every bill raised in a period with the plan, extra texts, late charge, what was paid, when and with which receipt. Above it: billed and paid in the period, waiting for confirmation, owing today, the **prepaid balance left** and the months the yearly plan covers. Download it as PDF or Excel.
