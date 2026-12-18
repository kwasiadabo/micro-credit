---
title: Collateral and fixed deposits
section: Collateral
order: 1
routes: /savings
who: Cashiers, branch managers, administrators; accountants run interest
summary: Collateral accounts (money customers pay in is held as security, not savings), paying in and refunds, fixed deposits still running, interest and products.
perms: deposits.manage, savings.runs, savings.products
---

## Why collateral, not savings

The Bank of Ghana does not let a micro-credit company take deposits. So the company does not keep savings: money a customer pays into their account is **cash collateral**, held as security for their loans. Fixed deposits are no longer offered; the ones still running can be paid out or broken until none are left.

## The Cash collateral page

Tabs: **Fixed deposits still running** (only while there are any), **Interest** (accountants and administrators), **Products**.

## Collateral accounts

Every customer can have a collateral account, opened with the customer by default. If not, open it on the [customer page](help:customer-page) → Accounts → **Open account** → **Collateral**, optionally on an interest-paying **Product**.

The balance has two parts:

- **Locked**: the cash collateral a loan needs, held until that loan is repaid (or the application is rejected). See [Fees and collateral](help:fees-and-collateral).
- **Free**: anything else paid in, or released from a repaid loan. It can lock the collateral for the next loan.

## Paying in and refunds

*Cashiers, branch managers, administrators (Collateral payments and refunds).* Customer page → Accounts → **Pay in** or **Refund**: **Amount (GH₵)**, **Method**, **Reference**, **Date** → save. The entry shows on the account's statement.

Rules:

- **No refund while the customer is repaying a loan**: the collateral can pay the loan instead (Post repayment → method *Collateral*).
- **Locked collateral is never refunded**: the balance shows what is locked and what is free.
- An account can't go below zero, nor below its product's minimum balance.

## Fixed deposits still running

No new fixed deposit can be opened and none rolls over. The tab lists the ones still running: **Deposit** number, **Customer**, **Amount**, **Rate**, **Term**, **Matures** (green once due), **Interest** and **Status**.

- **Pay out** (at or after maturity): the deposit and its interest go to the customer in cash, or into their collateral account.
- **Break** (before maturity): interest for the days held, **less the product's early-break penalty** (a share of that interest).

The tab disappears once none are left.

## Interest

*Accountants and administrators (Collateral interest runs).*

- **Interest on cash collateral**: for a **Month**, the yearly rate ÷ 12 on each account's **lowest balance** in the month; nothing if it fell below the product minimum. The list previews each account's interest and the total; **Pay interest** credits it to the accounts and posts it to *Interest on cash collateral* (once per month).
- **History** lists past runs.

## Products

*Administrators (Collateral products).* **New product**:

| Field | For |
|---|---|
| Code / Name | Code made from the name if blank. |
| Kind | Collateral (fixed deposit products can no longer be created). |
| Interest (% a year) | Collateral and fixed deposits. |
| Minimum balance / Smallest deposit (GH₵) | Collateral: kept in the account; fixed deposit: smallest amount. |
| Terms (months) | Fixed deposit: e.g. *3,6,12*. |
| Interest lost if broken early (%) | Fixed deposit early-break penalty (share of earned interest). |
| Description, Active | |

Collateral accounts earn no interest until a product is set up and chosen on the account.

## Reports

[Reports → Collateral](help:reports-catalogue#collateral): **Customer balances**, **Collateral accounts** (opening, in, out, closing, collateral, available, days idle) and **Collateral payments and refunds**.
