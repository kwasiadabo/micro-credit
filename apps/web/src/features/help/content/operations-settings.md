---
title: Operations settings
section: Administration
order: 11
routes: /admin/operations
who: Administrators (Operations settings)
summary: Text messages and reminders, holiday greetings, loan approval limits per role, early settlement rebate and officer commission.
perms: ops.settings
---

Customer messages, loan approval limits, early settlement and officer commission. **Save** the page to keep changes.

## Text messages

- **Send text messages** — switch all customer texts on or off (e.g. off while entering old payments, so customers aren't texted for them).
- **Check reminders and arrears notices before they are sent** — on by default: they wait on [Messages](help:messages) for review each morning.
- **Remind this many days before a payment is due**.
- **Arrears notices on these days late** — e.g. 1, 7, 14, 30.
- The wording of each message (receipts, payout notices, reminders, arrears notices, promise reminders) with placeholders such as {name}, {loanNo}, {amount}, {instalment}, {dueDate}, {balance}, {arrears}, {days}, {receiptNo} and {company}, filled in for each customer.
- Texts are sent through the SMS provider under the company's sender name.

### Holiday greetings

**Send holiday greetings**, the **Greeting** for holidays without their own message (e.g. *Happy {holiday}, {name}! Thank you for being with us. {company}*), **Greet staff too**. The panel shows the next holiday and the exact message; **Send today's greeting now** sends it straight away on the day (still only once). Each holiday's own message is set in [Calendar & holidays](help:calendar).

## Approval limits

The largest loan (or group loan total) each role may approve alone; blank = no limit. Every role that may approve loans is listed — one without a limit can't approve until one is entered. Branch manager GH₵10,000 by default.

**Credit committee from (GH₵)** — loans at or above it need **two different approvers** (GH₵50,000 by default).

## Settlement & commission

- **Rebate on interest and charges not yet due (%)** — for early settlement and top-ups. 100 = the customer pays no interest for the remaining term.
- **Officer commission**: **% of income collected** (interest, charges and penalties collected on the officer's loans in the month), paid in **full while PAR30 ≤ %**, **none from PAR30 %**, falling in a straight line between. See [Staff performance](help:performance).
