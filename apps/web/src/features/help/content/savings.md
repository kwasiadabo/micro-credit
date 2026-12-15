---
title: Savings, susu and fixed deposits
section: Savings
order: 1
routes: /savings
who: Cashiers, branch managers, administrators; loan officers collect susu; accountants run interest
summary: Savings accounts, deposits and withdrawals, susu collection and commission, fixed deposits, savings interest and the savings products.
perms: deposits.manage, susu.collect, savings.runs, savings.products
---

## The Savings & deposits page

Tabs: **Fixed deposits**, **Susu collection** (if you collect susu), **Interest & commission** (accountants and administrators), **Products**.

## Savings accounts

Every customer can have a savings account (opened with the customer by default) and a susu account. Open them on the [customer page](help:customer-page) → Accounts → **Open account**:

- **Savings**, optionally on an interest-paying **Product**.
- **Susu (daily contributions)** on a **Susu product** (required) with the **Agreed daily contribution (GH₵)**. The product sets the cycle and the commission. If no susu product has been set up, a susu account can't be opened: an administrator sets one up first under [Products](#products).

## Deposits and withdrawals

*Cashiers, branch managers, administrators (Savings deposits and withdrawals).* Customer page → Accounts → **Deposit** or **Withdraw**: **Amount (GH₵)**, **Method**, **Reference**, **Date** → save. The entry shows on the account's statement.

Rules:

- **No withdrawal while the customer is repaying a loan** — the savings can pay the loan instead (Post repayment → method *Savings*).
- **Collateral held is never available** to withdraw: the balance shows what is locked and what is available.
- An account can't go below zero, nor below its product's minimum balance.

## Susu collection

*Loan officers, cashiers, branch managers, administrators (Susu collection).* **Today's susu collection**: each susu customer with their product and **Daily** amount, **Cycle day** (of their product's cycle, e.g. day 5 of 31), what they've paid **This cycle**, and **Balance**. Enter **Today (GH₵)** for each (change any amount), then **Record N (GH₵…)** at the top of the list.

At the end of each cycle the system keeps the **commission set on the susu product** (e.g. one day's contribution) as the company's income, at end of day.

## Fixed deposits

**New fixed deposit**: choose the **Customer**, the **Product**, the **Term** (from the product's list), the **Amount**, and **Paid with** — **Cash**, **The customer's savings**, **Mobile money** or **Bank transfer** (with the bank account). The box estimates the interest at maturity, worked out on the exact days. **Open deposit**.

The list shows **Deposit** number, **Customer**, **Amount**, **Rate**, **Term**, **Matures** (green once due), **Interest** and **Status** (Active, Paid, Broken).

- **Pay out** (at or after maturity): the deposit and its interest go to the customer's savings or in cash; or tick **Roll over** to deposit the total again for the same term.
- **Break** (before maturity): interest for the days held, **less the product's early-break penalty** (a share of that interest); paid to savings or in cash.

## Interest and commission

*Accountants and administrators (Savings interest and susu commission runs).*

- **Interest on savings**: for a **Month**, the yearly rate ÷ 12 on each account's **lowest balance** in the month; nothing if it fell below the product minimum. The list previews each account's interest and the total; **Pay interest** credits it to the accounts and posts it to *Interest on savings and deposits* (once per month).
- **Susu commission**: taken automatically at end of day when a cycle ends; **Run now** takes any due today.
- **History** lists past runs.

## Products

*Administrators (Savings products).* **New product**:

| Field | For |
|---|---|
| Code / Name | Code made from the name if blank. |
| Kind | Savings, Fixed deposit or Susu. |
| Interest (% a year) | Savings and fixed deposits. |
| Minimum balance / Smallest deposit (GH₵) | Savings: kept in the account; fixed deposit: smallest amount. |
| Terms (months) | Fixed deposit: e.g. *3,6,12*. |
| Interest lost if broken early (%) | Fixed deposit early-break penalty (share of earned interest). |
| Cycle (days) / Commission (days' contribution per cycle) | Susu: how long a cycle runs (7–62 days) and how many days' contribution the company keeps each cycle (0–5). |
| Description, Active | |

Savings accounts earn no interest until a product is set up and chosen on the account. **Susu is a product of the company**: set up at least one susu product before opening susu accounts; every susu account is on one. Changing a susu product's cycle or commission applies to every account on it, including cycles already under way.

## Reports

[Reports → Savings](help:reports-catalogue#savings): **Customer balances**, **Savings accounts** (opening, in, out, closing, collateral, available, days idle) and **Savings deposits and withdrawals**.
