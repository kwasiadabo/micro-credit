---
title: Facilities
section: Funding
order: 3
routes: /investments, /investments/:id
who: Cashiers and branch managers capture; managers and administrators approve; everyone with facilities views
summary: Capturing a facility, agreed rates, approving or rejecting, the payment schedule, maturity and rollover, changing what happens at maturity, and closing early.
perms: investments.view
---

## The Facilities page

Tiles: **Funds held**, **Awaiting approval**, **Early closings / changes asked**, **Payouts due** (click to go there). Tabs: **Running**, **Awaiting approval**, **Early closing asked**, **Instruction changes**, **Awaiting payout**, **Closed**, **All**. Search by facility number, funder name or phone.

Columns: **Facility** (IV…), **Funder** and product, **Amount**, **Rate**, **Term** and how interest is paid, **Matures**, **Earned to date**, **Status**.

## Capturing a facility

Funder's page → **New facility** (or **New facility** here and find the funder).

| Field | Notes |
|---|---|
| Product * | Active products. |
| Term * | Each term shows its rate. |
| Amount (GH₵) * | Within the product's range. |
| Rate (% a year) * | Fills in with the product's rate for the term. Change it only if a **different rate was agreed** with the funder. |
| Why this rate was agreed * | Appears when the rate differs; e.g. *large amount, long-standing funder, approved by the MD*. Can't exceed the product's highest agreed rate. |
| Interest paid * | As the product allows: at maturity, monthly, quarterly. |
| At maturity | **Pay out principal and interest**; **Roll over the principal, pay the interest**; **Roll over principal and interest**. |
| Money received by * | Cash, mobile money, bank transfer, cheque (with the bank account it went into). |
| Reference, Date received | Interest runs from the date received. More than 3 days back needs *Backdate transactions*. |
| Notes | |

The blue box shows the rate, the maturity date, the interest, the tax withheld, what the funder receives and over how many payments (and the first), plus what happens if closed early. Check it with the funder, then **Capture**. A receipt (IR…) is issued; the facility shows **Awaiting approval** — it hasn't started.

## Approving or rejecting

*Branch managers and administrators, never the person who captured it.* Open it from **Awaiting approval**. The amber box shows who captured it and, if a rate was agreed, *Agreed rate … instead of the standard …* with the reason. Check the money arrived (cash count, bank or MoMo statement).

- **Approve**: it is **Running**; the **Payments** table lists every payment (due date, interest, tax, principal, what the funder receives); the funder is texted. Print the **Certificate**, sign it, have the funder sign.
- **Reject** with a reason: the money is handed back the way it came in.

## The facility's page

- **The facility**: amount, rate (*agreed; standard …%* if negotiated), term, start, matures, interest paid, expected interest, earned to date, withholding tax, at maturity, early-closing rate, money received, closed.
- **Paid so far**: interest (gross), tax withheld, paid to funder, how they're paid.
- **Payments**: each with **Due**, **Payment** (interest, maturity, early closing), **Interest**, **Tax**, **Principal**, **To funder**, **Status** (Scheduled, Due, Overdue, Paid, Rolled over, Cancelled). **Pay** on a due one; the advice number on a paid one prints its advice.
- **Certificate** and **Receipt** buttons.

## Maturity

Automatic, overnight (and whenever Payouts due is opened). Seven days before, the funder is texted what will happen.

| Instruction | On the maturity date |
|---|---|
| Pay out | **Awaiting payout**; principal and last interest on [Payouts due](help:investment-payouts). |
| Roll over the principal | A new facility (new number) starts that day for the same amount, term and payout option, at the product's current rate — or the **same agreed rate** if one was agreed. The last interest goes to Payouts due. |
| Roll over principal and interest | The new facility is the principal plus the last interest after tax; nothing is paid out. |

If the term is no longer offered, it's paid out instead and the notes say why. Each facility links to the one it rolled into, and back.

## Changing what happens at maturity

When the funder asks: **Change at maturity** → the new instruction and how they asked → **Ask for approval** (*Change asked*). A manager or administrator who didn't ask: **Decide** → **Approve** or **Decline** (Instruction changes tab). Must be approved **before the maturity date**; a change still waiting then lapses. On approval the funder is texted. While a change waits, the facility can't be closed early.

## Closing early

**Close early** → choose the closing date and reason; the box shows:

- interest for the days held at the **early-closing rate** (or the agreed rate if lower) instead of the full rate;
- less interest already credited (paid, or due and unpaid);
- the adjustment (negative if more was credited than is earned — taken off the principal), the tax on it, the principal, any unpaid interest due, and **what the funder receives**.

**Ask for approval** (*Early closing asked*). A different manager or administrator → **Decide** → **Approve** (figures are worked out again; future payments are cancelled; the payout goes to Payouts due) or **Decline** (it runs on).

## In the books

- Money received: cash, bank or MoMo up; **Borrowings from funders** up. Rejected: the reverse.
- A payment falling due: **Interest to funders** (gross), **Withholding tax payable** (tax), **Interest payable to funders** (the rest).
- Paying it: clears the payable (and borrowings from funders for any principal) against cash, bank or MoMo.
- The month-end control check confirms borrowings from funders and interest payable agree with the records.
