---
title: The loan page
section: Lending
order: 4
routes: /loans/:id
who: Everyone who works with loans
summary: Everything about one loan: its figures, dates, schedule, repayments, ledger, follow-up, assessment, security and documents.
perms: reports.view
---

## The top of the page

- **Loan number, status** and badges (e.g. *Defaulted*, *Part of group loan*, *Brought over from the previous system*).
- The customer (click to open), product and branch.
- **Action buttons** — only those your role and the loan's status allow. See [Loan actions](help:loan-actions).
- A **dates strip**: applied (booked), paid out, first payment due, last payment due, and last paid.
- **Fee & collateral banner**: before approval, what must be paid (amber) with **Record fee & collateral**; afterwards, what was paid, the receipt, and the collateral held, applied or released (green), with **Receipt** and **Apply collateral**.
- **Figures**: Principal, Total repayable, Paid, Outstanding, Arrears, Next due.

## Tabs

### Schedule

Every instalment: **Due date**, **Principal**, **Interest**, **Charges**, **Penalty**, **Total due**, **Paid**, **Balance** and **Status** (Pending, Due, Partial, Paid, Overdue). Before payout it says the schedule is generated at disbursement and shows what was expected at application.

**Repayment schedule** (top of the page) opens the schedule to give the customer, with **Print** and **Download**. It lists the customer and loan details, any processing fee or other upfront fee, the cash the customer receives, and every instalment with its amount. Before the loan is paid out it is a *proposed* schedule, worked out as if paid out today — the dates are fixed on the day it is paid out. Afterwards it also shows what has been paid and what is left. There is a line for the customer's signature. *Instalments edited by hand on …* appears after [Edit instalments](help:loan-corrections#edit-instalments).

**Loan statement** (top of the page, once the loan is paid out) opens a statement to give the customer, with **Print** and **Download**. It has the customer's details (name, number, phones, address, business, ID, branch and loan officer), the loan's terms (product, amount lent, interest, instalments, payout, first and last due dates, total to repay, status), every payment with its receipt, the day it was **Entered** in SikaDesk and the day it was **Paid on** (they differ for a payment entered late), how it was split and the balance left after it, and where the loan stands now: total paid, balance owed, anything overdue and the next payment. Payments made in a previous system come first for an imported loan; SikaDesk's payments follow in the order they were entered, the order the balance follows. Reversed payments are left out. (The [Loan account statement](help:reports) report is the ledger view of the same loan, for staff.)

### Repayments

Every payment: **Receipt**, **Date & time**, **Amount**, method, how it was split (principal, interest, charges, penalty — *allocated oldest instalment first*), **Received by**. Reversed payments are struck through with the reason. Managers see **Reverse**. On an imported loan, payments from the old system are listed, marked *Previous system*; any part of the amount repaid before the import not listed one by one shows as *Not itemised*.

### Account ledger

The loan account's entries, in the order they were keyed in: **Entered** (date and time), **Value date** (the day the money moved; amber when backdated), **Type** (fee, disbursement, interest, charge, penalty, repayment, waiver, reversal…), **Details**, **Ref.**, **Debit**, **Credit**, balance after, and **By** whom. The account opens when the fee is paid or the loan is disbursed.

### Follow-up

Every call, visit and promise logged, with outcomes; the recovery officer; waivers asked for and their decisions; MoMo requests. See [Arrears follow-up](help:follow-up).

### Details

The application: purpose, guarantor, the terms frozen at application (rate, method, frequency, instalments, charges, penalty, collateral %), who captured and approved it and when, notes. **Disbursement cheques** shows each cheque (with the number and total when there are several), its status, and **Clear** / **Cancel**, or **Issue replacement** on a cancelled one.

### Assessment

- **Loan officer's recommendation**: recommended, recommended for a smaller amount, or not recommended, with the reasons, who gave it and when. **Give recommendation** / **Change** while the loan is pending.
- **Credit score** out of 100 with grade A–D and the reason for each point. Loans applied for before scoring existed say so.
- **Affordability**: the share of income repayments take, against the limit; or that income wasn't recorded.
- The latest credit bureau check (or that none was done in the last 90 days).

### Security

- **Coverage**: exposure, cash collateral held, items at forced-sale and market value, and the share of the loan covered.
- **Collateral for this loan**: cash collateral (required, held, applied, released), **Add cash collateral**, the list of **collateral payments added to this loan** (with **Reverse** for managers), and other security items (**Add item**, **Release**, **Sold to recover**). See [Fees and collateral](help:fees-and-collateral).
- **Guarantor**: who, and what else they already guarantee.

### Cost & documents

- **Cost of credit**: interest and every fee, per year (APR), and the total cost.
- **Documents for the customer**: **Key facts statement**, **Offer letter**, **Loan agreement** — each prints with signature lines. Give the key facts statement before the customer signs.
- These buttons are previews. **Issued to the customer & acceptance** keeps the copy the customer receives:
  1. **Issue key facts statement**, **Issue offer letter**, **Issue loan agreement** (*loan officers, managers*; before payout) — the PDF opens to print and is kept exactly as issued, with its date, who issued it, the APR shown and a fingerprint (SHA-256). Click a line to open the copy as issued. *Current terms* marks those that match the loan now; after a change of terms they show *Old terms* and must be issued again.
  2. **Record acceptance** once the customer has read (or had read to them) the key facts and agreement and agrees: **How** (*signed*, *thumbprint*, *electronic*), **On** which day, **Witnessed by** (for a signature or thumbprint), the **Signed copy** (upload it under the customer's Documents as *Signed agreement* first) and notes.
- With *Pay out only once the customer has accepted* on (Compliance settings), an approved loan shows **Terms not accepted yet** and **Disburse** is refused until acceptance is recorded for the current terms. For a group loan, record it on each member's loan.
