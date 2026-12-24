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
- **Account statement** — all of the customer's accounts for a period, to print or download. Lines follow the date each entry was keyed in (**Entered**), with the **Value date** (the day the money moved) beside it; the period is chosen by the entry date.
- **Loans & payments** — each loan with every payment and the balance left, to print or download.
- **Audit trail** — everything staff have done to this customer, their loans and accounts, and every text sent to them, in the [audit log](help:audit-log). Only for those who can see the audit log.
- **Loan statement** — the statement for one loan to give the customer (their details, the loan, every payment and the balance after it, and what is owed now). With one paid-out loan it opens straight away; with several, choose the loan (running loans first). Each paid-out loan in **Loans** also has its own statement icon. See [Loan page](help:loan-page).

## Tabs

### Profile

Everything from the form: contact details, ID, address, livelihood, notes.

### Loans

Every loan: **Loan**, **Product · dates** (applied, paid out, first and last payment), **Principal**, **Outstanding**, **Arrears**, **Days late**, **Status**. Click one to open it.

### Accounts

Collateral and loan accounts: **Account**, **Type**, **Balance**, **Opened**, **Status**. A collateral account shows the collateral locked in it and what is available.

- **Open account** → **Collateral** (optionally on an interest-paying **Product**), when the customer has none.
- **Pay in** / **Refund** on a collateral account: **Amount**, **Method**, **Reference**, **Date**. See [Collateral](help:savings#paying-in-and-refunds).
- **Statement** on an account: every entry with **Date**, **Details**, **Debit**, **Credit**, balance and who **Posted** it.

A loan account opens automatically when the registration fee is paid or the loan is disbursed.

### Statement

The account statement in the page (as the button). Entries are listed in the order they were keyed into SikaDesk: **Entered** is the date and time, **Value date** the day the money moved. A value date different from the entry day (a backdated entry) shows in amber.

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

**KYC stage** sums up where the customer stands:

| Stage | Means |
|---|---|
| Incomplete | Not verified, and the ID number, date of birth or address is missing. |
| Awaiting verification | Details complete; a manager still has to verify KYC. |
| Enhanced review | Verified, but a PEP or high risk and enhanced due diligence not approved yet. Loans wait (with *KYC before a loan*). |
| Restricted | KYC rejected, blacklisted, a sanctions/PEP name match open or confirmed, the ID expired or the review overdue: no new loans. |
| Verified | Ready to borrow. |

- **Verify ID** (*Verify customers*; never the person who registered them): check the Ghana Card in person and with the NIA. Choose **How it was checked** — *NIA card verifier / biometric*, *NIA online check*, or *Card seen in person only* — the **Result** (*Matches the customer* / *Does not match*), the **NIA reference**, the **Name on the card** and notes. *Does not match* marks KYC rejected and the customer high risk.
- **Screen now** runs the sanctions and PEP check again.
- **Report suspicion** (anyone who serves customers): *What made you suspicious?* (at least 20 characters: what happened, when, amounts) and the **Amount involved**. It goes to compliance; you see only the report number. **Never tell the customer.**
- The risk rating (low, medium, high) shows here, with the **ID expiry** and the **Next KYC review** (red when past).
- **Enhanced due diligence** shows for politically exposed (PEP) and high-risk customers: *Needed* or *Approved* (by whom, when) and the source of wealth. **Approve EDD** (*compliance managers*; never the person who registered the customer, and once KYC is verified): record the **Source of wealth** (how they came by what they own), the **Source of funds** and **What was checked**. The approval lapses if the customer later becomes a PEP or high risk again; approve it afresh then (**Renew EDD**).
- **Review KYC** (*Verify customers*; once KYC is verified or rejected): check the ID and its expiry, address, business and source of funds again. Choose the **Outcome** — *Confirmed* (nothing changed), *Updated* (details or risk changed; edit the customer first) or *Rejected* (KYC rejected) — the **Risk rating**, the **ID expiry date** and **What was checked**. The next review is set from today by the risk rating (Compliance settings). Past reviews show in the window.

## Consent & declaration

What the customer has agreed to — **use of personal data** and the **declaration** (both needed before a loan), **credit bureau** checks and **text messages** — each *Given*, *Withdrawn* or *Not recorded*, with how and when.

- **Record** — tick what the customer agreed to, **How** (signed form, thumbprint, verbal, electronic), and link the **Signed form** (upload it under Documents as *Consent form* first).
- **Withdraw** — when the customer takes a consent back. Withdrawing texts stops text messages; withdrawing the use of personal data or the declaration stops new loans.
- **History** lists every change, with who recorded it.

## Credit bureau

**Record check** (with the customer's **written consent**): **Bureau** (XDS Data Ghana, Hudson Price, Dun & Bradstreet Ghana, other), **Date of the report**, **Report reference**, **Overall result**, **Bureau score**, **Loans with other lenders**, **Owed to other lenders**, **Their repayments a month** (used in affordability), **Worst status shown**, the **loan application** it is for, and notes. Tick the consent box to save. Checks older than 90 days don't count for approval.

## Collateral

**Cash collateral** by loan (required, held as collateral, applied, released) and **Other security (items)**. See [Fees and collateral](help:fees-and-collateral).
