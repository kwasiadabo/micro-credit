---
title: Daily accounts
section: Cash & collections
order: 8
routes: /collections/accounts
who: Branch managers, accountants, administrators (Take officers' daily accounts)
summary: Loan officers account for the day's collections; the money handed over is checked against what was recorded. Missed days, the evening text, the block on collecting, and the shortage and overage registers.
perms: collections.account
---

## What it is for

At the end of the day each loan officer brings the money they collected. You enter what they hand over, and SikaDesk compares it with what was recorded. Branch managers see their branch's officers; accountants and administrators see every branch.

[Today's collections](help:todays-collections) shows through the day what each officer has collected so far, before they account.

## Taking an account

1. Open **Daily accounts** and choose the **Day** (today by default). To see one person only, choose the **Loan officer**.
2. On the officer's row, choose **Take account**.
3. Count the money and enter it under **Handed over**: **Cash**, **Mobile money**, **Bank transfer**, **Cheque**. For mobile money and transfers, check the company's statement or the transaction IDs.
4. The **Difference** shows at once for each method.
5. If anything differs, explain it in **Notes** (required).
6. **Save account**.

You can't take your own account.

## What counts as recorded

Loan repayments, recoveries on written-off loans, and collateral payments that the officer entered, dated that day. Reversed receipts are left out. So are repayments from free collateral, locked collateral or a top-up, because no money changes hands.

**Entered by office staff** lists payments on the officer's customers that a cashier or manager entered. Tick the ones the officer collected, and they are added to what the officer must account for. Leave the ones customers paid at the office.

## Status

| Status | Meaning |
|---|---|
| Yet to account | Receipts are recorded but no account has been taken. |
| Agrees | Every method matches. |
| Short | Less was handed over than recorded. |
| Over | More was handed over than recorded: often a payment that was never entered. |
| Methods differ | The total matches but the methods don't, e.g. mobile money entered as cash. |
| Receipts changed since | A receipt was added, reversed or changed after the account was taken. Open it, check, and save again. |
| Nothing recorded | The officer has no receipts that day. |

## Finding a difference

Compare the receipt list in the account with the officer's own notes or receipt book, customer by customer. A payment that was never entered can be posted under [Loan repayment](help:loan-repayment); then open the account again.

## Missed days

The **Missed days** tab lists every day in the last 31 days (up to yesterday) on which a loan officer took money (repayments, deposits or susu by cash, mobile money, bank or cheque) and nobody took their account. Choose **Take account** on a row to take it now. The tab shows how many days, officers and how much money, and the oldest day.

The same warning shows on the [Dashboard](help:dashboard) for everyone who takes daily accounts, until every day is accounted for. A loan officer sees their own unaccounted days on their Dashboard.

### Evening text

At 18:00 (Ghana time; set in [Operations settings](help:operations-settings) → Daily accounts) the branch's managers get a text such as *Daily accounts, Adum: Not yet accounted today: Kofi Mensah GH¢850.00. Earlier days still open: 1 (Ama Owusu).* It goes to the people in the branch who take daily accounts, or to head office when nobody in the branch does, and only to those with a phone number on their user account. Nothing is sent when every officer has accounted.

### Stopping an officer from collecting

When **Stop loan officers collecting while an old day is not accounted for** is on (Operations settings → Daily accounts), a loan officer with a day older than the days allowed that is not accounted for can't take a payment, record a group payment, deposit, susu contribution or download a collection sheet. They see *Your collections of 2nd Nov. 26 have not been accounted for. Hand them over to your branch manager…*. Taking the account lifts the stop at once.

- With **1** day allowed, Monday's collections must be accounted for by the end of Tuesday.
- Payments already taken on the [field app](help:field-app) offline still sync, so no record is lost.
- Office staff (cashiers, managers) are never stopped.
- Only days from when the setting was switched on count.

## Shortages

When an account is saved with less handed over than recorded, the shortfall goes on the **Shortages** register as money the officer owes. Cash counts on its own: if the cash handed over is less than the cash recorded, that cash shortfall is a shortage even when the total agrees because more mobile money or bank was shown (e.g. GH¢30 cash short and GH¢30 mobile money over is a GH¢30 shortage and a GH¢30 overage). Usually that means a receipt was entered with the wrong method: reverse it, enter it again with the right method, and take the account again; both clear. Correcting the account corrects the shortage; an account corrected to agree cancels it.

The **Shortages** tab shows the total owed by officers, then **By loan officer**: short days, total short, paid back, written off and still owed. Choosing an officer lists their shortages. **Open** a shortage to deal with it:

- **Record money paid back**: the amount, cash, mobile money or bank transfer, date and reference. Booked: Dr branch cash (or MoMo or bank), Cr *Cash shortages and overages* (5110). This reverses the loss the [Cash count](help:cash-count) booked.
- **Take it from the officer's pay**: tick it only with the officer's written agreement. The next [Payroll](help:payroll) deducts what is owed as *Collection shortage*, never more than leaves the net pay at zero; the rest waits for the following month. While the payroll is a draft the shortage shows *In draft payroll* and can't be changed; approving the payroll clears it; discarding the payroll makes it owed again. The officer's user account must be linked to their employee record.
- **Write off** what is owed, with a reason (e.g. a robbery with a police report). Nothing is posted: the loss stays in Cash shortages and overages.

An account can't be corrected to a smaller shortage than has already been paid back or written off. Nobody can deal with their own shortage. Every step is kept in the [Audit log](help:audit-log).

## Overages

More handed over than recorded goes on the **Overages** register. It is almost always a payment that was never entered, so the customer's loan still shows it unpaid (and they may get arrears texts or penalties for money they paid). An overage never makes up for a shortage on another day: netting them hides money that goes missing.

The **Overages** tab shows what is unresolved, **By loan officer** (days over, refunded, kept, unresolved) and each overage. **Open** one to resolve it:

- **Accounted for** (the usual way): find the customer, ask the officer, check customers who called about a missing receipt and those due that day. Post the payment under [Loan repayment](help:loan-repayment) with that day's date, then take that day's account again. The overage clears by itself.
- **Refund it** to whoever paid it: amount, method, date and who it was paid to. Booked: Dr *Cash shortages and overages* (5110), Cr branch cash (or MoMo or bank).
- **Keep it as income**: only when nobody can be found. Give the reason and **Ask to keep it**; someone else who takes daily accounts must **Approve** (or **Reject**). Nothing is posted: the [Cash count](help:cash-count) already took the extra to Cash shortages and overages.

While a request to keep it is waiting, the account can't be corrected. An account can't be corrected to a smaller overage than has already been refunded or kept. An officer who is often over is a warning sign too: money may be held back and entered late.

## Past accounts

The **Past accounts** tab lists every account taken. Filter by officer and dates, or show only those **With a difference** to see who is often short. Taking or correcting an account is kept in the [Audit log](help:audit-log).

> [!note]
> Daily accounts post nothing to the books. Receipts already put the money in the branch's accounts. A shortage shows as a loss in the branch's [Cash count](help:cash-count); money the officer pays back reverses it.

> [!tip]
> Customers are the last check. Payout notices end with *Always get a text receipt when you pay. No receipt? Call {branch phone}.* A customer who paid an officer and got no receipt calls the branch: look the payment up, and if it was never entered, ask the officer. Set the branch phone under [Branches](help:branches).
