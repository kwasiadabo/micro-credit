---
title: Compliance
section: Compliance
order: 1
routes: /compliance
who: Administrators manage; auditors view; accountants download the bureau file; managers see collateral
summary: Sanctions and PEP name matches, KYC reviews due, suspicious transaction reports, the cash transaction report, the credit bureau file, watchlists, collateral and lending rules.
perms: compliance.view, bureau.report, collateral.release, customers.verify
---

## Name matches

Every customer is screened against the uploaded watchlists when registered, when their name changes, and when a list is uploaded. A **possible match** stops new loans until decided.

**Review** a customer: compare the date of birth, nationality, ID and address with the **Similar listed names** found. Decide, with **Reasons** (e.g. *Different date of birth and Ghana Card number*):

- **Not the same person** — the customer can borrow again.
- **Confirmed match** — on a sanctions list: the customer is **blacklisted** (report it to the FIC); on a PEP list: marked **high risk** (enhanced checks).

## KYC reviews due

*Branch managers and administrators (Verify customers), within their reach.* Customers whose KYC needs attention, with what each needs:

- **ID expired** / **ID expiring** — the ID's expiry date has passed, or falls within the period chosen.
- **Review overdue** / **Review due** — the periodic KYC review date has passed, or falls within the period.
- **No review date** — verified before review dates existed: review them once to start the cycle.
- **Enhanced due diligence needed** — a verified PEP or high-risk customer whose EDD isn't approved: a compliance manager approves it on the customer page (**Approve EDD**).

Choose **Due within** (today, 30, 60 or 90 days). Open the customer and click **Review KYC** (see [Customer page](help:customer-page#identity-screening)). With *KYC before a loan* on, a loan waits while the customer's ID has expired or their review is overdue.

## Related parties

*Administrators, auditors, branch managers.* Customers marked as a **related party** — a director, shareholder or member of staff, or someone close to one — with their loans: **Applied / approved**, **Outstanding**, **Arrears** and **Days late**. The summary gives how many there are, what they owe, and their **share of the principal outstanding** of the whole loan book. **PDF** or **Excel** for the board.

Mark a customer on the [customer form](help:customer-form#related-party). Their loans are approved by head office only, and the insider they are linked to never approves, rejects or pays out their loans.

## Monitoring alerts

*Administrators review; auditors see.* Patterns found in recent activity, checked every end of day (or **Run checks now**):

| Pattern | Raised when |
|---|---|
| Cash split under the reporting threshold | One customer paid in cash several times within the look-back days, each payment under the cash transaction threshold, together reaching it. |
| Unusually large repayment | One repayment is at least the set % of the loan (and at least the set amount). |
| Loan paid off very early | A loan was paid off within the set % of its term (not by a top-up). |
| Frequent reversals by one staff member | Someone reversed the set number of repayments or more in 30 days. |
| Phone / address shared by several customers | The set number of active customers share one phone, or one address: possibly one person under several names. |

Each finding is raised once. **Review** it: say **what was checked and found**, then **Clear: explained**, or **Escalate to a suspicious report** — that opens a report under *Suspicious reports* for the FIC. Never tell the customer.

## Suspicious reports

Raised by staff from a customer page (**Report suspicion**). Each: **Report** number, customer, **Grounds**, **Raised by**, **Status**. Open one and decide:

- **Filed with the FIC (goAML)** — enter the **FIC reference**.
- **Closed: not suspicious after review** — with reasons.

Staff who raise a report see only its number. **Never discuss it with the customer** (tipping off is an offence).

## Cash transactions

Every cash transaction at or above the **cash transaction report threshold** (GH₵50,000 by default) in a period — **Date**, customer, **In / out**, **Transactions**, **Amount** — for the FIC cash transaction report. Choose **From** / **To**.

## Activity report

**Reports → AML/CFT activity** sums up a period's work in one table: screening and name-match decisions, PEPs and high-risk customers, enhanced due diligence, KYC reviews, monitoring alerts, suspicious reports and reportable cash transactions. Download it as PDF or Excel for the board or the FIC.

## Credit bureau file

Licensed lenders send their loan data to the credit bureaus every month. Choose the **Month** and download (CSV or Excel): every loan running in the month with the borrower's identity, balances, arrears and Bank of Ghana classification. Balances are as at download time, so **download at month end**.

**Layout**: *Standard* has every column. Choose a bureau to get the file in that bureau's layout, ready to upload. The first time, click **Columns for this bureau** (*Credit bureau reporting*): tick the columns its template has, put them in its order (↑ ↓), type its heading for each, and choose how it wants **dates** (2026-12-31, 31/12/2026, 31-12-2026 or 20261231) and **amounts** (cedis or pesewas). **Use standard columns** removes the layout.

### Submissions to the bureaus

*Accountants and administrators record; auditors see.* A table of the last six months against each bureau: **Accepted**, **Some records rejected**, **Rejected**, **Sent: no answer yet** or **Not sent**. Below, every submission:

- **Record a submission** — the **Month of data**, the **Bureau**, the date **Sent on** and the file name. The number of loans in the month's file is counted and kept.
- **Record answer** — the bureau's acknowledgement: **Accepted**, **Some records rejected** (how many) or **Rejected**, the date, the bureau's reference and the **Errors given**.
- **Resubmit** — once the records are corrected and the file sent again: recorded against the first submission.

A customer who disputes what a bureau shows is handled as a [bureau dispute](help:cases).

## Watchlists

**Lists in use**: each **List** (e.g. UN, OFAC, GHANA PEP), its **Type** (**Sanctions** or **Politically exposed persons**), how many **Names**, when **Uploaded**; **Remove list**.

**Upload or replace a list**: **List name**, type, **File (Excel or CSV)** → **Upload and screen everyone**. Uploading the same name replaces it. Upload the UN consolidated sanctions list (as Ghana must apply it) and a PEP list.

## Collateral

- **Cash collateral**: every loan's cash collateral — **Required**, **Held now**, **Applied to loan**, **Paid**, **State** (not paid yet, held as collateral, applied, released). Search and filter; **Full report, PDF & Excel** opens the Cash collateral report.
- **Other security (items)**: vehicles, land documents and other items — **No.**, **Item**, loan, **Forced sale** value, **Insured to**, status. Managers release them or mark them sold.

## Data retention

*Administrators.* Customer records are kept for the years set in Settings after the customer's last activity (6 by default; the Anti-Money Laundering Act requires at least 5). The list shows customers past that period with no open loan, no money held and no open case.

**Anonymise** (reason, and type the customer number to confirm) removes for good their name, ID number and expiry, phone, email, address, business, employment, income, notes, ID check details, guarantors' details, documents and photos. The customer number and every loan, payment, account entry and report figure stay, so the books still add up. It is in the audit log.

## Settings

| Setting | Means |
|---|---|
| Most of a customer's income repayments may take (%) | The debt-to-income limit (50% by default). Above it, approving needs a written reason. |
| Credit bureau check needed for loans from (GH₵) | Blank = never required. From this amount a check from the last 90 days is needed to approve. |
| Cash transaction report threshold (GH₵) | For the cash transactions list. |
| Sign out after this many idle minutes | 15 by default. A session with no key press, click or touch for this long ends; 0 = never. |
| Switch off accounts unused for (days) | 90 by default. Staff accounts not signed into for this long are switched off at end of day (administrators are only flagged). See [Users](help:users). |
| Approve and pay out loans only to customers whose KYC is verified | On by default. Until a manager sets the customer's KYC to **Verified**, **Approve** and **Disburse** stay greyed out; a rejected KYC blocks the loan. |
| …and only once the customer's consent and declaration are recorded | On by default (Data Protection Act). A loan is approved and paid out only once the customer's consent to the use of their personal data and their declaration are recorded (Customer page → **Consent & declaration**). |
| …and, for high-risk and politically exposed customers, only once enhanced due diligence is approved | On by default. Their loans wait until the source of wealth is recorded and a compliance manager approves (customer page → **Approve EDD**). |
| Pay out a loan only once the customer has accepted the key facts and agreement | On by default. **Disburse** is refused until the key facts statement and loan agreement have been issued for the loan's current terms and the customer's acceptance is recorded (loan → **Cost & documents**). |
| Loans to related parties are approved by head office only | On by default. A branch manager can't approve a related party's loan; an administrator (or another company-wide approver) does. |
| KYC review every (months), by risk rating | Low 36, Medium 24, High 12 by default. The next review is set when KYC is verified and from each review. |
| Credit scorecard and limits | **Points for each factor** (repayment history 40, affordability 25, credit bureau 15, identity 10, collateral 10 by default; they must add up to 100) and the **lowest score for each grade** (A 80, B 65, C 50). **Approve without a reason down to grade**: below it, the approver writes why. **Most one customer may owe**: the single-borrower limit, in loan principal (active loans' balance plus loans approved or applied for); checked when a loan is applied for and approved. **Recommendation needed**: an individual loan is approved only once the loan officer has given a recommendation. |
| Keep customer records for (years) | 6 by default, at least 5: after that the customer can be anonymised (Data retention). |
| Transaction monitoring | The look-back days and the thresholds of each monitoring rule above. |
| Days to resolve complaints and requests | Complaint 10, bureau dispute 10, data request 21, data breach 3 by default: the deadline of each new [case](help:cases). |
| Two-step sign-in | Roles ticked must confirm every sign-in with a code from an authenticator app; they're taken through set-up at their next sign-in. Recommended: administrator, accountant, branch manager. |
