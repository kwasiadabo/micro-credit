---
title: Administrator
section: Role guides
order: 1
who: Administrators (head office)
summary: Setting up the company, people and rules, approving what is above a branch, and keeping the system healthy.
roles: ADMIN
---

## Your job in SikaDesk

You set up the company and its rules, create staff accounts and roles, approve loans and anything above a branch manager's authority, decide compliance cases, and keep the system healthy (end of day, backups, the software vendor bill). You see every branch. You still cannot approve something you prepared yourself.

## Setting up, once (in this order)

1. **[Company settings](help:company-settings)**: name, address, phone, email, logo; the registration fee paid with every application.
2. **[Branches](help:branches)**: every branch, with its code and phone number (customers are told to call it when a payment brings no text receipt).
3. **[Bank accounts](help:bank-accounts)**: the company accounts loans are paid out from and money is banked into.
4. **[Calendar & holidays](help:calendar)**: weekend days, how due dates move off non-working days, public holidays and their greetings.
5. **[Credit products](help:credit-products)**: every loan product — amount range, instalments, frequencies, interest method and rate, grace period, collateral %, penalties, default threshold, charges.
6. **[Roles & responsibilities](help:roles)** and **[Users](help:users)**: staff accounts with their role and branch. Capture staff under [Employees](help:employees) first — apart from administrators, only active employees can use the app.
7. **[Operations settings](help:operations-settings)**: text message wording and review, the receipt-check line, approval limits per role, early-settlement rebate, officer commission, holiday greetings, and [Daily accounts](help:operations-settings#daily-accounts) (the evening text to managers, and whether officers with an old day not accounted for are stopped from collecting). The **[Field app](help:operations-settings#field-app)** is off until you tick *Make the Field app available*: switch it on only when the company decides officers may collect offline. **[Ask SikaDesk and Sikaba](help:operations-settings#ai-helpers)** are off too until you tick *Make Ask SikaDesk available* and *Make Sikaba available*. Give every branch manager a phone number on their user account, so they get the evening text.
8. **[Compliance → Settings and Watchlists](help:compliance)**: debt-to-income limit, credit bureau threshold, cash transaction threshold, two-step sign-in roles; upload the UN sanctions and PEP lists.
9. **[Cash collateral → Products](help:savings)** and **[Funding products](help:investment-products)**, if used. Fixed deposit products can no longer be created.
10. **[Data import](help:data-import)** from the old system, then the accountant opens the books ([Opening balances](help:opening-balances)).

## Every day

- **Dashboard**: the SikaDesk bill card, banners (payroll), backups banner, the management overview.
- **[Approvals & disbursement](help:approvals)**: loans above branch limits; credit-committee loans need a second approver.
- **[Today's collections](help:todays-collections)**: the day's money so far, by branch and officer.
- **[Daily accounts](help:daily-accounts)**: which officers have yet to account for the day, open shortages and overages, and overages waiting for a second approval to be kept as income.
- **[Compliance](help:compliance)**: name matches to decide, suspicious reports to file or close.
- **[Facilities](help:investments)**: approvals, early closings, maturity changes.
- **Red "Backups need attention" banner**: open [Backups](help:backups) and act.

## Every month

- **25th**: the SikaDesk bill card turns light red on the dashboard. Get the money ready.
- **1st–12th**: pay the [software vendor](help:software-vendor) bill: **Pay** → **Continue to Paystack**, by mobile money or card (Paystack's charge is added; 5% is added to the bill each day from the 13th). The bill is marked paid as soon as Paystack confirms it.
- To save two months, **ask for a yearly invoice** under Software vendor → Yearly plan and pay it within 12 days ([The yearly plan](help:software-vendor#the-yearly-plan)).
- Check **[End of day](help:end-of-day)** ran every night.
- Review roles and users: switch off people who have left, move their customers ([Transfer customers](help:transfer-customers)).
- Upload updated watchlists when they change.

## Fixing things

- A loan booked wrongly: [Correct a loan](help:loan-corrections) (amount, rate, term, dates, charges) or [Edit instalments](help:loan-corrections#edit-instalments).
- Imported loans with fractional rates: [Fix imported interest rates](help:data-import#fix-imported-interest-rates).
- Someone locked out: [Users](help:users) → unlock; lost phone → **Reset two-step**.
- A customer with no loan officer can't borrow: assign one ([Customers](help:customers) → Assign officer).

## Your safeguards

- You can't approve your own loan, voucher, payroll or bill.
- You can't take user or role management away from your own role, and at least one active user always keeps both.
- Every setting you change is in the [audit log](help:audit-log).
