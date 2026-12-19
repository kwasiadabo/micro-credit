---
title: Field app (offline)
section: Cash & collections
order: 3
routes: /field
who: Loan officers and anyone who collects (Post repayments)
summary: Collecting payments and recording visits on a phone, with or without signal.
perms: repayments.post
---

> [!note]
> The Field app is **off until an administrator switches it on** (Operations settings → *Daily accounts & Field app* → **Make the Field app available**). While it is off, *Field app (offline)* is not in the menu and the page says so; anything already recorded on your phone can still be sent with **Send**, so take payments at the branch or through Collections.

## How it works

The Field app keeps your collection list on the phone, so you can record payments and visits where there is no signal. Everything you record is **saved on the phone first** and sent to the office when there is signal — each item exactly once.

## Before you go out

1. Open **Field app (offline)** while you have signal. Your collection list downloads: each customer with what is due, phone and location.
2. With signal, the list is fetched afresh every time you open the Field app and whenever the phone comes back online. Customers and loans removed at the office drop off. **Refresh list** downloads it again at any time.
3. The list belongs to the officer who downloaded it: another person signing in on the same phone doesn't see it.
4. If your company stops officers collecting while an old day is not accounted for ([Daily accounts](help:daily-accounts#missed-days)), the list won't download. The app says *Your collections of (date) have not been accounted for* — hand that day's money to your branch manager, who takes the account, then tap **Refresh list**. Payments you already recorded on the phone still send. Your Dashboard shows the same warning, and any day still open, before it comes to that.

> [!tip]
> On a phone, add SikaDesk to the home screen (browser menu → *Add to Home screen*) so the Field app opens like an app.

## Recording

Search by name, loan, phone or place; tap a customer.

- **Payment**: **Amount (GH₵)**, **Method** (**Cash** or **Mobile money**), notes → **Save on this phone**.
- **Visit** or **Call**: **Contact** type, **Outcome**, a **Promised date** and **Promised amount** if they promise to pay, **Notes** → **Save on this phone**.

The location is recorded if you allow it.

## Collateral money

The Field app takes **loan repayments only**. Cash collateral is not recorded here, and never as a loan repayment: the company holds it as security for the customer's loan, not as savings (the Bank of Ghana does not let a micro-credit company take deposits).

- **Collateral for a new loan** is paid at the branch with the registration fee: the cashier records it with the application and gives a receipt (UP…) ([Fees and collateral](help:fees-and-collateral)).
- **Collateral for a loan already running**, or more collateral the customer wants to pay in, is also recorded at the branch, by the cashier or branch manager, on the customer's collateral account ([Collateral on a running loan](help:fees-and-collateral#collateral-on-an-approved-or-running-loan)).
- If a customer gives you collateral money in the field, bring it to the branch the same day with the customer's name and what it is for. Hand it over **apart from your collections**: it is not in your collection records, so mixing it in looks like an **overage**.

If a customer asks about their collateral, tell them:

- It is **security for their loan**, not savings or a deposit, so don't call it that or promise interest.
- It stays **locked while they repay**, and can be used to clear the loan if they fall behind.
- It is **refunded at the branch** once they have no loan left to repay.

A customer who wants collateral back can't get it in the field. Refunds are done at the branch, and only once the customer has no loan they are still repaying ([Collateral and fixed deposits](help:savings#paying-in-and-refunds)).

## Sending

**Recorded on this phone** lists what is waiting. When the signal returns they are sent automatically; each shows when it has been sent. Receipts are issued at the office for each payment (find them under [Receipts](help:receipts)), and the customer is texted then.

### When the office refuses a payment

- **The same amount on the same loan again**: saving it on the phone asks first; choose **Record it as well** only if it is a separate payment. If the office already has the same payment (for example taken at the counter), the item shows **Not saved** with **Don't record it** and **Record it as well**.
- **Before the loan's first due date**: no payment is taken until the first instalment is due. The item shows **Not saved**; tap **Remove** to take it off the phone.
- **The loan is no longer in the system** (removed at the office, for example after the data was cleared): the item shows that message. Check with the office, then tap **Remove**.
- **Anything else not saved** is tried again when you send. If it can't be fixed, **Remove** takes it off the phone after a warning. For a payment, hand the cash in so it's recorded at the office.

Refused items are not sent again on their own.

## End of the day

1. Get to signal and check **Recorded on this phone**: every payment must show as sent. A payment still on the phone is not in the office's records, so the money you hand over will look like an **overage**; a payment you took but never recorded looks the same way.
2. Hand over the day's money to your branch manager, keeping **cash** and **mobile money** apart. Each method is checked on its own: less cash than recorded is a **shortage** even if more MoMo makes up the total.
3. A shortage stays against your name until you pay it back or it is taken from your pay ([Shortages](help:daily-accounts#shortages)).

> [!tip]
> Customers are told in their texts to expect a text receipt for every payment, and to call the branch if none comes. The receipt is sent only when the payment reaches the office, so send what is on the phone as soon as you have signal.

> [!warning]
> Don't clear the browser's data or uninstall it before everything is sent — items still on the phone would be lost.
