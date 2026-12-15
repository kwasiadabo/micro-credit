---
title: Savings and fixed deposits
section: Savings
order: 1
routes: /savings
who: Cashiers, branch managers, administrators; accountants run interest
summary: Savings accounts, deposits and withdrawals, fixed deposits, savings interest and the savings products.
perms: deposits.manage, savings.runs, savings.products
---

## The Savings & deposits page

Tabs: **Fixed deposits**, **Interest** (accountants and administrators), **Products**.

## Savings accounts

Every customer can have a savings account, opened with the customer by default. If not, open it on the [customer page](help:customer-page) → Accounts → **Open account** → **Savings**, optionally on an interest-paying **Product**.

## Deposits and withdrawals

*Cashiers, branch managers, administrators (Savings deposits and withdrawals).* Customer page → Accounts → **Deposit** or **Withdraw**: **Amount (GH₵)**, **Method**, **Reference**, **Date** → save. The entry shows on the account's statement.

Rules:

- **No withdrawal while the customer is repaying a loan** — the savings can pay the loan instead (Post repayment → method *Savings*).
- **Collateral held is never available** to withdraw: the balance shows what is locked and what is available.
- An account can't go below zero, nor below its product's minimum balance.

## Fixed deposits

**New fixed deposit**: choose the **Customer**, the **Product**, the **Term** (from the product's list), the **Amount**, and **Paid with** — **Cash**, **The customer's savings**, **Mobile money** or **Bank transfer** (with the bank account). The box estimates the interest at maturity, worked out on the exact days. **Open deposit**.

The list shows **Deposit** number, **Customer**, **Amount**, **Rate**, **Term**, **Matures** (green once due), **Interest** and **Status** (Active, Paid, Broken).

- **Pay out** (at or after maturity): the deposit and its interest go to the customer's savings or in cash; or tick **Roll over** to deposit the total again for the same term.
- **Break** (before maturity): interest for the days held, **less the product's early-break penalty** (a share of that interest); paid to savings or in cash.

## Interest

*Accountants and administrators (Savings interest runs).*

- **Interest on savings**: for a **Month**, the yearly rate ÷ 12 on each account's **lowest balance** in the month; nothing if it fell below the product minimum. The list previews each account's interest and the total; **Pay interest** credits it to the accounts and posts it to *Interest on savings and deposits* (once per month).
- **History** lists past runs.

## Products

*Administrators (Savings products).* **New product**:

| Field | For |
|---|---|
| Code / Name | Code made from the name if blank. |
| Kind | Savings or Fixed deposit. |
| Interest (% a year) | Savings and fixed deposits. |
| Minimum balance / Smallest deposit (GH₵) | Savings: kept in the account; fixed deposit: smallest amount. |
| Terms (months) | Fixed deposit: e.g. *3,6,12*. |
| Interest lost if broken early (%) | Fixed deposit early-break penalty (share of earned interest). |
| Description, Active | |

Savings accounts earn no interest until a product is set up and chosen on the account.

## Reports

[Reports → Savings](help:reports-catalogue#savings): **Customer balances**, **Savings accounts** (opening, in, out, closing, collateral, available, days idle) and **Savings deposits and withdrawals**.
