---
title: Operations settings
section: Administration
order: 11
routes: /admin/operations
who: Administrators (Operations settings)
summary: Text messages and reminders, holiday greetings, the receipt check, loan approval limits per role, daily accounts controls, early settlement rebate and officer commission.
perms: ops.settings
---

Customer messages, loan approval limits, daily accounts, early settlement and officer commission. **Save** the page to keep changes.

## Text messages

- **Send text messages** — switch all customer texts on or off (e.g. off while entering old payments, so customers aren't texted for them).
- **Texts the company subscribes to** — tick the kinds of text customers get: payment receipts, payment reversal notices, payout notices, payment due reminders, arrears notices, promise reminders, messages written by staff and broadcasts. An unticked kind is not sent to anyone (reminders and notices aren't even prepared; others are listed on [Messages](help:messages) as *Skipped* with the reason). Holiday greetings have their own switch below. A single customer can also say no to texts on [their page](help:customer-page).
- **Check reminders and arrears notices before they are sent** — on by default: they wait on [Messages](help:messages) for review each morning.
- **Morning review text to head office** — on by default. At 07:00, head-office staff who can see the [Audit log](help:audit-log) (administrators and auditors as installed) get one text about the day before: payments reversed and their total, reversals waiting for approval, and how many [Suspicious activity](help:audit-log) findings to look at first or worth checking. Nothing is sent on a quiet day. It goes to the phone number on their user account.
- **Sender ID** — the name customers see as the sender, e.g. *ACME-Loans*. It must be exactly the name the SMS provider approved for the company: 3 to 11 letters, digits, spaces, dashes, dots or &, matching the approved name character for character. A name the provider hasn't approved is still accepted when sent, but the networks drop the messages (they show as *Not delivered* on [Messages](help:messages)). Leave it empty to use the server's default. The **SMS check** on Messages shows which sender ID is in use.
- **Remind this many days before a payment is due**.
- **Arrears notices on these days late** — e.g. 1, 7, 14, 30.
- **Quiet hours** — on by default, 20:00 to 07:00 (Ghana time): reminders, arrears notices, promise reminders and broadcasts wait and go out when the quiet hours end. Receipts and payout notices always go at once.
- The wording of each message (receipts, payment reversed, payout notices, reminders, arrears notices, promise reminders) with placeholders such as {name}, {loanNo}, {amount}, {instalment}, {dueDate}, {balance}, {arrears}, {days}, {receiptNo}, {company} and {phone} (the customer's branch phone, else the company phone), filled in for each customer.
- Texts are sent through the SMS provider under the sender ID above.

### Receipt check

A line added to the end of chosen texts so customers know to expect a text receipt for every payment: *Always get a text receipt when you pay. No receipt? Call {phone}.* A customer who paid a loan officer and got no receipt calls the branch, which catches money that was never entered. Tick where it goes: **On payout notices** (on by default) and **On payment due reminders** (off by default, because it can make a reminder two SMS parts). {phone} is the branch phone (set in [Branches](help:branches)), else the company phone; with neither, the line is left off.

### Holiday greetings

**Send holiday greetings**, the **Greeting** for holidays without their own message (e.g. *Happy {holiday}, {name}! Thank you for being with us. {company}*), **Greet staff too**. The panel shows the next holiday and the exact message; **Send today's greeting now** sends it straight away on the day (still only once). Each holiday's own message is set in [Calendar & holidays](help:calendar).

### SMS check

When customers say they get no texts: type a mobile number (your own) under **Send a test text to** → **Send test**. One text goes straight to the SMS provider, and the box shows:

- whether the provider **accepted** it, with its exact reply — or why it was **not sent** (e.g. *insufficient credit*, *sender ID not approved*, *wrong username or password*, or that the server could not reach the provider at all);
- how the server is set up: provider, sender ID, whether login details are set (never the details themselves), and the number form used;
- the last message sent, the last 7 days' messages by status, and the latest problems with their reasons;
- a warning if **Send text messages** is switched off.

If the provider accepted the test but the phone never gets it, the problem is on the provider's side: give them the sender ID, the number and the time.

## Approval limits

The largest loan (or group loan total) each role may approve alone; blank = no limit. Every role that may approve loans is listed — one without a limit can't approve until one is entered. Branch manager GH₵10,000 by default; administrators and the managing director have no limit.

**Credit committee from (GH₵)** — loans at or above it need **two different approvers** (GH₵50,000 by default).

**Ceilings by product** and **Ceilings by branch** — lower limits for approvers outside head office. Above a product's ceiling, its loans go to head office; above a branch's ceiling, that branch's loans do, whatever the approver's role limit. Blank = only the role limit. Company-wide approvers (administrators) are held only to their role limit.

**Restructures by head office from (GH₵ principal left)** — a loan with this much principal left or more is restructured only by head office. Blank = anyone with the permission.

**Whoever approved a loan may not also pay it out** — off by default. When ticked, every approver of the loan (both, for a committee loan) is refused at **Disburse**; someone else pays it out.

**Second approver for reversals, restructures and write-offs** — on by default. Reversing a repayment, group payment, previous-system payment or collateral payment, restructuring a loan and writing one off are sent for approval instead of done at once; someone else who may do the same approves or rejects it on [Approvals → Reversals & write-offs](help:approvals#reversals-restructures-and-write-offs). Untick to let them be done at once.

## Daily accounts

- **Evening text to managers** and its **Time** (18:00 by default): the people who take [daily accounts](help:daily-accounts) in each branch get a text naming the loan officers who have not accounted for the day, and earlier days still open.
- **Stop loan officers collecting while an old day is not accounted for**, with the **Days allowed to account** (1 = by the end of the next day). Off by default. While on, a loan officer with an older day not accounted for can't take payments, deposits or susu or download a collection sheet; field app payments taken offline still sync. Only days from when it is switched on count; the page shows the date.

## Field app

- **Make the Field app available**: off by default. While off, *Field app (offline)* is hidden from the menu, phones can't download a collection list and nothing new can be recorded in it; payments and visits already recorded on a phone can still be sent, so no money collected is lost, and the list is removed from phones once they have signal. Switch it on when the company decides officers may collect in the field without signal. Only someone with Operations settings (an administrator unless roles are changed) can change it; every change is in the audit log.

## AI helpers

- **Make Ask SikaDesk available**: off by default. While off, *Ask SikaDesk* is hidden from the menu and the phone's bottom bar and no questions can be asked. On: staff whose role has the *Ask SikaDesk* responsibility (managers and administrators as installed) can ask about the business in plain English. See [Ask SikaDesk](help:ask-sikadesk).
- **Make Sikaba available**: off by default. While off, the *Sikaba* button in the top bar and *Ask Sikaba* at the bottom of the screen are hidden and no questions can be asked; Help & manual still has every answer. On: everyone signed in can ask Sikaba how to use SikaDesk. Past conversations stay under [Sikaba chat history](help:sikaba-history) either way. See [Sikaba](help:sikaba).
- Both use the company's AI allowance and need the Anthropic API key in the server settings. Only someone with Operations settings (an administrator unless roles are changed) can switch them; every change is in the audit log.

## Settlement & commission

- **Rebate on interest and charges not yet due (%)** — for early settlement and top-ups. 100 = the customer pays no interest for the remaining term.
- **Officer commission**: **% of income collected** (interest, charges and penalties collected on the officer's loans in the month), paid in **full while PAR30 ≤ %**, **none from PAR30 %**, falling in a straight line between. See [Staff performance](help:performance).
