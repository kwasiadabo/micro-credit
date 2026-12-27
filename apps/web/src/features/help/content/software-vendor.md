---
title: Software vendor
section: Administration
order: 12
routes: /admin/vendor
who: Administrators pay; accountants view
summary: The monthly SikaDesk bill from Variable-X Solutions, its price bands, paying through Paystack (mobile money or card, Paystack's charge added), the yearly plan (12 months for 10) and the report.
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

- **Bill for <month>**: the latest invoice line by line: the *SikaDesk plan* (band and active loans), any *discount*, *extra texts* (texts above the allowance × the price each), the **bill**, any **late charge to date** and **to pay today**. Below it, its status: **Paid** (date, Paystack charge and reference), **Not paid yet** (due date and days left), **Not paid: N days late**, or **Nothing to pay**. Older unpaid bills are listed with the total owing today. **Pay** and **Invoice** are here too.
- **<This month> so far**: next month's bill if the month ended today: the band for today's active loans, the discount and the extra texts so far. A note shows when you're above your band but not yet for 3 months.
- **Yearly plan**: the offer (12 months for the price of 10, at today's plan), a yearly invoice waiting to be paid or confirmed, or the months a paid one covers. See [The yearly plan](help:software-vendor#the-yearly-plan).
- **SikaDesk price bands**: the table above, with this month's band marked.

## Alerts on screen

Administrators, branch managers and accountants see the **SikaDesk bill** card on the dashboard, in **light red**:

- **From the 25th of each month**: this month's bill so far, so you can get the money ready.
- **From the 1st**, when the bill is raised: the bill to pay, with **Paystack's charge** added and what that comes to (e.g. *+ Paystack charge GH₵19.89 (1.95%) = GH₵1,019.89 to pay*), its due date (the 12th) and how to pay. It stays after the 12th while unpaid, marked late.
- **Once the bill is paid** (Paystack has confirmed the payment), the card comes off the dashboard until the next 25th.

The card also shows the yearly offer, or the months your yearly plan covers. While a bill waits to be paid, a banner shows on **every screen**: amber with the due date (it can be hidden for the day), and **red once late**, when it can't be hidden. Branch managers see the amounts only; administrators pay it here.

## The monthly invoice

On the **1st of each month** an invoice is raised for the previous month: **the plan fee** plus any **extra texts** (below). Its number is **VX-** and the month (e.g. *VX-202612* for December 2026). Administrators see it on the dashboard and are texted (on the 1st, two days before it's due, and on the first day it's late).

The list: **Month** (with the invoice number), **Plan** (fee and active loans), **Extra texts**, **Bill**, **Due by** (the 12th), **Late charge**, **To pay / paid**, **Status**. Bills from before the monthly plan show *loans × fee* instead.

**Invoice** on a row opens the invoice PDF: from Variable-X Solutions to the company, the plan line, any discount and extra texts, any late charge, and the total. While it's unpaid, the total is followed by **Paystack charge** (the rate) and **Total to pay through Paystack**, worked out on the day it's opened (a late charge raises both). Once paid, it shows what was paid, with Paystack's charge and the payment reference. It also says how to pay. It also shows the yearly offer.

## Extra texts

Your band includes a number of texts every month (see [Messages](help:messages)). Texts never stop when they run out: the ones above the allowance are added to the month's invoice as **extra texts × the price each** (normally GH₵0.05). **This month so far** includes the extra texts sent so far.

## Paying

Bills are paid through **Paystack**, Variable-X's payment service, by **mobile money or card**, **by the 12th**.

1. **Pay** on the bill (administrators). The window shows the bill, any late charge to date, **Paystack's charge** and **You pay**, the total.
2. **Continue to Paystack**: Paystack's secure page opens. Pay by mobile money (approve the prompt on the phone) or by card.
3. Paystack brings you back to the Software vendor page, which shows the result. Paystack also emails a receipt.

The bill is marked **Paid** as soon as Paystack confirms the payment. There is nothing to enter and nothing to wait for from Variable-X.

> [!note]
> Paystack keeps a small charge on every payment. It's **added to what you pay**, so Variable-X receives the whole bill. It's shown before you pay, on the invoice and in the report, and is booked to *Bank charges*.

- **Approved a mobile money prompt but the page still says it's being checked?** It can take a minute. The page checks again every few seconds, and SikaDesk keeps checking in the background. Don't pay again.
- **The payment failed or you closed Paystack's page?** The bill stays due: press **Pay** again.
- **Paid twice by mistake** (two Paystack pages open at once)? The bill is paid once. Variable-X is told about the second payment and refunds it.

From the **13th, 5% of the bill is added each day** until it's paid; the dashboard banner turns red.

## The yearly plan

Pay for **the whole year at once** and pay for only **10 months** (2 months free). Under **Yearly plan**:

1. **Ask for a yearly invoice** (administrators). It's priced at **today's monthly plan × 10**, and that price holds for the 12 months even if you move up a band. Its number is **VX-Y** and the month you asked for it (e.g. *VX-Y202612*).
2. **Pay** it through Paystack **within 12 days**, as above. There's no late charge. If it isn't paid by its date, **the offer lapses** and billing stays monthly. You can ask again later at the plan then. **Withdraw** takes back a yearly invoice you won't pay. It's on the Yearly plan card and beside the invoice in the **Bills** list. SikaDesk asks you to confirm first; the invoice is then cancelled, nothing is owed for it, and the monthly bills carry on. Only an unpaid invoice can be withdrawn: if you've already paid it through Paystack, wait for the payment to be confirmed instead.
3. Its **12 months start from the month it is paid** (or after a yearly plan already running). For those months the monthly bill charges only **extra texts above the allowance**, shown as *Plan paid in the yearly plan*.

## In the books

- **Monthly plan**: *Software subscription* (expense). Extra texts go to *Communication*, any late charge to *Software support late charges*, and Paystack's charge to *Bank charges*. The total is paid from the *Mobile money wallet*.
- **Yearly plan**: paid into **Prepaid software subscription** (1320, an asset). As each covered month's bill is raised, **a twelfth** moves to *Software subscription*; the last month takes any rounding left. In the cash flow statement it counts as an expense paid.
- Support fees collected from customers before the monthly plan (in *Software support fees payable*) are cleared first by the next plan payment.

## The report

**Report: paid, owing and prepaid** on the Bills card opens **Software vendor bills** ([Reports](help:reports-catalogue)): every bill raised in a period with the plan, extra texts, late charge, what was paid, Paystack's charge, when and with which payment reference. Above it: billed and paid in the period, Paystack charges, owing today, the **prepaid balance left** and the months the yearly plan covers. Download it as PDF or Excel.
