---
title: Accounting overview
section: Accounting
order: 1
routes: /accounting
who: Accountants, administrators, auditors; branch managers see their branch (View the books)
summary: The general ledger at a glance: cash position, what awaits approval, the control checks, and new vouchers.
perms: accounting.view
---

## How the books work

SikaDesk keeps a full double-entry **general ledger**. Once the books are opened ([Opening balances](help:opening-balances)), every operational event posts to it automatically, in the same moment it happens — so the books and the records can never disagree:

| Event | Posting |
|---|---|
| Disbursement | Dr Loan portfolio; Cr cash/bank (net paid); Cr charges income (fees deducted). |
| Repayment | Dr cash/bank/MoMo/savings/collateral; Cr loan portfolio, interest, charges and penalty income. |
| Repayment reversal | The mirror of the repayment as it stood. |
| Fee & collateral | Dr cash/bank (or savings); Cr registration fee income, software fees payable, cash collateral held. |
| Collateral release / lock | Between cash collateral held and customer savings. |
| Write-off | Dr allowance for loan losses; Cr loan portfolio. |
| Savings deposit / withdrawal | Cash and customer savings (or susu deposits). |
| Fixed deposits, savings interest, susu commission | Their own accounts. |
| Investments | Investor funds, interest payable, interest expense, withholding tax payable. |
| Payroll, supplier bills, assets | Their own postings when approved or paid. |

**Never re-enter these by hand.** Vouchers and journals are for everything else (rent, utilities, capital, borrowings…).

## The overview page

- **Cash and bank**: each cash, bank and MoMo account with money **In today**, **Out today** and the **Balance**.
- **Awaiting approval**: vouchers and journals waiting for a second person. **Cash counts to approve**. **Unmatched bank lines**.
- **Control check** (*Statements*): the ledger compared with the records it summarises — loan portfolio, customer savings and collateral, cash collateral held, disbursements payable, accounts payable, susu deposits, fixed deposits, investor funds and investment interest payable. **Every line should agree**; a difference means a posting was missed or something was entered by hand against a control account.
- New entry buttons: **Payment**, **Receipt**, **Transfer**, **Journal** (see [Vouchers & journals](help:vouchers-journals)).

Before the books are opened the page says so and offers **Enter opening balances** (accountants and administrators).

## Branches

Every line carries a branch. Branch managers see their own branch's books; head office sees all and can filter by branch on reports.
