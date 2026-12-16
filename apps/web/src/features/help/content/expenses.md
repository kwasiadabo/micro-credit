---
title: Expenses
section: Finance
order: 0
routes: /expenses, /expenses/new, /expenses/categories, /expenses/:id
who: Cashiers, branch managers, accountants and administrators (Record expenses); others with View the books see
summary: Recording the company's day-to-day spending by category, with a receipt, and what each expense does to the books.
perms: expenses.record, accounting.view
---

**Expenses** is where money spent on running the company is recorded: rent, fuel, airtime, stationery, repairs, utilities. You don't need to know the chart of accounts: choose what the money was for and where it came from, and the app makes the accounting entry.

## Recording an expense

1. Open **Finance → Expenses** and click **Record expense**.
2. Under **What was it for?** choose the category and enter the amount. If one receipt covers several things (fuel and a taxi, say), click **Split** and add a line for each.
3. Enter the **Details** (what it was), **Paid from** (branch staff can only pay from their own branch's cash or mobile money), the date, who was paid and how.
4. Click **Attach receipt** and take a photo of the receipt or choose a PDF (up to 5 MB).
5. Check the **Accounting effect** on the right, then click **Record**.

Up to the voucher approval limit (set by the accountant in Month-end & year-end), the expense is in the books at once. Above it the button says **Save for approval**: the expense waits until someone else with *Approve vouchers* approves it, and nothing changes in the books until then. You can never approve your own.

## The accounting effect

Every expense is a payment voucher:

| | Debit | Credit |
|---|---|---|
| The expense category (e.g. 5040 Transport and travel) | amount | |
| The cash, bank or mobile money it came from | | amount |

- **Income statement:** expenses go up, so profit for the period goes down by the amount.
- **Balance sheet:** cash and bank go down by the amount; equity falls by the same amount through the lower profit, so the books stay balanced.

The expense also appears in **Vouchers & journals**, the cash book, the general ledger and the branch's expected cash in the **Cash count**.

## Categories

The accountant and administrators set up the categories under **Finance → Expense categories** (or **Categories** on the Expenses page):

- **New category**: give it a name (e.g. *Security services*) and, if you like, a line on what goes there; staff see that line when they choose it. It is added to the chart of accounts as an expense account with the next free code (59xx), so its spending shows on the income statement.
- **Edit** (pencil): rename it or change the description. The new name shows everywhere, past expenses and reports included.
- **Hide**: stop offering it when recording. What was already spent on it stays in the books and reports; **Offer** brings it back.

The list shows what has been spent on each category this year. Accounts the app fills itself are not listed: salaries and SSNIT (through **Payroll**), depreciation, loan loss provisions, interest and cash shortages. Bills from suppliers paid later go through **Suppliers & bills** instead.

## Finding and checking expenses

The list shows the period you choose (this month at first) with the total spent and a breakdown by category; click a category to see only its expenses. Search by who was paid, details or receipt number. Branch staff see their own branch; the accountant and administrators see every branch.

Open an expense to see its details, the entry it made and the receipt. A receipt can be added later by whoever records expenses; once one is attached, only the accountant can replace it.

## Reports

**Reports** on the Expenses page (or **Reports → Expenses**) has three reports, each to view or download as PDF or Excel: the **Expense register** (every expense line), **Expenses by category** (month by month, with each category's share) and **Expenses by branch**. See the [report catalogue](help:reports-catalogue).

## Mistakes

An expense that is in the books is never edited or deleted. Ask the accountant to **Reverse** it in Vouchers & journals (which posts the opposite entry), then record it again correctly. One waiting for approval can simply be **Rejected**.
