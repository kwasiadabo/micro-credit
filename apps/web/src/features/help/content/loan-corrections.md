---
title: Correct a loan
section: Lending
order: 6
who: Administrators (the Correct disbursement dates responsibility)
summary: Fixing a loan booked with the wrong amount, rate, term, dates or charges; entering a loan late; editing single instalments.
perms: loans.correct
---

## When to use it

Use **Correct loan** (loan page) when a paid-out loan was booked wrongly: the principal, interest rate, how the rate is charged, the interest method, its charges, the number of instalments, the frequency, the application, disbursement or first payment date — or, on an imported loan, what was repaid before the import.

It is **not** for a wrong customer, product or branch: settle the loan and book it again. A wrong payment is [reversed](help:loan-actions#reverse-a-repayment) and posted again.

## Correct loan, step by step

1. Loan page → **Correct loan**.
2. Change only what is wrong. Under each box the booked value is shown.

| Field | Notes |
|---|---|
| Principal (GH₵) | The amount really lent. |
| Interest rate (%) | |
| Rate is charged | A year, a month, per instalment, or for the whole loan. |
| Interest method | Flat; reducing balance (equal instalments); reducing balance (equal principal). |
| Number of instalments / Repayment frequency | |
| Application date / Disbursement date / First payment date | A loan can't be paid out before it was applied for. First payment blank = from the product's grace period. |
| Charges on this loan | Untick a charge that shouldn't be there, or change its amount (this loan only). |
| Repaid before the import (GH₵) | Imported loans only. |
| Recalculate | Re-applies payments and penalties without changing terms. |

3. Click **Preview**: the loan now and after — principal, each instalment, interest, total to repay, amount paid out, dates, penalties, days late, arrears. Nothing is saved yet.
4. If the amount paid out changes, an amber note says how much more or less the books will show paid out, and from where. Save only if that is what really happened. (On an imported loan the difference goes to opening balance equity, not cash.)
5. Give the **Reason** (at least 10 characters) → **Save correction**.

The loan keeps its number, payments and receipts. The schedule is rebuilt; payments already received are applied again in date order; penalties, days late and arrears are worked out again; the loan account and general ledger are adjusted. Every before-and-after figure is in the audit log.

> [!tip]
> Instalments not what you expected? "28% for 16 weeks" meaning 28% once (GH₵5,000 → GH₵1,400 interest, GH₵400 a week) needs **Flat** and **Per loan**. At 28% *a year* the same loan gives GH₵339.34 a week; at 28% *a month* GH₵634.69. If interest is right but instalments are still higher (e.g. GH₵427.08 instead of GH₵400), a charge is added: untick it under Charges on this loan.

## A loan entered late

The loan was really paid out earlier than recorded:

1. **Correct loan**: set the real **Application date** and **Disbursement date**. Preview, save. The loan now looks behind, with penalties.
2. **Post repayment** for each payment since then with its real date (switch off *Send text messages* in Operations settings first if customers shouldn't be texted for old payments, then switch it back).
3. **Correct loan** again → tick **Recalculate** → preview → save. Payments are applied in date order and penalties worked out as they should have been.

## Edit instalments

Loan page → **Schedule** tab → **Edit instalments**. For when one instalment is wrong rather than the terms: a due date, an amount, one entered twice, or one missing.

1. Change the **due date**, **principal**, **interest** or **charges** of any instalment; **Remove** one that shouldn't be there (**Keep** brings it back); **Add instalment**. *Paid now* shows what each has received.
2. The principal must still add up to the loan's principal; a red note shows the difference — move it, or click **Put the difference on the last instalment**. Due dates must stay in order and after the payout date.
3. **Preview**, give the **Reason** → **Save instalments**. Payments are applied again, penalties worked out afresh, and interest or charge differences go to the loan account. The amount paid out doesn't change.

A later Correct loan that changes the terms builds the instalments from the terms again; **Recalculate** keeps your edited ones.

## When it isn't possible

- The payments received are more than the corrected loan (reverse or refund first).
- The loan was paid into collateral that no longer hold the difference.
- A date in the future, or in a closed accounting period.
- Group members' loans, or closed loans.
