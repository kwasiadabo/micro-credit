---
title: Accountant
section: Role guides
order: 5
who: Accountants
summary: The books, bank reconciliation, month-end, payroll, suppliers, tax and Bank of Ghana returns.
roles: ACCOUNTANT
---

## Your job in SikaDesk

You keep the company's books for every branch. Loans, repayments, fees, collateral, facilities and payroll post to the general ledger automatically — you never re-enter them. You post and approve vouchers and journals (never your own), reconcile the bank, close the month, run payroll and produce the returns.

## Once: open the books

[Opening balances](help:opening-balances): the loan portfolio, cash collateral, fixed deposits and borrowings from funders come from the records; you add cash, bank, fixed assets, borrowings and capital. The difference goes to opening balance equity. This can only be done once.

## Daily and weekly

- **[Today's collections](help:todays-collections)**: the money received so far, by officer and method.
- **[Daily accounts](help:daily-accounts)**: check the money loan officers hand over against what was recorded. Review the **[Shortages](help:daily-accounts#shortages)** and **[Overages](help:daily-accounts#overages)** registers before month-end: money paid back reduces *Cash shortages and overages* (5110), shortages agreed to come from pay are deducted in the payroll, a refunded overage is paid out of 5110, and one kept as income needs a second person's approval.
- **[Employees](help:employees)**: capture joiners before IT makes their account, and give leavers their last day (it stops their account). Then set a joiner's salary under [Payroll → Pay](help:payroll#pay): until it's set they are left out of the payroll.
- **[Vouchers & journals](help:vouchers-journals)**: payment, receipt, transfer vouchers and journals. Above the limit they wait for someone else; journals always do.
- **[Bank reconciliation](help:bank-reconciliation)**: load the statement, match it, record bank charges and interest.
- **[Suppliers & bills](help:suppliers-bills)**: bills with VAT, NHIL and GETFund; payments with withholding tax.
- **Approvals**: approve others' vouchers and bills.

## Month-end checklist

1. Check the **control accounts** on the [Accounting overview](help:accounting-overview): every line should agree with the records.
2. Run **depreciation** ([Fixed assets](help:fixed-assets)).
3. Top up the **loan loss provision** ([Month-end & year-end](help:month-end)).
4. Pay **collateral interest** ([Collateral → Interest](help:savings#interest)), only if a collateral product pays interest.
5. **Payroll**: approve the run prepared on the 25th and record the payment ([Payroll](help:payroll)); pay PAYE (15th) and SSNIT (14th) next month.
6. Produce **[financial reports](help:financial-reports)** and the **Bank of Ghana returns**; download the **credit bureau file** ([Compliance](help:compliance#credit-bureau-file)).
7. Check **Software vendor bills** ([report](help:software-vendor#the-report)): what was paid with Paystack's charges (booked to *Bank charges*), anything owing, and what is left in *Prepaid software subscription*. A twelfth of a yearly plan moves to *Software subscription* by itself as each month is billed.
8. Check that **Cash shortages and overages** (5110) is explained by the cash counts, the open shortages and overages, and those written off or kept.
9. **Close the month** so nothing more is posted into it.
10. Optionally **[export](help:export)** to Xero or QuickBooks.

## Collateral and funding in the ledger

| Account | Holds |
|---|---|
| 2010 Free cash collateral | Collateral customers have paid in that is not locked against a loan |
| 2020 Cash collateral held | Collateral locked against running loans |
| 2015 Fixed deposits | Fixed deposits still running (no new ones); falls to nil as they are paid out |
| 2016 Borrowings from funders | Money funders have lent to the company, until repaid |
| 2017 Interest payable to funders | Interest due to funders after withholding tax, not yet paid |
| 5120 Interest on cash collateral | Interest paid on collateral, if a product pays any |
| 5125 Interest to funders | The cost of the company's borrowing from funders |

All of these are posted by the system and checked on the control accounts. Accounts still on their earlier default names (*Customer savings*, *Investor funds* …) take the new names by themselves; names your company changed are kept.

## Year-end

After the last provision and adjustments, run **Year-end** ([Month-end & year-end](help:month-end#year-end)): income and expenses move to retained earnings.

## Rules

- Mistakes are corrected by reversing entries; nothing is deleted.
- You can't approve your own entries, pay the software vendor or handle loans and customers.
