# SikaDesk

**SikaDesk** by **Variable-X Solutions** (0500008001): micro-credit software for lending companies.

First client: **First Time Grade Consult Ltd.** ("Your Success, Our Priority"). Brand name, tagline and colours live in `BRAND` (`packages/shared/src/constants.js`); logo files are in `apps/web/public/brand/` and `apps/api/assets/`.

Loan management for a single lending company with branches: credit products, customers and accounts, loan origination with maker-checker approval, disbursement, repayments, penalties, arrears and defaulter tracking, and micro-credit reports (PDF and Excel).

**Stack:** npm workspaces monorepo · Node 22 · Express 4 · Sequelize 6 on SQL Server 2022 · Zod · JWT · pdfkit · exceljs · BullMQ · React 19 · Vite · Tailwind CSS 4 · React Query · Vitest · Playwright.

```
packages/shared   Pure loan engine (no DB): calendar, flat interest, charges, schedule, allocation, penalties, arrears
apps/api          REST API, Sequelize models/migrations, end-of-day worker, reports
apps/web          React front end
e2e               Playwright browser tests
```

**Deploying to a server:** see [DEPLOYMENT.md](DEPLOYMENT.md), which covers Docker, automatic HTTPS, backups and the go-live checklist. **On Dokploy:** see [DOKPLOY.md](DOKPLOY.md).

## Getting started

```bash
cp .env.example .env              # adjust if ports clash
docker compose up -d mssql redis  # SQL Server on :1439, Redis on :6393
npm install
npm run db:create                 # creates microcredit + microcredit_test
npm run db:migrate
npm run db:seed                   # settings, HQ branch, admin, Ghana holidays, 3 sample products
npm run db:seed:demo              # optional: staff, customers, loans with repayment history
npm run dev                       # API http://localhost:4100 · web http://localhost:5174
                                  # phones/tablets on the same Wi-Fi: http://<this computer's IP>:5174 (printed as "Network")
npm run worker                    # optional: nightly end-of-day job (needs Redis)
```

Admin login: `admin@microcredit.local` / `Admin@12345` (set `SEED_ADMIN_*` in `.env` before seeding). Demo staff all use `Passw0rd!`: `manager.accra@…`, `kofi@…` (loan officer), `cashier.accra@…`, `auditor@…`.

## How the lending rules work

| Area | Rule |
|---|---|
| Money | Stored as integer pesewas (BIGINT). Clients send major units such as `"150.50"`. |
| Interest | Chosen per product. **Flat**: total interest = principal × rate × term, split evenly across instalments. **Reducing balance**: each period's interest is the periodic rate on the principal still owed, either with equal instalments (annuity) or with equal principal parts (falling instalments); a reducing-balance product needs a rate per year, month or period (not one rate for the whole loan). Rounding goes on the last instalment, so the parts always add up. |
| Cost of credit | Every application and loan shows the **APR** (the yearly rate at which what the customer actually receives equals what they repay on the actual dates, all fees included), the effective annual rate and the **total cost of credit**. The loan's **Cost & documents** tab prints the key facts statement, the offer letter and the loan agreement (with the repayment schedule), as Bank of Ghana disclosure rules expect. |
| Frequencies | Daily: consecutive business days. Weekly, bi-weekly and monthly: each date is computed from the anchor date and then moved off weekends and holidays, so shifts never pile up. Month ends are clamped, so 31 Jan + 1 month = 28/29 Feb. |
| Calendar | Weekend days, the shift rule (next or previous business day) and the 360- or 365-day year are set under **Calendar & holidays**. Fixed holidays recur every year. Movable holidays (Easter, Eid, Farmers' Day) must be added each year. |
| Charges | Four timings: deducted from the disbursement, paid upfront, capitalised (spread over the instalments), or charged per instalment. Each charge is either a fixed amount or a percentage. |
| Penalties | Options: none, a fixed one-off amount, a one-off percentage, a daily percentage, or a monthly percentage of the overdue instalment. Each has grace days and an optional cap. Penalties are accrued by end of day, and re-running it is safe. |
| Allocation | Oldest instalment first. Within an instalment, payment follows the product's order (default: penalty → charges → interest → principal). Money above the current dues prepays future instalments. Payments above the full balance are rejected. |
| Reversal | Marks the repayment reversed and re-applies all remaining repayments from scratch, so the schedule ends up exactly as if the payment never happened. |
| Arrears | Days past due (DPD) is counted from the oldest unpaid due date. PAR buckets are Current, 1–30, 31–60, 61–90 and 90+ days. A loan is a defaulter once DPD reaches its product's threshold. |
| Disbursement | Cheque and bank-transfer disbursements must name the company bank account the money leaves from (Admin → **Bank accounts**; an account can be limited to one branch). Each cheque disbursement records the cheque number, date and payee in a cheque register. A loan can be paid with **several cheques** (`cheques: [{ number, date, amount, bankAccountId }]`): each has its own amount, date and bank account, they must add up exactly to the net payout, and each is booked against its own bank account. A cheque number can be used only once per bank account. |
| Cheques | Each cheque is **Issued**, **Cleared** (with the date the bank paid it) or **Cancelled** (with a reason). Clear one or many from the **Cheque register**. A cancelled cheque can be replaced immediately or later from the loan (with several cheques, each cancelled one is replaced on its own: `replacesChequeId`). The replacement keeps the amount and links to the cheque it replaces. Cancelled numbers are never reused. Cheque status changes don't touch the loan balance; a loan with a cancelled cheque that has not been replaced is flagged as not fully paid out. Cashiers can clear cheques; only managers and admins can cancel. |
| Repayment schedule | **Repayment schedule** on any loan (except a rejected one) opens a PDF for the customer with Print and Download: customer and loan details, processing fee and other upfront fees, cash to customer, every instalment and a signature line. Before payout it is a *proposed* schedule worked out as if paid out today. |
| Processing fee | Optional per credit product (**Processing fee** section): a % of the principal or a fixed sum, always deducted from the amount disbursed. Stored as the product's `PROC` charge (timing `UPFRONT_DEDUCTED`), so loans, the ledger and reports treat it like other deducted charges. At most one per product, and deducted fees can't swallow the smallest loan allowed. |
| Fees & collateral | Before **any** loan can be approved, whatever its product, the applicant pays the **registration fee** (a fixed amount under **Company settings**) plus the **software support fee** (GH¢10 by default, set under Company settings, never less than GH¢10). When **Require cash collateral** is ticked there, they also pay the cash collateral: the percentage set on each credit product. One payment records everything and prints a receipt (`UP…`). The registration fee is income (in the **Interest and fee income** report); the support fee is owed to the software vendor (see below). Neither is refunded if the application is rejected. The collateral goes into the customer's savings account (opened automatically) and is locked: withdrawals and savings-funded payments can't touch it. It is released when the loan is fully repaid or the application is rejected. A manager can **apply collateral** to the loan when the customer falls behind, and any collateral still held is applied automatically before a write-off. For a group loan every member pays, and **Record fees & collateral** on the group loan does it for all unpaid members at once. |
| Snapshots | A loan freezes its product's rate, charges, penalty rule and allocation order at application. Editing a product never changes existing loans. |
| Fixing imported rates | **Data import → Fix imported interest rates** lists running imported loans with a rate below 1% (a rate entered as a fraction, 0.26 instead of 26), per branch, with the total to repay and balance before and after. Choose what the upload gave: *amount repaid so far* (that stays; the balance rises) or *balance still owed* (that stays; the extra interest counts as repaid before the import), tick the loans and give a reason. Each is corrected through Correct loan (rate × 100): schedule rebuilt, payments re-applied, loan account adjusted; penalties stay as imported. Loans already fixed drop off the list and cannot be multiplied twice. API: `GET/POST /migration/rate-fix`. |
| Correcting a booked loan | **Correct loan** on a running loan (permission *Correct disbursement dates*, administrators by default) fixes a loan booked with the wrong **principal, interest rate, rate basis (per year, month, instalment or whole loan), interest method, charges (keep, change or remove each of the loan's own charges), number of instalments, repayment frequency, application date, disbursement date or first payment date** (a loan entered late moves its application and disbursement dates back together). **Recalculate** with no other change applies the payments again and reworks penalties, e.g. after payments were entered with their earlier dates. A preview shows before and after (instalment, interest, total to repay, amount paid out, dates, penalties, days late, arrears); saving needs a reason. The schedule is rebuilt with the product's rules (charges included), payments already received are applied again in date order with penalties accrued day by day, and the books follow: the loan account gets the differences in principal, interest, charges, fees and penalties; the general ledger gets a `LOAN_CORRECTION` journal (Loan portfolio against the account it was paid out from — cash, bank, MoMo or savings — and charges income for deducted fees; a loan brought over from the old system adjusts Opening balance equity); the payment split change is a re-allocation; a new disbursement date moves the disbursement entries. It assumes the corrected figures are what really happened. Refused when payments already exceed the corrected loan, when savings would go below zero, for group members' loans, closed loans, future dates or closed periods. API: `POST /loans/:id/correct/preview`, `POST /loans/:id/correct`. |
| Ledger | Each disbursed loan gets its own loan account (balance = amount owed). Savings accounts hold deposits and can fund repayments. Every entry is immutable and records the balance after it. |

### Roles

| Role | Can do |
|---|---|
| Admin | Everything |
| Branch manager | Approve, disburse, write off and reverse within their branch |
| Loan officer | Register customers and apply for loans within their own portfolio |
| Cashier | Disburse, take repayments and handle savings transactions within their branch; count the branch cash |
| Accountant | The general ledger for every branch: vouchers, journals, bank reconciliation, provisioning, period close, financial statements. Read-only on lending |
| Auditor | Read-only access to everything, including the audit log |

These six are the built-in roles. Under **Administration → Roles & responsibilities** an administrator can add or take away any of the 58 responsibilities from a role, or create a new role with its own name, reach and responsibilities (optionally starting from a copy of an existing role):

- **Reach**: *whole company* (every branch), *their branch*, or *their own customers* (loan-officer style; such a role can be given customers).
- Changes apply at once: people on a changed role are signed out so their menus reload. Every change is in the audit log.
- Safeguards: built-in roles can be changed but not removed; a role in use can't be removed or switched off; you can't take user or role management away from your own role, and at least one active user must keep both.
- A new role that may approve loans needs an approval limit (**Operations settings → Approval limits**) before it can approve.

Roles are stored in the `Roles` table; the defaults for the built-in roles are in `packages/shared/src/constants.js` (`PERMISSIONS`), and the descriptions shown on the page in `PERMISSION_GROUPS`. The person who captures a loan still cannot approve it, whatever their role.

### Reports

All reports are under `GET /api/v1/reports/:key?format=json|pdf|xlsx`:

| Key | Report |
|---|---|
| `payment-schedule` | Payment schedule for one loan |
| `defaulters` | Defaulters list |
| `par` | Portfolio at risk (by branch, product or officer) |
| `arrears-aging` | Arrears aging |
| `disbursements` | Disbursements |
| `cheques` | Cheques disbursed (filter by status; cancelled cheques are left out of totals) |
| `collections` | Collections |
| `expected-vs-actual` | Expected vs actual collections (repayment rate) |
| `portfolio` | Outstanding loan portfolio |
| `income` | Interest and fee income |
| `collection-sheet` | Daily collection sheet: per officer, who to collect from on a day (due that day + arrears), with phone and location |
| `officer-portfolio` | Loan portfolio performance by officer, branch or product (book size, arrears, PAR, defaulters, disbursements, write-offs) |
| `officer-collections` | Collection performance by officer, branch or product (due vs collected, on-time rate, arrears recovered, prepayments, cash) |
| `upcoming-dues` | Upcoming dues |
| `maturing` | Maturing loans |
| `written-off` | Written-off loans |
| `group-portfolio` | Group loans portfolio: each active group loan with members, outstanding, arrears, members behind, worst DPD and PAR>30 |
| `trial-balance`, `income-statement`, `balance-sheet`, `general-ledger`, `day-book` | Financial statements (Accountant, Admin, Auditor; branch managers see their branch) |
| `loan-statement` | Loan account statement |

Every table on screen and in report exports numbers its rows (#), continuing across pages. Schedules use the instalment number instead. The disbursements report also shows the source bank account and cheque or reference number for each loan.

Single-loan documents:
- `GET /loans/:id/schedule?format=pdf`: printable schedule.
- `GET /repayments/:id/receipt`: repayment receipt.
- `GET /receipts`: the receipt register — every receipt issued (repayments, settlements and recoveries `RC…`, fee & collateral `UP…`, group payments `GR…`; members' shares of a group payment are covered by the group receipt). Search `q` (receipt no., customer or group, number, loan, phone), `kind`, `method`, `branchId`, `from`/`to`; `meta.totalAmount` is the total received (reversed receipts excluded). Each row has `pdf`, the path of its receipt.
- Every loan shows its **dates**: applied (booked), paid out, first payment due, last payment due (final instalment) and last paid — as a strip on the loan and group loan pages, a Dates column in the Loans and Approvals lists, a line under each loan on customer and group pages, and on the schedule PDF.
- Payments show the **time** they were recorded with their date — on receipts, the loan and group pages, the Receipts register and the collections report: "4th Dec. 26, 14:32". A payment entered on a later day than it is dated says so: "29th Aug. 26 (recorded 4th Dec. 26, 09:05)". Registration fee and collateral payments keep their time from v22 (`Loans.upfrontPaidAt`); older ones show the date only.
- Receipts are printed on **A5** (group receipts A5 landscape). Posting a payment no longer opens the receipt: it is kept under **Receipts**, where it can be viewed, printed or downloaded. Every PDF opens in the app, never a new browser tab. Reports open **in the page** (`components/PdfPanel.jsx`), in place of the table or at the top of the screen, covering no control: in the browser's own PDF viewer in a frame on a computer, as pages drawn with pdf.js on a phone. Receipts and other single documents open in a window over the page. **Print** prints just the document at its own paper size. Saving a file (PDF, Excel, CSV) opens a **Save** box asking where, in browsers that offer one (Chrome and Edge on a computer; `lib/files.js`); others download as usual.

### Accounting (general ledger)

Double-entry books for the whole company, with a branch on every line so each branch has its own statements. Menu: **Accounting**.

| Area | How it works |
|---|---|
| Going live | **Accounting → Enter opening balances**, once. The system fills in the loan portfolio, customer savings, cash collateral and unpaid cheques from its own records; the accountant enters cash, bank, assets, borrowings and capital. The difference goes to *Opening balance equity*. Nothing is posted before this. |
| Automatic postings | Every disbursement, repayment (and its reversal), registration fee and collateral, collateral release, write-off, savings deposit/withdrawal and cheque cancellation/replacement posts a balanced journal in the same database transaction. Loan income is counted when collected (cash basis); the portfolio account holds principal only. |
| Vouchers | Payment and receipt vouchers, transfers between cash/bank/mobile money (between branches through the inter-branch account), manual journals. Up to the approval limit (default GH₵1,000) vouchers post at once; larger ones and every manual journal wait for approval by someone other than the preparer. Branch managers approve their branch's vouchers. Entries are reversed, never deleted. Each can carry a scanned receipt and prints as a voucher. |
| Control accounts | Loan portfolio, customer savings, cash collateral held and disbursements payable are kept by the loan and savings records and can't be posted to by hand. The **control check** compares them with the records every time the overview is opened. |
| Cash count | Cashiers count the branch cash against the ledger; a shortage or overage is posted once a manager or the accountant approves. |
| Bank reconciliation | Load the bank statement (CSV), match automatically by amount, date and cheque number or by hand, record bank charges and interest from the statement, and see what explains the difference. |
| Month-end & year-end | Loan loss provision from the PAR buckets (default 1/5/25/50/100 %, editable), closing a period (no entries dated in it; only an administrator re-opens), and the year-end close that moves the profit to retained earnings. |
| Statements | Trial balance, income statement, balance sheet, general ledger per account (also the cash book) and day book, by branch or for the company, on screen and as PDF/Excel. |

### Going live: bringing data over from the old system

**Administration → Data import** (administrators). Three steps, in order, each from an Excel or CSV template (download it on the page; column order is free):

1. **Customers**: the old customer ID, name, phone and branch code (plus optional details). The old ID links the next two steps.
2. **Savings balances**: one balance per customer, including any cash collateral. Opens the savings account with a *balance brought forward*.
3. **Loans in progress**: the original terms (product, amount, disbursement date, frequency, instalments, optional rate) and either the amount repaid or the balance still owed, plus any penalties owed and cash collateral held. The schedule is rebuilt, what was repaid is applied oldest instalment first, and arrears / days past due follow from today. No back-penalties are charged; fully repaid loans are left out.

Every file is checked first and shows each problem by row number; a file with any problem saves nothing, and the same customer or loan can't be imported twice. Compare the branch totals shown with the old system's reports before importing. Then open the books (**Accounting → Enter opening balances**): the loan portfolio and savings are filled in from the imported records; enter the bank and cash balances there. (If the books are already open, each import posts against *Opening balance equity* instead.)

### Finance (phase 2)

Menu: **Finance**. Every rate below is a default in **Tax & payroll settings**; check them whenever the law changes.

| Area | How it works |
|---|---|
| Suppliers & bills | Bills from suppliers with VAT 15%, NHIL 2.5% and GETFund 2.5% (from 2026, all on the same base). Lending is VAT-exempt, so the taxes are part of the cost unless the company is marked VAT-registered. Bills above the approval limit wait for a second person. Paying a supplier settles one or more bills and deducts withholding tax by the supplier's category (goods 3%, works 5%, services 7.5%, rent 8% / 15%) on payments above GH¢2,000. Accounts payable is a control account checked against unpaid bills. |
| Fixed assets | Asset register by category and branch; purchases paid from cash or bank, or registered as already in the books. Straight-line or reducing-balance depreciation charged month by month in one run; disposal with the gain or loss. |
| Payroll | Employees (confidential: accountant, admin, auditor only). A monthly run computes SSNIT (5.5% employee, 13% employer, tier 1 13.5% / tier 2 5%, monthly ceiling) and PAYE on the 2026 GRA monthly bands, then other deductions. Approved by a second person (books the payroll and the payables), then recorded as paid. **Monthly schedule** (on by default): the worker prepares the month's payroll on the 25th (approved commission included); anyone else with payroll responsibility approves it; staff who run payroll are texted when it is ready, on pay day (28th) if it is still not approved or paid, and on the 10th of the next month to pay over PAYE (due 15th) and SSNIT (due 14th). A dashboard banner shows the next step. Days are set in Tax & payroll settings. Payslips as PDF; PAYE and SSNIT schedules for the returns. |
| Budgets | Twelve monthly amounts per income and expense account, per year, for the company or a branch; can start from last year's actuals; approved by a second person; compared with the books to date with favourable / adverse variances. |
| Tax returns | Withholding tax return, VAT and levies on purchases, PAYE schedule, SSNIT contribution schedule (Financial reports → Tax & payroll). |
| Bank of Ghana | The full micro-credit return as an Excel workbook (also opens in Google Sheets), sheet for sheet as the MCAG file, filled from the ledger and the loan records for any period, with the company, management and staff, and advisory committee from **BoG return profiles**; loan classification and provisioning (current, OLEM, substandard, doubtful, loss), prudential summary (capital adequacy, liquidity, PAR, deposits) against the minimums in the settings, and the top 20 borrowers with large exposures. They support, but do not replace, the official return templates. |
| Export | The ledger as a Xero manual-journal CSV, a QuickBooks Online journal CSV, a QuickBooks Desktop IIF file, or the chart of accounts. |

### Operations: messages, MoMo, follow-up, field app, approvals and commission

Settings for all of this: **Administration → Operations settings** (administrators).

| Area | How it works |
|---|---|
| Text messages | Customers get a receipt for every repayment, a notice when a loan is paid out, a reminder before each payment is due (default 1 day before, sent at 07:00), arrears notices on chosen days late (default 1, 7 and 30) and a reminder of any promise to pay. The wording of each is editable. Messages are queued with the transaction that caused them, so a cancelled payment sends nothing, and the same reminder is never sent twice. **Messages** lists every message with its status; customers can be opted out on their record. Reminders, arrears notices and promise reminders wait there as *Review* (setting *Check reminders and arrears notices before they are sent*, on by default): tick or untick customers, then **Send selected** or **Remove selected** (removed messages are kept as cancelled, with who removed them). Receipts and payout notices always go at once. The provider is set with `SMS_PROVIDER` (`nalo`, `hubtel`, `mnotify` or `arkesel`); `log` records messages without sending. Numbers are stored as 233XXXXXXXXX; **Nalo** gets them in the local form 0XXXXXXXXX (`NALO_NUMBER_FORMAT=local`, the default), because messages sent to Nalo as 233… were accepted but not delivered. |
| Broadcast SMS | **Broadcast SMS** (administrators and branch managers; responsibility *Broadcast text messages*) sends one message to many people at once: customers (all, with a running loan, in arrears, or without one; active or also inactive; by branch and loan officer) and/or staff (by role and branch). `{name}` and `{company}` are filled in per person. Blacklisted customers, those who opted out and numbers that cannot receive SMS are left out, and each number gets it once. The page shows the count and the SMS cost before sending (a character outside the SMS alphabet, such as ¢, makes each SMS 70 characters), asks for confirmation, and refuses if the list changed meanwhile. A branch manager reaches only their branch. Sent broadcasts are listed with their progress; their messages are in **Messages** (`/messages?broadcastId=`). API: `POST /ops/sms/broadcasts/preview`, `POST /ops/sms/broadcasts`, `GET /ops/sms/broadcasts`. |
| Holiday greetings | A scheduled job (worker, 08:00 business time) texts every active customer on each public holiday in **Calendar & holidays**: "every year" holidays match on day and month, others on their date. Default wording under **Operations settings → Text messages → Holiday greetings** (`{holiday}` `{name}` `{company}`; on by default; can include staff). Each holiday can have its own message or none (the message icon on the holiday). It is sent as a broadcast by "System" (listed under **Broadcast SMS**), at most once per holiday (`Broadcasts.holidayDate`); if the worker was down at 08:00 it greets on start-up before 20:00. Opted-out, blacklisted and unreachable customers are left out. API: `GET /ops/sms/holiday-greetings/next`, `POST /ops/sms/holiday-greetings` (send today's now). |
| MTN MoMo | **MoMo request** on a loan sends a payment prompt to the customer's phone; once they approve it the repayment is posted automatically with a receipt (`MOMO` method). Loans can also be paid out to an MTN wallet. Pending payments are checked every minute and when MTN calls back; a payment can never be posted twice. `MOMO_MODE=mock` tests the whole flow without moving money. |
| Arrears follow-up | **Follow-up** lists loans in arrears (officers: their own and those assigned to them). Each call, visit, promise to pay, refusal or other contact is logged on the loan (**Follow-up** tab). End of day marks promises as kept or broken. Managers can hand a loan to a recovery officer. |
| Changing a loan | **Settle early**: a quote for today (interest and charges not yet due are rebated, default 100%), then the payment closes the loan. **Waive**: penalties, charges or interest, requested by one person and approved by a manager on **Approvals**. **Restructure**: a new loan for the balance on new terms; carried arrears become a charge on the new loan and the old loan is marked *Restructured*. **Top up**: a new loan that first pays off the old one; the customer receives the difference. **Recoveries** on written-off loans are recorded as income. |
| Approval limits | The largest loan each role may approve alone (default: branch manager GH¢10,000; administrator unlimited). Larger loans wait for someone with a higher limit, and loans from GH¢50,000 need two different approvers (credit committee). Group loans count the group total. The applicant still can't approve their own loan. |
| Field app (offline) | On a phone, **Field app** downloads the officer's collection list. Payments and visit notes can be recorded with no signal; they are kept on the phone and sent when the connection returns, each exactly once. The app can be added to the home screen. |
| Staff performance | Per loan officer: portfolio, PAR>30, disbursements, collections and collection rate, income, new customers and follow-ups. **Commission** each month = a share of the income collected (default 5%), paid in full while PAR>30 is at most 5%, falling to nothing at 15%. Prepared by one person and approved by another; approved commission is added to that month's payroll for officers linked to an employee record. |

### Risk, compliance and savings

| Area | How it works |
|---|---|
| Affordability & credit score | The application records income, expenses and repayments to other lenders (else taken from the latest credit bureau check). Loans already running with the company are added. Debt-to-income above the limit (default 50%, **Compliance → Settings**) can only be approved with a written reason. Each application gets a score out of 100 (repayment history 40, affordability 25, credit bureau 15, identity 10, savings 10) and a grade A–D, with the reason for every point (loan → **Assessment**). It is worked out again while the loan is pending. |
| Credit bureau | **Record check** on the customer page stores a bureau search (XDS, Hudson Price, Dun & Bradstreet), only with the customer's written consent. Loans from an amount set in the compliance settings can't be approved without a check from the last 90 days. **Compliance → Credit bureau file** produces the monthly loan data submission (CSV or Excel). |
| Collateral register | Vehicles, land documents, equipment and so on, with market and forced-sale values, the documents held and where they are kept (customer page, loan → **Security**, **Compliance → Collateral register**). The loan shows its coverage and everything the guarantor stands behind. A manager releases collateral, or marks it sold to recover the debt. |
| KYC / AML | Ghana Card numbers must look like `GHA-123456789-0`. A manager records the NIA check (**Verify ID**), never the person who registered the customer. Customers are screened against uploaded sanctions and PEP lists when registered or renamed, and everyone is re-screened when a list changes. A possible match stops new loans until compliance decides. Any staff member can **report a suspicion**; only compliance sees the reports and files them with the FIC. **Cash transactions** lists cash of GH¢50,000 or more a day per customer, in one go or several. |
| Two-step sign-in | Any user can turn it on (user menu → **Two-step sign-in**) with an authenticator app; roles ticked in **Compliance → Settings** must use it and are taken through the set-up at their next sign-in. Each user gets 8 one-time recovery codes. An administrator can reset it for a lost phone (**Users**), and `ADMIN_PASSWORD_RESET` also clears it for the administrator. |
| Savings & deposits | While a customer is repaying a loan, their savings can't be withdrawn or moved into a fixed deposit; they can still be used to pay the loan, and deposits are always accepted. Savings products pay interest monthly on the lowest balance (none below the product's minimum), run by the accountant (**Savings & deposits → Interest**). Fixed deposits: chosen term, simple interest paid at maturity to savings or in cash, rolled over, or broken early with part of the interest forfeited. **Susu is switched off for now** (`FEATURES.susu` in `packages/shared/src/constants.js`) while it is restructured: no susu accounts, collection, commission, products, report columns, permission or manual text, and the API refuses it. The code and tables are kept; switching it on brings it back (daily contributions on a susu product, commission kept at each cycle end). |
| Software vendor | Every loan processed carries the software support fee for Variable-X Solutions. On the 1st the bill for last month's loans is raised and the administrators are reminded on the dashboard and by text (again two days before it is due, and on the first late day). It is due by the 12th; from the 13th, 5% of the bill is added each day. It is paid under **Administration → Software vendor → Pay**, through **Paystack** (Variable-X's account; mobile money or card). Paystack's charge (`PAYSTACK_CHARGE_PCT`) is added on top, so the company pays bill ÷ (1 − rate) and Variable-X receives the whole bill. The server starts the payment (`POST /vendor/bills/:id/paystack`, with a reference `VXP-<bill>-<random>`) and the company pays on Paystack's checkout. The bill is marked **paid** only when Paystack's verify call says that reference succeeded, in GHS, for the amount asked. That check is made when the company comes back (`POST /vendor/payments/check`), by Paystack's webhook (`POST /api/v1/paystack/webhook`, HMAC SHA512 signature with the secret key; the message only triggers the check), and by the worker: every minute for payments started 2 to 60 minutes ago, and daily for older ones (after 2 days unpaid they are marked abandoned). A second checkout paid for a bill already paid is recorded as a duplicate, and Variable-X is texted to refund it. The payment is booked Dr the bill's expense accounts and Dr **Bank charges** (Paystack's charge), Cr Mobile money wallet. With `VENDOR_ALERT_PHONE` set, Variable-X gets a text for each payment (not counted in the company's allowance). Bills paid by MoMo before Paystack and still *Confirming* stay so until settled by hand. On the dashboard the bill shows in light red from the **25th** of each month and stays until it is confirmed paid (due by the 12th). Once confirmed, it comes off until the next 25th. **Yearly plan:** under **Software vendor → Yearly plan**, an administrator can ask for a yearly invoice (`VX-Y202612`): 12 months of today's monthly plan fee for the price of **10**. The price is fixed for the year, whatever the band. It is due within 12 days with no late charge; if it isn't paid by then, the offer lapses and the plan is billed monthly. It can be withdrawn while unpaid. Its 12 months start from the month the payment is recorded (or after a yearly plan already running). The monthly bills for those months charge only texts above the allowance. It is paid and confirmed like a monthly bill, booked to Software subscription. If Variable-X refuses the payment, the cover is removed and those months' unpaid bills get their plan fee back. The yearly payment is booked to **Prepaid software subscription** (1320). As each covered month's bill is raised, a twelfth moves to Software subscription. API: `POST /vendor/year`, `POST /vendor/bills/:id/cancel`. **Vendor console (Variable-X only):** `npm run vendor:console -w @mc/api` on the vendor's own computer opens http://127.0.0.1:4600. It lists the payments waiting at every company, to confirm or refuse with one click. Companies and keys go in `~/.sikadesk-vendor.json` (`{ "companies": [{ "name", "url", "key" }] }`, chmod 600), and the keys never reach the browser. After a deploy, `npm run vendor:console -w @mc/api -- --check` shows for each company whether it is up, migrated and accepting the key. With `VENDOR_ALERT_PHONE` set, Variable-X gets a text when a payment is recorded. While a payment waits 2 or more days for confirmation, it gets one reminder a day. These texts go through the company's SMS account but don't count towards its allowance. The **Software vendor bills** report (Accounting; needs *See the software vendor bill*) lists the bills raised in a period, what was paid with the vendor receipts, what waits for confirmation, what is owed, the prepaid balance left and the months the yearly plan covers. It is linked from the Bills card. |

### Group lending

Customers can form **solidarity groups** (sidebar → **Groups**) that borrow together and guarantee each other.

| Step | How it works |
|---|---|
| Group | Name, branch, loan officer, meeting day, frequency and place. Members must be active customers of the group's branch. A customer belongs to one group at a time. Leader, secretary and treasurer are held by one member each; giving the role to someone else moves it. |
| Application | A group with at least 3 members applies once, with an amount per member (at least 2 must take part). Each member gets their **own loan** on the same product and terms, linked to the group loan, so every member keeps their own schedule, ledger and credit history. Each amount must be within the product's limits. No individual guarantor is needed. A group has one loan in progress at a time. |
| Approval and disbursement | The group loan is approved, rejected and disbursed as a whole, on the group loan page (it also appears on **Approvals & disbursement**). Members' loans can't be approved or disbursed one by one. Everyone is paid on the same day and repays on the same dates. Cheque disbursements take one cheque per member (numbers can be filled in sequence). |
| Group payment | At the meeting the group pays one amount, which gets one group receipt (`GR…`). It is shared among the members: first what each has due (in proportion if the money is short), then any extra over their balances. The cashier can change any member's share. Each share is posted to the member's loan as a normal repayment. A member can still pay on their own loan. |
| Reversal | A group receipt is reversed as a whole (managers and admins). Its members' shares can't be reversed one by one. |
| Leaving | A member with a group loan in progress can't leave until it is repaid. |

The **Group loans portfolio** report lists each active group loan with outstanding, arrears, members behind on payments, worst days past due and PAR>30.

### Ask SikaDesk (plain-English analytics)

Administrators (the CEO) and branch managers can type questions such as *"How are we doing this month compared with last month?"* or *"Which officers have the worst PAR in Kumasi?"* on the **Ask SikaDesk** page. The answer comes back in plain English, with headline figures, charts and tables that can be downloaded.

How it works (`apps/api/src/modules/insights/`):
- Claude (Anthropic API, default model `claude-opus-5-5`) receives the question and a fixed set of **read-only tools**: the management overview, every standard report above (except single-loan ones), trends over time, and a list of branches, products and officers. It cannot write SQL or change anything.
- Every tool runs the same report code as the Reports screens **with the asker's permissions**. A branch manager only gets their own branch.
- Before results go to Claude, money is converted to GHS and phone numbers, guarantors and locations are removed. Customer names appear only in lists such as defaulters.
- Answers stream to the browser as they are written. Conversations are saved per user (`AiConversations`), and follow-up questions keep the context. Each question is recorded in the audit log, and its token use and cost go to `AiUsages`.
- Limits: `AI_DAILY_QUESTIONS` per user per day and a company-wide `AI_MONTHLY_BUDGET_USD`. Administrators see this month's spend under the question box.

To switch it on, set `ANTHROPIC_API_KEY` (see [DEPLOYMENT.md](DEPLOYMENT.md)). Without a key the page explains how to switch it on. **Data protection:** report figures, and customer names in lists, are sent to Anthropic to produce answers. Record Anthropic as a data processor.

### The manual as a PDF

**Help & manual** has a **Download manual (PDF)** button, and each chapter a **Download chapter** link. The API draws the PDF from the same chapter files the screen shows (`apps/api/src/modules/help/`), so it is always up to date with the app.

### Sikaba (the guide to using the app)

Everyone signed in can click **Sikaba** in the top bar and ask, in their own words, how to do something, what a screen or term means, or who does what. Sikaba answers from the built-in manual only (`apps/api/src/modules/sikaba/`):
- The whole manual (the same chapter files the Help & manual screen shows, `apps/web/src/features/help/content/`) is in Claude's system prompt, cached for an hour. A question costs little more than its own words.
- Each question carries the asker's role, reach and permissions and the screen they are on, so answers fit the person ("you'll need a branch manager to approve it"). Answers link to manual chapters (`help:` links) and screens.
- It sees **no company data** and has no tools: nothing about customers or loans is sent to Anthropic, only the question, the recent conversation, the company's name, and the asker's name, role and branch.
- The conversation stays in the browser tab and goes back with each question (up to 20 turns). Each question is in the audit log (`sikaba.ask`), and its cost goes to `AiUsages` (`feature = 'sikaba'`).
- Limits: `SIKABA_DAILY_QUESTIONS` per user per day (default 60), counted apart from Ask SikaDesk; the company-wide `AI_MONTHLY_BUDGET_USD` is shared. `SIKABA_EFFORT` (default `low`) sets how hard it thinks. Without `ANTHROPIC_API_KEY` the button is hidden.

### Daily collections

The **Collections** page (loan officers see **My collections**) lists everyone to collect from on a date: instalments due that day plus arrears brought forward, the amount collected so far, and what is still outstanding. Payments can be taken straight from the list, and the sheet prints for field visits. Past dates are rebuilt as they stood at the start of that day, so later payments don't hide what was due. The dashboard shows today's total.

### Daily accounts

**Daily accounts** (branch managers, the accountant, administrators: `collections.account`) is where each loan officer accounts for the day's collections. The money handed over is entered by method (cash, MoMo, transfer, cheque) and checked against the repayments, recoveries and susu/savings deposits the officer recorded that day. Payments entered by office staff for the officer's customers can be ticked in when the officer collected them. A difference needs a note; nobody takes their own account; receipts changed afterwards flag the account to be checked again. Nothing is posted to the ledger.

**Today's collections** (the same people) is a dashboard of the day before the officers account: money received so far against what was due, by method, hour, loan officer and branch, every payment, and who has yet to pay. It refreshes every minute and can show an earlier day.

### End of day

`POST /api/v1/eod/run` (admin), `npm run eod [-- YYYY-MM-DD]`, or the BullMQ worker on `EOD_CRON` (default 23:30, Africa/Accra). Each run:
- Marks overdue instalments.
- Accrues penalties.
- Updates each loan's outstanding balance, arrears, DPD and PAR bucket.
- Flags defaulters.
- Marks promises to pay as kept or broken.
- Takes the susu commission for cycles that ended (only while susu is switched on).

The same page has **Equal instalments for older flat loans**: *Check loans* lists running flat loans still carrying the old uneven split (e.g. 209.99 … 210.11) and *Recalculate* gives them equal instalments, keeping each loan's total principal, interest, dates, charges and penalties, and re-applying the payments already made (also `node scripts/recalc-flat-instalments.js [--apply]`).

### Deploying an update

1. Deploy the new version, then run the migrations on the server: `npm run db:migrate -w @mc/api`.
2. Set any new settings in the server's environment (in Dokploy, quote values that contain `#`). For example, `PAYSTACK_SECRET_KEY` and `PAYSTACK_CHARGE_PCT`. Paystack allows one webhook URL per account (`https://<API address>/api/v1/paystack/webhook`), so with several companies it reaches one server only. That is fine: each server also checks its own payments started in the last hour every minute, and older ones daily, and a webhook for another company's reference is ignored.
3. Check that `https://<the company's API address>/api/ready` answers `{"ok":true}` (database ready).
4. In the app, open the dashboard and **Administration → Software vendor**: the bill card and the yearly plan should show, and **Pay** shows the bill with Paystack's charge.

## Tests

```bash
npm run test:unit   # loan engine (Vitest, no DB)
npm run test:api    # rebuilds microcredit_test, then runs the full lifecycle through the HTTP API
npm run test:e2e    # Playwright in Chrome against the running dev servers + demo data
npm run db:reset    # drop all tables and rebuild the dev database (refuses in production)
```

Schema changes are versioned: mark a new table or column in `src/models/schema.js` with `addedIn: N` and add a migration that calls `schema.up(queryInterface, Sequelize, N)`, as `20261128000002-cheque-disbursement.cjs` does.

## Security

The full assessment is in [`docs/FTG-Micro-Credit-Security-Assessment.pdf`](docs/FTG-Micro-Credit-Security-Assessment.pdf). Section 6 lists what to do before going live.

| Area | How it works |
|---|---|
| Employees only | Apart from administrators, every account must belong to an active employee (Payroll → Employees; one account each). Checked at sign-in (`403 NOT_EMPLOYED`) and on every request, so deactivating an employee or an end date passing stops the account at once. Migration 36 linked existing accounts to the employee with the same email or phone; the Users page flags any left unlinked. |
| Sign-in | The username is the user's email address. An account locks for 15 minutes after 5 wrong passwords or codes, and administrators can unlock it from **Users**. Two-step sign-in (authenticator app, RFC 6238) can be required per role; the secrets are encrypted and recovery codes stored only as hashes. |
| Passwords | At least 10 characters with letters and numbers (`packages/shared/src/password.js`). A password set by someone else — a new account, an administrator's reset, the first production administrator, or `ADMIN_PASSWORD_RESET` — must be replaced at the next sign-in: until then the server refuses everything but changing it (`PASSWORD_CHANGE_REQUIRED`). An administrator can untick this when setting a password. |
| Sessions | Signing out, changing a password, changing a role, branch or email, or disabling a user revokes all of that user's sessions. Each token carries a session version, and the user's role is always read from the database. |
| Audit log | Every change and financial action records who, when, the IP address, the **device** (phone/tablet/computer, model where Chrome provides it, operating system, browser) and, when the user allows location in the browser, **where** it was done (the device's GPS, with accuracy, linked to the map). The web app sends these as `X-Client-Device` and `X-Client-Location` headers (`apps/web/src/lib/clientContext.js`, `apps/api/src/lib/device.js`). They come from the user's device, so treat them as evidence, not proof. No outside location service is used. |
| Location for field staff | A role can be marked **Location required** (Administration → Roles); it is on for roles that hold their own customers, such as Loan officer. People on such a role see a "Turn on location" screen until their device gives a position, and the server refuses any change from them (`428 LOCATION_REQUIRED`) without a position less than 15 minutes old. Reading and signing in are not affected. Location works only over HTTPS or on `localhost`, so a phone opening the dev server by its network address over HTTP cannot share one. |
| Network | In development, SQL Server, Redis and the API listen on `127.0.0.1`. Only the web dev server is reachable on the network. |
| Production | The API refuses to start with a placeholder `JWT_SECRET`, an unencrypted or unverified database connection, or the `sa` login. |
| Tests | `apps/api/tests/security.test.js` holds regression tests for every finding. Run `npm audit` and `npm test` on every change. |
