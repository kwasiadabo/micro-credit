---
title: Messages
section: Reports & messages
order: 3
routes: /messages
who: Branch managers and administrators (Customer text messages)
summary: Every text message sent to customers and staff, reviewing reminders before they go, and their statuses.
perms: sms.manage
---

## What it lists

Every text: receipts, payment reversed notices, payout notices, payment reminders, arrears notices, promise reminders, funder messages, broadcasts, holiday greetings and the morning review sent to head office. Columns: **When**, **To** (the customer, a staff member marked *Staff*, or a *Funder*, and the number), **Kind** (for example *Repayment*, *Payment reversed* or *Morning review*), **Message**, **Status**.

| Status | Means |
|---|---|
| Review | A reminder or notice waiting for someone to check it. |
| Queued | Waiting to be sent (within a minute). |
| Sent | Accepted by the SMS provider. Under it: whether it reached the phone (below). |
| Failed | Not sent; the reason is shown (e.g. invalid number, insufficient credit). |
| Skipped | Not sent on purpose: texts switched off, the company doesn't subscribe to that kind of text, the customer switched texts off, or no valid number. |
| Removed | Taken off during review, with who removed it. |

## Delivered or not

*Sent* only means the SMS provider accepted the message. The provider then reports back whether it reached the phone, shown under **Sent**:

| Shows | Means |
|---|---|
| Delivered | It reached the phone. |
| Not delivered | The network refused it or it expired; the provider's reason is shown (e.g. sender ID not registered, number switched off or wrong). |
| On its way | The provider is still trying. |
| No delivery report | Nothing reported yet (or reports are off). |

Use the **Any delivery** filter to list, for example, everything **Not delivered**. On [Broadcast SMS](help:broadcast) each broadcast also counts how many were delivered and not delivered.

Reports need the app to be reachable on the internet over https (it is, on the live server). The **SMS check** at the bottom shows whether delivery reports are on and how last week's messages fared.

## Reviewing reminders every morning

At 07:00 the system prepares payment reminders, arrears notices and promise reminders. They wait with the status **Review**, an amber banner shows how many, and the **Messages** menu badge counts them.

1. Click **Review**.
2. Tick the messages to send, or **Select all** and untick anyone who should not get one (e.g. just paid, or in talks with the branch).
3. **Send selected** sends the ticked ones now. **Remove selected** takes those off — they are never sent and stay listed as removed.

If nobody reviews them, those reminders are not sent that day. **Receipts and payout notices are never held** — they go at once. An administrator can switch review off in [Operations settings](help:operations-settings).

## Texts included every month

Your SikaDesk plan includes a number of texts every month, set by Variable-X with your price band. **Texts this month** (on this screen, Operations settings and Broadcast SMS) shows how many are used and how many are left.

- A text is up to 160 characters; a longer message counts as two or more.
- Texts to Variable-X about your SikaDesk bill payments (when Variable-X has asked for them) appear in the message log as *VENDOR_ALERT*. They don't use your included texts.
- Texts never stop when the included ones run out. Each extra text is added to **next month's bill** from Variable-X (see [Software vendor](help:software-vendor)), at the price shown (normally GH₵0.05).
- Included texts are for the calendar month; unused ones don't carry over.
- To send fewer, switch off kinds of text in [Operations settings](help:operations-settings), or for one customer on their page.

If nothing shows, your plan has no text limit.

## Buttons

- **Queue today's reminders** — prepares today's reminders now (if they didn't run at 07:00).
- **Send queued now** — sends anything queued immediately.

## In the audit log

Every text staff send is in the [audit log](help:audit-log) under the person who sent it, with the number and the message. So are the automatic texts an action sends, under that action: a repayment's receipt, a payout's notice. **Audit trail** on a customer's page lists every text sent to them; **Excel** in the audit log has a sheet of every text.

## Why a customer didn't get a text

Check here: it may still be in review, removed, skipped (opted out, no valid number), failed (with the reason), or sent but **Not delivered** (with the provider's reason). If many are *Not delivered*, ask the SMS provider about the sender ID. Check the phone number on the customer. Networks can delay messages to numbers on *do not disturb*.

> [!note]
> Texts go out through the SMS provider under the company's sender name. A customer can switch texts off (or back on) from [their page](help:customer-page); the kinds of text the company sends are chosen in [Operations settings](help:operations-settings).
