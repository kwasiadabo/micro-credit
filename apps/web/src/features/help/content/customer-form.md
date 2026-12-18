---
title: Register or edit a customer
section: Customers & groups
order: 2
routes: /customers/new, /customers/:id/edit
who: Loan officers, branch managers, administrators (Register and edit customers)
summary: Every field on the customer form: personal details, livelihood, guarantors, photo and assignment.
perms: customers.manage
---

## Personal details

| Field | Notes |
|---|---|
| First name * / Other names / Last name * | As on the Ghana Card. |
| Gender | Female or Male. |
| Date of birth | |
| Phone * | The number texts go to. Check it with the customer. |
| Alternative phone | |
| Email | |
| ID type / ID number | Ghana Card numbers must look like **GHA-123456789-0**. |
| ID expiry date | As printed on the card. An expired ID stops new loans and shows on Compliance → KYC reviews due. |
| Residential address / City / town | Where to find them. |

## Livelihood

| Field | Notes |
|---|---|
| Occupation | |
| Sector | The economic sector of the customer's business. Each new loan takes it unless the loan form names another. Used by the loans by sector report. |
| Employment / Employer | Self-employed, salaried, casual, farmer…; the employer when salaried or casual. |
| Source of funds | Where the money to repay comes from. Required for high-risk customers. |
| Source of wealth | How they came by what they own (inheritance, years of trading, property…). Needed for PEPs and high-risk customers: enhanced due diligence. |
| Monthly income (GH₵) | Used in the affordability check on every loan. |
| Monthly living & business expenses (GH₵) | Also used in the affordability check. |
| Business name / Business location | |
| Notes | |

## Consent and declaration

When registering: tick only what the customer has signed or thumbprinted — the use of their personal data, the declaration that the information is true, credit bureau checks and text messages — and **How** (signed form, thumbprint, verbal, electronic). A loan is approved only once the first two are recorded; they can also be recorded later on the customer page.

## Related party

*Branch managers and administrators.* For a customer who is a director, shareholder or member of staff, or close to one (a relative): **Related as**, **Related to** (name and how) and **That person's login** if they have one. Their loans are then approved by head office, and the linked person never approves, rejects or pays them out. See [Compliance → Related parties](help:compliance#related-parties).

## Guarantors

Add each guarantor's **Name**, **Phone**, **Relationship**. Some products require one before a loan can be applied for. They can also be added later on the customer page (with ID number and address). **Remove guarantor** takes one off.

## Photo

Take the photo with the device's camera (allow camera access when asked), or upload one. It shows on the customer's page and lists. Optional now; you can add it later from the customer page.

## Assignment

| Field | Notes |
|---|---|
| Branch * | Where they bank. |
| Loan officer | Customers a loan officer registers are assigned to that officer automatically. **No loan can be booked without one.** |
| KYC status | Pending until a manager verifies the identity (editing). |
| Customer status | Active, Inactive, or Blacklisted (editing). |
| Open a collateral account | Ticked by default for a new customer. |

## When you save

- **One person, one record.** A Ghana Card (or other ID) number already registered to another customer is refused, with a link to that customer: open them instead, or correct the number. A phone number already on another customer (as their phone or alternative phone, however it was typed) asks first: family members often share a phone, so **Save anyway** if it really is a different person, or **Don't save** and open the existing customer.
- The customer gets a number (CUS…).
- The name is **screened** against the sanctions and PEP watchlists. A possible match stops new loans until compliance decides ([Compliance → Name matches](help:compliance)).
- Next: upload the ID card copy under **Documents** on the [customer page](help:customer-page), and have a manager verify the identity.

> [!note]
> Changing a customer's name screens them again.
