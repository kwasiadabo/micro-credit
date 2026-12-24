---
title: Rules the system enforces
section: Reference
order: 1
who: Everyone
summary: The controls built into SikaDesk — what is refused, and why.
---

| Rule | What happens |
|---|---|
| One person, one record | A Ghana Card number can belong to one customer only, on registration, editing and data import. A phone already used by another customer needs confirming. |
| Four eyes | Whoever captures a loan, voucher, journal, supplier bill, payroll, waiver, commission, facility, early closing or maturity change cannot approve it. Whoever registers a customer cannot verify their identity. |
| KYC before a loan | A loan (individual or every member of a group loan) is approved and paid out only once the customer's KYC is **Verified**. The application can be taken before. Switch off in Compliance settings. It also waits while the customer's ID has expired, their periodic KYC review is overdue, or their consent to the use of personal data and declaration aren't recorded. |
| Fees before approval | The registration fee and (if the product requires it) cash collateral must be recorded before a loan can be approved. |
| A loan officer for every borrower | No loan can be applied for until the customer has a loan officer. |
| Approval limits | Each role approves loans up to its limit (branch manager GH₵10,000 by default); above it, head office. From the credit committee amount (GH₵50,000) two different people must approve. A role with no limit can't approve. |
| Affordability | If repayments take more than the debt-to-income limit (50%) of income, approving needs a written reason. |
| Credit bureau | Loans from the amount set in Compliance settings need a bureau check from the last 90 days, taken with the customer's written consent. |
| Sanctions screening | A possible match on a sanctions or PEP list stops new loans until compliance decides. A confirmed sanctions match blacklists the customer. |
| Collateral is locked | Cash collateral stays in the customer's collateral account, locked, until the loan is repaid or rejected; it can't be refunded, and can be applied to arrears or before a write-off. |
| Collateral during a loan | No refunds while the customer is repaying a loan; collateral can pay the loan. |
| Collateral already held counts | A new loan's collateral can use money free in the customer's collateral and, on a top-up, the collateral of the loan it replaces; only the difference is collected. |
| Backdating | Only roles with *Backdate transactions* (branch managers, administrators) can record anything dated more than three days in the past. |
| Second approver | Reversing a repayment, group payment, previous-system payment or collateral payment, restructuring a loan and writing one off wait for a second person who may do the same (Operations settings → Approvals; on by default). The one who asked can't approve it. |
| Terms accepted before payout | A loan is paid out only once the key facts statement and loan agreement have been issued for its current terms (kept exactly as issued) and the customer's acceptance is recorded, with the witness (Compliance settings). |
| Related parties | Loans to directors, shareholders, staff and people close to them are approved by head office only (Compliance settings), never by the insider they are linked to, and are listed in the related-party exposure report. |
| Complaints and requests | Every complaint, credit bureau dispute, data protection request and data breach is logged as a case with a deadline (Compliance settings) and resolved with the outcome told to the customer. |
| Asking to reverse | Staff who take payments (loan officers, cashiers, collections officers) ask to reverse a payment, with the reason; a branch manager or administrator approves it, even with Second approver off. |
| Nothing is deleted | Repayments, collateral payments, entries, vouchers, bills and group payments are reversed with a reason; the original stays on record. Every action is in the audit log. |
| Closed periods | Nothing can be posted into a closed accounting period; automatic postings move to the next open day with a note. |
| Product terms are frozen | A loan keeps the rate, charges, penalties and collateral % it was applied for, even if the product changes later. |
| Due dates | Instalments falling on weekends or holidays move to the next (or previous) working day, as set in Calendar & holidays. |
| Equal instalments | Flat loans split the total evenly: every instalment the same, odd pesewas on the last. |
| Payments go oldest first | A repayment pays the oldest unpaid instalment first, in the product's allocation order (penalty, charges, interest, principal). |
| Your own password | A password set by an administrator must be replaced at the next sign-in; nothing else works until it is. Five wrong tries lock the account for 15 minutes. |
| Two-step sign-in | Roles ticked in Compliance settings must confirm every sign-in with an authenticator code. |
| Location for field staff | Roles marked *Location required* (Loan officer by default) cannot change anything without sharing a recent device location. |
| Roles decide access | Each person can do exactly what their role allows, within their reach. Changes apply at the next sign-in and are logged. |
| Reminders are checked first | Reminders, arrears notices and promise reminders wait for review on Messages (unless switched off); receipts and payout notices go at once. |
| Broadcasts | Only with *Broadcast text messages*; never to blacklisted or opted-out customers; each number once; a branch manager reaches only their branch. |
| Holiday greetings | Sent once per holiday at 08:00, only when switched on, never to opted-out or blacklisted customers. |
| Correcting a booked loan | Only with *Correct disbursement dates* (administrators by default), with a preview, a reason and an audit record; the books are adjusted to match. |
| Facilities | Start only when approved by someone other than the capturer; rates from the product's term or agreed with a reason within the product's ceiling; early closing at the lower rate; maturity changes approved before the maturity date. |
| Withholding tax | Taken from funders' interest (unless exempt) and from supplier payments above the threshold. |
