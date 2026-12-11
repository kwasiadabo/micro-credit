---
title: Suppliers & bills
section: Finance
order: 1
routes: /finance/bills, /finance/bills/new, /finance/bills/:id
who: Accountants and administrators post; a second person approves above the limit; others with View the books see
summary: Suppliers, bills with VAT and levies, approving and voiding bills, and paying suppliers with withholding tax.
perms: accounting.view
---

## Tabs

**Bills** (with **Due**, **Total**, **Owed**, **Status**), **Suppliers**, **Payments** (**Payment**, **Supplier**, **Paid from**, **Bills settled**, **Withheld**, **Paid**).

## Suppliers

**New supplier**: **Name** *, **TIN**, **Withholding tax** category (what they supply decides the rate deducted when paying them — goods, works, services…), **Phone**, **Email**, **Address**, **Bank** and **Account number**, **Mobile money**.

## A new bill

**New bill** — enter the invoice as received:

1. **Supplier** *, **Invoice number**, **Bill date**, **Due date**, **Branch**.
2. **Lines (before tax)**: **Description** (e.g. *Office cleaning, December*), the expense or asset **Account**, **Amount**.
3. Tick the taxes charged: **VAT** and the levies (**NHIL**, **GETFund**) at the rates in [Tax & payroll settings](help:tax-payroll-settings). The total shows.
4. Save. Bills above the approval limit wait for a second person; others post at once.

Posting: Dr expense (and VAT recoverable if the company is VAT-registered), Cr accounts payable.

## Approving, rejecting, voiding

Open a bill: **Approve** (posts it), **Reject** (with a reason), or **Void** a posted, unpaid bill (with a reason; its posting is reversed). Never your own.

## Paying a supplier

**Pay** on a bill (or *Pay a supplier*): **Supplier**, the **Bills** to settle, **Pay from** (cash, bank or MoMo account), **Date**, **Reference** (cheque or transfer number). **Withholding tax** is deducted automatically above the threshold for the supplier's category; the supplier is paid the net, and the tax is owed to GRA. The payment shows what was withheld.

Posting: Dr accounts payable; Cr cash/bank (net); Cr withholding tax payable.

## Reports

**Amounts owed to suppliers (aging)**, **Withholding tax return** (monthly, for GRA), **VAT and levies on purchases** — see [Report catalogue](help:reports-catalogue).
