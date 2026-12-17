---
title: Financial reports
section: Accounting
order: 6
routes: /accounting/reports
who: Accountants, administrators, auditors; branch managers for their branch (View the books)
summary: Trial balance, income statement, balance sheet, cash flow, general ledger, day book, tax and payroll schedules, and Bank of Ghana returns.
perms: accounting.view
---

The same page as [Reports](help:reports), showing the **Accounting**, **Tax & payroll** and **Bank of Ghana** groups, with group buttons and **Find a report by name**. Every report exports to PDF and Excel.

## The statements

- **Trial balance**: every account's balance on a date. Total debits must equal total credits.
- **Income statement (profit and loss)**: income and expenses for a period. Loan income is counted when collected.
- **Balance sheet**: assets, liabilities and equity on a date, including profit not yet closed to retained earnings.
- **Cash flow statement**: cash received and paid out between two dates, grouped as operating (loans paid out and collected, interest and fees, savings and deposits, expenses), investing (fixed assets) and financing (investors, borrowings, capital). It starts from the cash and bank balance on the first day and ends at the balance on the last; the summary says whether that agrees with the ledger. Moves between your own tills and bank accounts are left out, because no cash enters or leaves the business.
- **General ledger (account statement)**: choose a **Ledger account** — every entry for a period with the running balance. Use it as the **cash book** for a cash or bank account.
- **Day book (journal register)**: all journal entries in a period, line by line.
- **Fixed asset register** and **Amounts owed to suppliers (aging)**.

Filter by **Branch** for one branch's figures.

## Tax and payroll

**Withholding tax return**, **VAT and levies on purchases**, **PAYE schedule** and **SSNIT contribution schedule** (choose the **Payroll month**).

## Bank of Ghana returns

**Loan classification and provisioning**, **Prudential summary**, **Large exposures and top borrowers**. The minimums they compare against are set in [Tax & payroll settings](help:tax-payroll-settings).

### Full return

**BoG: full return (Excel workbook)** fills in the whole micro-credit return for a period. Choose **From** and **To**, check the figures on screen (each line names the ledger accounts behind it), then press **Excel**. The file has the return's own sheets: profile, income statement, balance sheet, cash and bank, investments, receivables, fixed assets, borrowings, payables, loans disbursed, loans outstanding, loan classification, staff and advisory committee.

- **Google Sheets**: upload the same file to Google Drive and open it with Google Sheets.
- Balances are as at **To**, also for a past date. Leave **Branch** blank for the company's return.
- **Balanced** must say **Yes**. If it says **NO**, the loan records and the ledger differ; see the control check in Accounting.
- **Error!** in red, beside a figure in the file, is the return's own check: cash, loans, loan loss allowance, fixed assets, depreciation or capital is missing, or the totals don't agree. The number of errors is at the top of the sheet. If nothing was booked for provision or depreciation, the cell is blank; type 0 if that is right.
- Accounts you added are placed by their name ("Audit fees" goes to Audit Fees); anything not recognised goes to **Others**. Rename the account to move it.
- The company's details, management and staff, and the advisory committee are set in [BoG return profiles](help:bog-return-profiles).
- Fill in by hand, in the file: the dates and rates of the company's own investments, and the terms of bank borrowings. They are not kept in SikaDesk.

See [Report catalogue](help:reports-catalogue) for what each contains.
