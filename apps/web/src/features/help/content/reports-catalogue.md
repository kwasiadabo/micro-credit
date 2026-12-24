---
title: Report catalogue
section: Reports & messages
order: 2
who: Everyone with Reports; accounting groups need View the books
summary: Every report in SikaDesk, by group, with what it contains and how to filter it.
perms: reports.view
---

All reports export to PDF and Excel. Reports marked 🔍 have a Search box (customer name, number, phone or loan number; on expense reports, the details, who was paid, reference or voucher).

## Lending

| Report | Contains | Filters |
|---|---|---|
| Customer list 🔍 | Every customer with contact details, ID, branch, loan officer, KYC and standing, collateral balance and what they owe on running loans. | Branch, officer, registered from/to, status, KYC |
| Customer loan balances 🔍 | One row per customer with a running loan: all their loans added together — principal, interest, charges and penalty outstanding, total owed, overdue, worst days late. | Branch, officer, product |
| Payment schedule | One loan's instalments with amounts paid and balances. | Loan |
| Defaulters list 🔍 | Active loans beyond their product's default threshold, or a chosen days-late range. Leave days late blank for each product's threshold. | Branch, officer, product, min/max days late |
| Portfolio at risk (PAR) | Outstanding principal by days-late bucket, grouped by branch, product or officer. | Branch, officer, product, group by |
| Arrears list 🔍 | Every loan behind: instalments missed, oldest due date, days late, arrears split into principal, interest, charges and penalty, last payment, guarantor. | Branch, officer, product, bucket, min/max days late |
| Disbursements 🔍 | Loans paid out in a period with principal, fees and net cash paid out. | Dates, branch, officer, product, bank account |
| Cash collateral 🔍 | Each loan's cash collateral: date paid, amount, receipt, method, held, applied, released, state. | Dates paid, branch, officer, product, state |
| Cheques disbursed 🔍 | Cheque register: number, date, payee, amount, bank account, cleared or cancelled. | Dates, cheque status, bank account, branch, officer, product |
| Collections (repayments received) 🔍 | Repayments received in a period, split into principal, interest, charges and penalty. | Dates, branch, officer, product |
| Expected vs actual collections | Instalments due in a period against what was paid on them (repayment rate). | Dates, branch, officer, product, group by |
| Outstanding loan portfolio 🔍 | All active loans with outstanding principal, interest, charges and penalty — one row per loan. | Branch, officer, product |
| Interest and fee income | Income collected in a period: interest, charges and penalties from repayments, registration fees, upfront fees on disbursement. | Dates, branch, officer, product, group by |
| Daily collection sheet | What each officer must collect on a day: due that day plus arrears brought forward, with phone and location, and what's collected so far. | Date, branch, officer, product |
| Loan portfolio performance | Each officer's book: active loans, outstanding, arrears, PAR, defaulters, plus disbursed and written off in the period. | Dates, branch, officer, product, group by |
| Collection performance | Each officer's collection in a period: due vs collected, on-time rate, arrears recovered, prepayments, total cash. | Dates, branch, officer, product, group by |
| Upcoming dues 🔍 | Instalments falling due in the next N days (7 by default) — the call list. | Next (days), branch, officer, product |
| Maturing loans 🔍 | Active loans whose last instalment falls in a period. | Dates, branch, officer, product |
| Written-off loans 🔍 | Loans written off in a period with the amount and reason. | Dates, branch, officer, product |
| Group loans portfolio | Each group loan in progress: members borrowing, lent, outstanding, arrears, members behind, worst days late, PAR>30. | Branch, officer, product |
| Customer account statement | One customer's accounts for a period: opening balance, every entry, closing balance. Lines follow the date each entry was keyed in (**Entered**), with the **Value date** beside it; the period is by entry date. Also on the customer page. | Customer, dates |
| Customer loans and payments | One customer's loans with every payment, its split and the balance left after it. Also on the customer page. | Customer |
| Loan account statement | One loan account's ledger: disbursement, interest, charges, penalties, repayments, reversals. Lines follow the date each entry was keyed in (**Entered**), with the **Value date** beside it. | Loan |

## Collateral

| Report | Contains | Filters |
|---|---|---|
| Customer balances 🔍 | One row per customer: collateral (available), collateral held (locked against a loan, shown apart, never counted twice), total. | Branch, officer, status |
| Collateral accounts 🔍 | Each collateral account for a period: opening, money in, money out, closing, collateral locked now, available now, last activity, days idle; the summary counts accounts idle 180+ days. | Dates, branch, officer |
| Collateral payments and refunds 🔍 | Every entry on collateral accounts in a period — payments in, refunds, interest, locks, fees and loan repayments from the account, reversals — with the balance after it and who posted it. | Dates, branch, officer |

## Funding

| Report | Contains | Filters |
|---|---|---|
| Facility register 🔍 | Every facility: funder, product, amount, rate (and the standard rate where one was agreed), term, start, maturity, earned to date, interest paid, tax withheld, status. | Start dates, branch, product, status |
| Facility maturity schedule 🔍 | Facilities maturing in a period (next 30 days by default): principal, final interest, tax, due to the funder, instruction, cash needed after rollovers. | Dates, branch, product |
| Interest to funders: accrued and payable 🔍 | As at a date: earned so far, fallen due, paid, due and unpaid, accrued not yet due. Use at month-end. | As at, branch, product |
| Facility payments 🔍 | Payments by due date — scheduled, due, paid or rolled over — with tax and the amount to the funder. | Dates, branch, product |
| Funder statement | One funder's facilities and every payment. | Funder, dates |
| Withholding tax on interest to funders 🔍 | Tax withheld in a period (this month by default) with each funder's TIN, for the GRA return. | Dates, branch |

## Expenses

For staff who record expenses or read the books; branch staff see their own branch. They cover approved expenses (the Expenses page and payment vouchers charged to expense accounts). Salaries, depreciation, provisions and supplier bills are in the [income statement](help:financial-reports).

| Report | Contains | Filters |
|---|---|---|
| Expense register 🔍 | Every expense line in a period: date, voucher, branch, category, details, who was paid, where the money came from, method, reference, who recorded and approved it, amount. | Dates, branch, category |
| Expenses by category 🔍 | Each category's spending month by month (up to 12 months; longer periods show totals), number of expenses, total and share. Starts at 1 January. | Dates, branch, category |
| Expenses by branch 🔍 | Each branch's spending, share of the total, number of expenses and the category it spent most on. | Dates, category |

## Accounting

| Report | Contains |
|---|---|
| Trial balance | Every ledger account's balance on a date; debits equal credits. |
| Income statement (profit and loss) | Income and expenses for a period, and the profit or loss. Loan income is counted when collected. |
| Balance sheet | Assets, liabilities and equity on a date, including profit not yet closed to retained earnings. |
| Cash flow statement | Cash in and out between two dates by operating, investing and financing activity, from the opening to the closing cash and bank balance. |
| General ledger (account statement) | Every entry on one account for a period with the running balance — the cash book for a cash or bank account. |
| Day book (journal register) | All journal entries in a period, line by line. |
| Fixed asset register | Every asset with cost, accumulated depreciation and book value; disposals with proceeds. |
| Amounts owed to suppliers (aging) | Unpaid supplier bills by how long they are overdue. |
| Software vendor bills | The SikaDesk bills from Variable-X raised in a period (monthly plan, extra texts, yearly plan): paid, when, with Paystack's charge and the payment reference, owing, the prepaid balance left and the months the yearly plan covers. Administrators and accountants. |

## Tax & payroll

| Report | Contains |
|---|---|
| Withholding tax return | Tax withheld from supplier payments in a period, by supplier, for the monthly GRA return. |
| VAT and levies on purchases | VAT, NHIL and GETFund on supplier bills in a period (a cost unless the company is VAT-registered; lending is VAT-exempt). |
| PAYE schedule | Each employee's pay and income tax for a payroll month. |
| SSNIT contribution schedule | Tier 1 (SSNIT) and tier 2 (trustee) for a payroll month. |

## Bank of Ghana

| Report | Contains |
|---|---|
| BoG: full return (Excel workbook) | The complete return for a period: income statement, balance sheet and every supporting sheet. See [Full return](help:financial-reports#full-return). |
| BoG: loan classification and provisioning | The portfolio in BoG classes (current, OLEM, substandard, doubtful, loss) with provision required and held. |
| BoG: prudential summary | Capital adequacy, liquidity, portfolio quality and deposits on a date, against the minimums in [Tax & payroll settings](help:tax-payroll-settings). |
| BoG: large exposures and top borrowers | The 20 largest borrowers, flagging any above the single-obligor limit. |
| Loans by sector (concentration) | Active loans by economic sector: borrowers, amount lent, principal outstanding, share of the portfolio and loans over 30 days past due. Any sector above the limit in [Tax & payroll settings](help:tax-payroll-settings) is flagged. |

## Compliance

Roles that can view compliance see these; the user access review and the roles matrix also need user management or the audit log.

| Report | What it shows |
|---|---|
| AML/CFT activity | For a period: customers taken on and screened, name matches decided and waiting, PEPs and high-risk customers, enhanced due diligence, KYC reviews done and overdue, monitoring alerts by rule, suspicious transaction reports and reportable cash transactions. Use it for the compliance officer's report to the board. |
| User access review | Every login: role, branch, two-step sign-in, last sign-in, open sessions, and what to look at (unused, never signed in, administrators). See [Users](help:users). |
| Roles and permissions | Every permission against every role, with reach and how many people hold each: the segregation of duties, to print. |
