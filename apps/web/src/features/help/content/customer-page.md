---
title: The customer page
section: Customers & groups
order: 3
routes: /customers/:id
who: Everyone who works with customers
summary: A customer's profile, loans, accounts and statements, group, guarantors, documents, identity and screening, credit bureau checks and collateral.
perms: reports.view
---

## The top of the page

Photo (click to enlarge; **Take photo** / **Change photo**), name, customer number, status and KYC badges, branch and loan officer. Buttons:

- **New loan** — [New loan application](help:new-loan) for this customer.
- **Edit** — [the customer form](help:customer-form).
- **Account statement** — all of the customer's accounts for a period, to print or download.
- **Loans & payments** — each loan with every payment and the balance left, to print or download.
- **Loan statement** — the statement for one loan to give the customer (their details, the loan, every payment and the balance after it, and what is owed now). With one paid-out loan it opens straight away; with several, choose the loan (running loans first). Each paid-out loan in **Loans** also has its own statement icon. See [Loan page](help:loan-page).

## Tabs

### Profile

Everything from the form: contact details, ID, address, livelihood, notes.

### Loans

Every loan: **Loan**, **Product · dates** (applied, paid out, first and last payment), **Principal**, **Outstanding**, **Arrears**, **Days late**, **Status**. Click one to open it.

### Accounts

Savings and loan accounts: **Account**, **Type**, **Balance**, **Opened**, **Status**. A savings account shows the collateral locked in it and what is available.

- **Open account** → **Savings** (optionally on an interest-paying **Product**), when the customer has none.
- **Deposit** / **Withdraw** on a savings account: **Amount**, **Method**, **Reference**, **Date**. See [Savings](help:savings#deposits-and-withdrawals).
- **Statement** on an account: every entry with **Date**, **Details**, **Debit**, **Credit**, balance and who **Posted** it.

A loan account opens automatically when the registration fee is paid or the loan is disbursed.

### Statement

The account statement in the page (as the button).

### Group

The solidarity group the customer belongs to, if any, and their role in it. See [Groups](help:groups).

### Guarantors

Each guarantor: **Full name**, **Phone**, **Relationship**, **ID number**, **Address**. **Add guarantor** adds one.

### Documents

ID copy, proof of address, business documents, credit reports, collateral papers — PDF or image, up to 5 MB each. Choose the type and upload. Click to view.

## Text messages

Shows whether the customer gets text messages (**On** or **Off**), and who last changed it, when and why.

- **Switch off** when the customer asks not to get texts: say how they asked (e.g. *Asked at the branch*). From then on they get no receipts, reminders, arrears notices or broadcasts by SMS, and staff can't send them a message.
- **Switch on** when they ask to get texts again.

Only staff who can edit customers see the button. Each change is in the audit log. Whether texts go out at all also depends on what the company subscribes to in [Operations settings](help:operations-settings).

## Identity & screening

- **Verify ID** (*Verify customers*; never the person who registered them): check the Ghana Card in person and with the NIA. Choose **How it was checked** — *NIA card verifier / biometric*, *NIA online check*, or *Card seen in person only* — the **Result** (*Matches the customer* / *Does not match*), the **NIA reference**, the **Name on the card** and notes. *Does not match* marks KYC rejected and the customer high risk.
- **Screen now** runs the sanctions and PEP check again.
- **Report suspicion** (anyone who serves customers): *What made you suspicious?* (at least 20 characters: what happened, when, amounts) and the **Amount involved**. It goes to compliance; you see only the report number. **Never tell the customer.**
- The risk rating (low, medium, high) shows here.

## Credit bureau

**Record check** (with the customer's **written consent**): **Bureau** (XDS Data Ghana, Hudson Price, Dun & Bradstreet Ghana, other), **Date of the report**, **Report reference**, **Overall result**, **Bureau score**, **Loans with other lenders**, **Owed to other lenders**, **Their repayments a month** (used in affordability), **Worst status shown**, the **loan application** it is for, and notes. Tick the consent box to save. Checks older than 90 days don't count for approval.

## Collateral

**Cash collateral** by loan (required, held in savings, applied, released) and **Other security (items)**. See [Fees and collateral](help:fees-and-collateral).
