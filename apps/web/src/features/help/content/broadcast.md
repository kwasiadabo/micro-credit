---
title: Broadcast SMS
section: Reports & messages
order: 4
routes: /broadcast
who: Branch managers (their branch) and administrators (Broadcast text messages)
summary: One text message to many customers and staff at once, or to one customer by their number, and the record of broadcasts sent.
perms: sms.broadcast
---

## Writing the message

- Up to 480 characters. Tap **{name}** to put in each person's first name and **{company}** for the company name. Example: *Dear {name}, our offices will be closed on Friday for the public holiday. We reopen on Monday. {company}*
- The counter shows how many SMS each message costs.
- Write **GHS** rather than GH¢: the ¢ sign, curly quotes and emojis cut each SMS from 160 to 70 characters, and the page warns you.

## Who gets it

Choose **A group** (below) or **One customer**.

**One customer**: type the customer's mobile number any way — *024 123 4567*, *0241234567* or *+233 24 123 4567*. Only Ghana mobile numbers (starting 02 or 05) are accepted. The page shows whose number it is (with **Open** to see the customer). The number must belong to a customer you can reach (managers: their branch). A customer who opted out of texts is shown but gets nothing.

**Customers** (tick to include):

- **Which customers**: all; with a running loan; in arrears; or without a running loan.
- **Customer status**: **Active only** or **Active and inactive**.
- **Branch** and **Loan officer** to narrow (managers: their branch only).
- Blacklisted customers and those who opted out of texts are **never** included.

**Staff** (tick to include): choose **Staff roles** (none chosen means everyone) and a branch. Only active staff with a phone number on their user account.

The count shows how many people, how many SMS in all, and who is left out (opted out, no valid number, or a number already on the list — each number gets it once).

## Sending

**Send to …** → read the confirmation → **Send now**. It **cannot be called back**. If the list changed meanwhile, you're asked to check again.

## Sent broadcasts

Each broadcast: **When**, **By**, **To** (who it went to; *one customer: 024…* for a single number), **People**, **Progress** (sent, sending, failed). **Messages** on a row lists every text in it. Holiday greetings appear here as sent by *System*.

Each broadcast is also in the [audit log](help:audit-log): who sent it, the message, how many people it went to, and every number with its status (open the entry, then **Show all**).

## Holiday greetings (automatic)

At 08:00 on every public holiday in [Calendar & holidays](help:calendar), every active customer gets a greeting, once per holiday. The default wording is set in [Operations settings → Text messages](help:operations-settings), e.g. *Happy {holiday}, {name}! Thank you for being with us. {company}*; each holiday can have its own message or none.
