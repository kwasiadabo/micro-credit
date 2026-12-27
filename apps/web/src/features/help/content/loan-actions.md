---
title: Loan actions
section: Lending
order: 5
who: Depends on the action (see each)
summary: Approve, disburse, post and reverse repayments, settle early, waive, restructure, top up, write off, recoveries, MoMo requests and payouts, apply collateral.
perms: reports.view
---

Actions appear as buttons at the top of the [loan page](help:loan-page), only when your role may use them and the loan's status allows.

## Approve or reject

*Branch managers and administrators, within their approval limit; never the person who captured the loan.* See [Approvals & disbursement](help:approvals).

## Disburse

*Cashiers, branch managers, administrators.* Choose the **Method** (cheque, cash, mobile money, bank transfer, or into the customer's collateral), the **Disbursement date** (today unless backdated), optionally **Override first payment**. For a cheque or transfer: **Paid from (company bank account)**, **Cheque number**, **Cheque date**, **Payee name**. Confirm: the schedule is generated, the books are posted, and the customer is texted. Product charges set as *upfront deducted* (such as a processing fee) are taken from the amount paid out.

**Paying with more than one cheque.** Click **Add another cheque** for each extra cheque. Every cheque then has its own **Number**, **Date** (it can be post-dated), **Amount** and **Drawn on** account (leave it as *Same as Paid from*, or pick another company account). A line under the cheques shows the total against the amount to pay and how much is short or too much; **Disburse** is greyed out until they match exactly. Each cheque goes into the [Cheque register](help:cheques) on its own and is booked against its own bank account.

## Post repayment

*Cashiers, loan officers, branch managers, administrators.*

1. **Amount (GH₵)** — tap **Arrears** or **Full settlement** to fill it in, or type it.
2. **Method**: cash, mobile money, bank transfer, cheque, or the customer's collateral.
3. **Payment date** (today; more than three days back needs *Backdate transactions*).
4. **Reference** (MoMo transaction ID, slip number) and **Notes**.
5. **Post repayment**.

More than the balance? Tick **hold the extra for them** (shown when the amount is above the balance): the loan is settled and the rest waits under [Overpayments](help:overpayments) to be refunded or moved to collateral.

It goes to the **oldest instalment first**, in the product's allocation order (penalty, charges, interest, then principal by default). A receipt (RC…) is issued — the confirmation gives its number; find it under [Receipts](help:receipts). The customer is texted. Paying in full closes the loan and releases its collateral.

## Reverse a repayment

*Branch managers and administrators.* Repayments tab → **Reverse** → reason → **Reverse payment** (or **Ask to reverse**: while *Second approver* is on, someone else approves it on [Approvals](help:approvals#reversals-restructures-and-write-offs) before it is done). Staff who only take payments (loan officers, cashiers, collections officers) see **Ask to reverse**: they give the reason, and a branch manager or administrator approves it on [Approvals](help:approvals#reversals-restructures-and-write-offs), whether Second approver is on or off. The request shows in an amber box on the loan page until it is decided; the person who asked can **Withdraw** it. The whole process: [Reverse a payment taken in error](help:reversals).

The payment stays listed, struck through, with the reason, and the customer is texted that the receipt was cancelled as an error, with the new balance (*Payment reversal notices* under [Operations settings](help:operations-settings) → Text messages; the wording can be changed there). The remaining payments are applied again in date order, and arrears, penalties and the books follow. A top-up settlement can't be reversed this way.

**More than the balance was paid, and the extra was held for the customer?** The extra ([overpayment](help:overpayments)) is reversed with the payment: the reverse box says so. If the extra was already refunded or moved to collateral, the payment can't be reversed on its own; the box says that too.

## Settle early

*Loan officers, branch managers, administrators (Restructure, top-up, settle).* Shows what clears the loan today: principal, interest and charges due so far, plus the rest less the **rebate on interest and charges not yet due** (set in Operations settings; 100% means no future interest). Choose the method, date and reference to record it; the loan closes.

## Waive

*Ask: anyone with Restructure, top-up, settle. Approve: branch managers and administrators (Approve waivers), never your own.* Choose **Penalties**, **Interest** or **Charges**, the **Amount** and a **Reason** → **Send for approval**. It waits on [Approvals](help:approvals). When approved, penalties come off the oldest instalments; interest and charges off the last ones.

## Restructure

A new loan for the balance on new terms: choose **Instalments**, **Frequency** and **First payment (optional)**, give a reason → **Restructure** (**Ask to restructure** while *Second approver* is on: it is done when someone else approves it). The old loan becomes *Restructured*; arrears are carried to the new one as a charge; any cash collateral stays locked against the new loan.

## Top up

Opens a [new loan application](help:new-loan) marked as a top-up of this loan. On payout it first settles this loan (after the early-settlement rebate) and the customer receives the rest. Collateral held on the old loan can count towards the new one. Only one top-up application at a time.

## Write off

*Branch managers and administrators.* Give a reason → **Write off** (**Ask to write off** while *Second approver* is on: it is done when someone else approves it). Any cash collateral still held is **applied to the loan first**; the rest of the principal is written off against the allowance for loan losses. The loan shows *Written off*.

## Record recovery

On a written-off loan: money collected afterwards — **Amount**, **Method**, **Date**, **Reference** → **Record recovery**. It is income (recoveries) and shows on the loan. A manager can reverse it.

## Follow-up

Log a call, visit or promise. See [Arrears follow-up](help:follow-up).

## MoMo request

Sends a payment prompt to the customer's **MTN mobile money number**: they approve it on their phone and the repayment posts by itself. **Check status** refreshes it. The history shows each request and any error.

It can be sent on any day once the loan is paid out, also before the first due date. A payment MTN has already confirmed is always posted.

## Pay out by MoMo

Pays an approved loan out to the customer's MTN mobile money number — check the number with the customer first. The request's progress shows in the loan's MoMo history; **Check status** refreshes it.

## Apply collateral

*Branch managers and administrators (Write off loans).* On a running loan with cash collateral held: the amount to apply (up to what is held) → **Apply to loan**. It posts as a repayment by method *Collateral*, from the locked collateral.

## Correct loan and edit instalments

*Administrators by default.* See [Correct a loan](help:loan-corrections).
