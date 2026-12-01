# FTG Consult — Micro Credit

Authored by **Kwasi Adabo Boakye** for **Variable-x Solutions**, with Claude's assistance.

Built for **First Time Grade Consult Ltd.** ("Your Success, Our Priority"). Brand name, tagline and colours live in `BRAND` (`packages/shared/src/constants.js`); logo files are in `apps/web/public/brand/` and `apps/api/assets/`.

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
| Interest | Flat. Total interest = principal × rate × term. The rate basis is per annum, per month, per period or per loan. Principal and interest are split evenly across instalments, and the rounding remainder goes on the last instalment. |
| Frequencies | Daily: consecutive business days. Weekly, bi-weekly and monthly: each date is computed from the anchor date and then moved off weekends and holidays, so shifts never pile up. Month ends are clamped, so 31 Jan + 1 month = 28/29 Feb. |
| Calendar | Weekend days, the shift rule (next or previous business day) and the 360- or 365-day year are set under **Calendar & holidays**. Fixed holidays recur every year. Movable holidays (Easter, Eid, Farmers' Day) must be added each year. |
| Charges | Four timings: deducted from the disbursement, paid upfront, capitalised (spread over the instalments), or charged per instalment. Each charge is either a fixed amount or a percentage. |
| Penalties | Options: none, a fixed one-off amount, a one-off percentage, a daily percentage, or a monthly percentage of the overdue instalment. Each has grace days and an optional cap. Penalties are accrued by end of day, and re-running it is safe. |
| Allocation | Oldest instalment first. Within an instalment, payment follows the product's order (default: penalty → charges → interest → principal). Money above the current dues prepays future instalments. Payments above the full balance are rejected. |
| Reversal | Marks the repayment reversed and re-applies all remaining repayments from scratch, so the schedule ends up exactly as if the payment never happened. |
| Arrears | Days past due (DPD) is counted from the oldest unpaid due date. PAR buckets are Current, 1–30, 31–60, 61–90 and 90+ days. A loan is a defaulter once DPD reaches its product's threshold. |
| Disbursement | Cheque and bank-transfer disbursements must name the company bank account the money leaves from (Admin → **Bank accounts**; an account can be limited to one branch). Each cheque disbursement records the cheque number, date and payee in a cheque register. A cheque number can be used only once per bank account. |
| Cheques | Each cheque is **Issued**, **Cleared** (with the date the bank paid it) or **Cancelled** (with a reason). Clear one or many from the **Cheque register**. A cancelled cheque can be replaced immediately or later from the loan. The replacement keeps the amount and links to the cheque it replaces. Cancelled numbers are never reused. Cheque status changes don't touch the loan balance; a loan with only cancelled cheques is flagged as not yet paid out. Cashiers can clear cheques; only managers and admins can cancel. |
| Fee & collateral | Before **any** loan can be approved, whatever its product, the applicant pays a processing fee and a cash collateral. Both are company-wide percentages of the amount applied for, set by an admin under **Company settings** (0 = not required). One payment records both and prints a receipt (`UP…`). The fee is income (in the **Interest and fee income** report) and is not refunded if the application is rejected. The collateral goes into the customer's savings account (opened automatically) and is locked: withdrawals and savings-funded payments can't touch it. It is released when the loan is fully repaid or the application is rejected. A manager can **apply collateral** to the loan when the customer falls behind, and any collateral still held is applied automatically before a write-off. For a group loan every member pays, and **Record fees & collateral** on the group loan does it for all unpaid members at once. |
| Snapshots | A loan freezes its product's rate, charges, penalty rule and allocation order at application. Editing a product never changes existing loans. |
| Ledger | Each disbursed loan gets its own loan account (balance = amount owed). Savings accounts hold deposits and can fund repayments. Every entry is immutable and records the balance after it. |

### Roles

| Role | Can do |
|---|---|
| Admin | Everything |
| Branch manager | Approve, disburse, write off and reverse within their branch |
| Loan officer | Register customers and apply for loans within their own portfolio |
| Cashier | Disburse, take repayments and handle savings transactions within their branch |
| Auditor | Read-only access to everything, including the audit log |

The person who captures a loan cannot approve it. The full permission list is in `packages/shared/src/constants.js`.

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
| `loan-statement` | Loan account statement |

Every table on screen and in report exports numbers its rows (#), continuing across pages. Schedules use the instalment number instead. The disbursements report also shows the source bank account and cheque or reference number for each loan.

Single-loan documents:
- `GET /loans/:id/schedule?format=pdf`: printable schedule.
- `GET /repayments/:id/receipt`: repayment receipt.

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

### Ask FTG (plain-English analytics)

Administrators (the CEO) and branch managers can type questions such as *"How are we doing this month compared with last month?"* or *"Which officers have the worst PAR in Kumasi?"* on the **Ask FTG** page. The answer comes back in plain English, with headline figures, charts and tables that can be downloaded.

How it works (`apps/api/src/modules/insights/`):
- Claude (Anthropic API, default model `claude-opus-5-5`) receives the question and a fixed set of **read-only tools**: the management overview, every standard report above (except single-loan ones), trends over time, and a list of branches, products and officers. It cannot write SQL or change anything.
- Every tool runs the same report code as the Reports screens **with the asker's permissions**. A branch manager only gets their own branch.
- Before results go to Claude, money is converted to GHS and phone numbers, guarantors and locations are removed. Customer names appear only in lists such as defaulters.
- Answers stream to the browser as they are written. Conversations are saved per user (`AiConversations`), and follow-up questions keep the context. Each question is recorded in the audit log, and its token use and cost go to `AiUsages`.
- Limits: `AI_DAILY_QUESTIONS` per user per day and a company-wide `AI_MONTHLY_BUDGET_USD`. Administrators see this month's spend under the question box.

To switch it on, set `ANTHROPIC_API_KEY` (see [DEPLOYMENT.md](DEPLOYMENT.md)). Without a key the page explains how to switch it on. **Data protection:** report figures, and customer names in lists, are sent to Anthropic to produce answers. Record Anthropic as a data processor.

### Daily collections

The **Collections** page (loan officers see **My collections**) lists everyone to collect from on a date: instalments due that day plus arrears brought forward, the amount collected so far, and what is still outstanding. Payments can be taken straight from the list, and the sheet prints for field visits. Past dates are rebuilt as they stood at the start of that day, so later payments don't hide what was due. The dashboard shows today's total.

### End of day

`POST /api/v1/eod/run` (admin), `npm run eod [-- YYYY-MM-DD]`, or the BullMQ worker on `EOD_CRON` (default 23:30, Africa/Accra). Each run:
- Marks overdue instalments.
- Accrues penalties.
- Updates each loan's outstanding balance, arrears, DPD and PAR bucket.
- Flags defaulters.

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
| Sign-in | The username is the user's email address. An account locks for 15 minutes after 5 wrong passwords, and administrators can unlock it from **Users**. |
| Passwords | At least 10 characters with letters and numbers (`packages/shared/src/password.js`). |
| Sessions | Signing out, changing a password, changing a role, branch or email, or disabling a user revokes all of that user's sessions. Each token carries a session version, and the user's role is always read from the database. |
| Network | In development, SQL Server, Redis and the API listen on `127.0.0.1`. Only the web dev server is reachable on the network. |
| Production | The API refuses to start with a placeholder `JWT_SECRET`, an unencrypted or unverified database connection, or the `sa` login. |
| Tests | `apps/api/tests/security.test.js` holds regression tests for every finding. Run `npm audit` and `npm test` on every change. |
