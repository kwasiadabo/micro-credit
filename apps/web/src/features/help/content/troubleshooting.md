---
title: Troubleshooting
section: Reference
order: 3
who: Everyone
summary: What a message or a greyed-out button means, and what to do.
---

## Signing in

| You see | Do this |
|---|---|
| "Only active employees of the company can use the app" | Your account isn't linked to an active employee record (or your employment has ended). An administrator links it under [Users](help:users); if you aren't in the [Employees](help:employees) register, the accountant adds you first. |
| "Username or password is incorrect" | Check the email address (it's your username). After five tries the account locks for 15 minutes; an administrator can unlock it. |
| "Choose your own password" | Your password was set by an administrator. Enter it, then choose your own (at least 10 characters with letters and numbers). |
| Two-step code refused | Set the phone's clock to automatic; type the code before it changes. Lost phone: sign in with a recovery code, or ask an administrator to **Reset two-step**. |
| "Turn on location to continue" | Your role needs location: allow it for the site and switch on GPS, then **Try again** ([Signing in](help:signing-in#location)). |

## Menus and screens

| You see | Do this |
|---|---|
| A menu item is missing | Your role doesn't include it. Ask an administrator to check [Roles & responsibilities](help:roles). Or search the menu ([[/]]) — the group may be folded. |
| A page looks out of date after an update | Reload: [[Ctrl+Shift+R]] (Windows) or [[Cmd+Shift+R]] (Mac). |
| A customer or loan you expect isn't listed | It may be outside your reach (another officer's customer, another branch). |
| "This record is outside your branch or portfolio" | As above; ask a manager. |

## Loans

| You see | Do this |
|---|---|
| **Submit for approval** greyed out | The customer has no loan officer — assign one. Or a required field is missing. |
| **Approve** greyed out | The registration fee or collateral hasn't been recorded, or you captured the loan yourself. |
| "Above your approval limit" | It goes to someone with a higher limit (head office). |
| Asked for a reason when approving | Repayments exceed the debt-to-income limit; give the reason. |
| Asked for a credit bureau check | The amount needs one from the last 90 days; record it on the customer page. |
| Instalments higher than expected | Check the product's rate basis and charges ([Correct a loan](help:loan-corrections)). |
| Days late / arrears look stale | End of day hasn't run; see [End of day](help:end-of-day). |
| A repayment was posted to the wrong loan | A manager reverses it (Repayments → **Reverse**), or whoever took it uses **Ask to reverse** with the reason for a manager to approve; then it is posted again correctly. If the extra above the balance was held for the customer, it is reversed with it. See [Reverse a payment taken in error](help:reversals). |
| "This looks like a payment already recorded" | The same amount was recorded on this loan or account for the same day in the last 10 minutes, or the MoMo/bank reference was used already. Check **Receipts**: if it's the same money, choose **Don't record it**; if the customer really paid twice, **Record it as well**. |
| "This is already being saved" | The first click is still being saved; wait a moment. Pressing **Post** twice never records a payment twice. |
| Collateral recorded in error | A manager reverses it: loan → **Security** → **Reverse** ([Fees and collateral](help:fees-and-collateral)). |

## Collateral and customers

| You see | Do this |
|---|---|
| **Refund** greyed out | The customer is repaying a loan, or the money is locked as collateral. Use collateral to pay the loan instead. |
| "Compliance must review it" | The name is like one on a sanctions or PEP list. An administrator decides it under [Compliance](help:compliance). |
| A customer didn't get a text | Check [Messages](help:messages): still in review, removed, skipped (opted out, no number) or failed (with the reason). If no customer gets texts, run the **SMS check** in [Operations settings](help:operations-settings) → Text messages. |

## Facilities

| You see | Do this |
|---|---|
| No **Approve** button on a facility | You captured it, or your role can't approve. |
| A payment isn't on Payouts due | It isn't due yet: see the facility's Payments table. |
| Can't close early | A maturity change is waiting: decide it first. |

## Administrators

| You see | Do this |
|---|---|
| Red "Backups need attention" banner | Open [Backups](help:backups) for the reason; **Back up now**; tell whoever runs the server. |
| Software support bill banner red | Pay and record it ([Software vendor](help:software-vendor)). |
| SikaDesk bill still due after paying on Paystack | A mobile money approval can take a minute: the page checks again every few seconds, and SikaDesk checks every minute in the background. Don't pay again. If it's still due after an hour, call Variable-X with the Paystack reference from your email receipt. |
| *Paying through Paystack is not set up on this server yet* | Variable-X hasn't switched on Paystack for your company. Call them. |
| SikaDesk bill still shows *Confirming* | A bill paid by MoMo before Paystack, waiting for Variable-X. Call Variable-X to settle it. |
| Yearly invoice gone (*withdrawn*) | It wasn't paid within 12 days, so the offer lapsed. Ask for a new yearly invoice. |
| Field app: "no longer in the system" | The loan was removed at the office. Check with the office, then **Remove** the item from the phone. |
| Ask SikaDesk missing from the menu, or no Sikaba button | It's switched off. An administrator can switch it on under Operations settings → *Daily accounts & apps* → *AI helpers*. |
| Ask SikaDesk says it's out of credit | The AI service's balance needs topping up. |

## Still stuck?

Note your username, the screen you were on, the loan or customer number and the exact message, then contact your administrator, or **Variable-X Solutions** on **050 000 8001**.
