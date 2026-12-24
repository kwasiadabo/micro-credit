---
title: Approvals & disbursement
section: Lending
order: 8
routes: /approvals
who: Branch managers and administrators approve; cashiers disburse
summary: Applications to decide, approved loans to pay out, group loans, waivers, and reversals, restructures and write-offs to approve.
perms: loans.approve, loans.disburse
---

## The page

One tab per list, within your reach, each with the number waiting:

- **Awaiting approval** — individual applications.
- **Group loans awaiting approval**.
- **Approved — awaiting disbursement** — individual loans.
- **Group loans awaiting disbursement** — shown when there are any.
- **Waivers** — penalties, interest or charges staff asked to waive; shown when there are any.
- **Reversals & write-offs** — reversals, restructures and write-offs waiting for a second person.

The tab you are on is kept when you open a loan and come back.

Each row shows the loan, customer, product, terms, when applied, who captured it, and the **Fee & collateral** status (paid, or the amount still to pay).

The **Awaiting approval** and **Approved — awaiting disbursement** tabs each have a search box: type a loan number, the customer's name, customer number or phone. A line shows how many of the waiting loans match. The count in the heading is always the full number waiting. Long lists go over pages (25 a page).

## Approving a loan

1. Open the loan. Check:
   - **Assessment** tab: credit score (out of 100, grade A–D) and the reason for each point; affordability against the debt-to-income limit; the latest credit bureau check.
   - **Security** tab: cash collateral held, items, coverage, and what the guarantor already stands behind.
   - The customer's identity is verified and there is no open name match.
2. Click **Approve** (add notes if you like).

**Approve** stays greyed out when:

- the registration fee or collateral hasn't been recorded;
- the customer's KYC isn't **Verified** (for a group loan, any member's) — an amber note names who; or
- you captured the loan yourself.

A **related party**'s loan (a director, shareholder or staff member, or someone close to one) is approved by head office only, and never by the insider they are linked to.

The system also asks first:

- **Over the debt-to-income limit** → a written reason.
- **Credit bureau check required** (from the amount set in Compliance settings) and none in the last 90 days → record one first.
- **Credit score below the lowest grade** set in Compliance settings → a written reason.
- **Not recommended** by the loan officer → a written reason. With *recommendation needed* on in Compliance settings, a loan without one can't be approved: the officer gives it on the loan's **Assessment** tab.
- **Over the single-borrower limit** (Compliance settings): what the customer would owe in principal, counting this loan, is more than one customer may owe → refused; reduce the amount or settle another loan first.

### Approval limits

Your role's limit (Operations settings) is the largest loan you approve alone — GH₵10,000 for branch managers by default (administrators and the managing director have none). Above it the loan waits for head office. From the **credit committee** amount (GH₵50,000 by default) two different people must approve: the first approval is recorded and the loan waits for the second. Operations settings can also set lower **ceilings by product and by branch** for approvers outside head office.

If **whoever approved a loan may not also pay it out** is on (Operations settings), a different person disburses it.

## Rejecting

**Reject** → reason. The fee is kept; any collateral is released to free collateral; a top-up gives collateral it took over back to the old loan.

## Disbursing

*Cashiers, branch managers, administrators.* On an approved loan click **Disburse**: see [Loan actions → Disburse](help:loan-actions#disburse). Group loans: **Disburse to members** pays every member the same day.

## Waivers

Each waiver shows what is waived (**Waive**: penalties, interest or charges), the **Amount**, the **Reason** and who **Asked by**. Approve or reject; you can't decide your own.

## Reversals, restructures and write-offs

While **Second approver** is on (Operations settings → Approvals, on by default), these are not done at once but **sent for approval**:

- reversing a repayment, a group payment, a previous-system payment or a collateral payment;
- restructuring a loan;
- writing a loan off.

The button reads **Ask to reverse**, **Ask to restructure** or **Ask to write off**.

**Staff who take payments ask too.** Loan officers, cashiers and collections officers can't reverse a payment, but they can **Ask to reverse** one in their reach (a repayment, group payment, previous-system payment or collateral payment), with the reason. This always waits for a branch manager or administrator, even with Second approver off. They see their request on the loan page and can withdraw it; they can't approve their own or anyone else's. The request shows in an amber box on the loan (or group loan) page and on this tab: what, the amount, the reason and who asked. Only one request at a time for the same thing.

- **Approve** — someone else who may do the same thing (the same permission, within reach; for reversals, someone who may reverse payments) approves it; it is done at once, in the approver's name, exactly as asked. If the loan changed meanwhile so it can no longer be done (say the payment was already reversed), nothing happens and the request stays waiting: reject or withdraw it.
- **Reject** — with a reason; nothing changes.
- **Withdraw** — the person who asked takes it back.

Filter the tab by **Waiting**, **Approved**, **Rejected** or **Withdrawn**. Every step is in the audit log.
