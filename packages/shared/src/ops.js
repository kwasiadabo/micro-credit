/**
 * Operations defaults: SMS wording and schedule, amount-based approval limits, early settlement and officer
 * commission. Saved values (Administration → Operations settings) are merged over these.
 */
export const DEFAULT_OPS_SETTINGS = Object.freeze({
  sms: {
    enabled: true,
    // Name texts are sent under (approved by the SMS provider); null: the server's SMS_SENDER_ID.
    senderId: null,
    // The kinds of customer text the company subscribes to (holiday greetings have their own switch below).
    types: { REPAYMENT: true, REVERSAL: true, DISBURSEMENT: true, DUE_REMINDER: true, ARREARS: true, PROMISE: true, CUSTOM: true, BROADCAST: true },
    // Reminders, arrears notices and promise reminders wait on the Messages page until someone sends them
    // (customers can be taken off first). Receipts and payout notices always go at once.
    reviewBulk: true,
    // At 07:00, head-office staff who can see the audit log get one text about the day before: payments reversed,
    // reversals waiting for approval and what Suspicious activity found (nothing on a quiet day).
    morningReview: true,
    // {name} {loanNo} {amount} {balance} {dueDate} {receiptNo} {days} {arrears} {company} {phone}
    templates: {
      REPAYMENT: 'Dear {name}, we have received GHS {amount} for loan {loanNo} (receipt {receiptNo}). Balance: GHS {balance}. Thank you. {company}',
      REVERSAL: 'Dear {name}, receipt {receiptNo} of GHS {amount} on loan {loanNo} was cancelled as an error. Balance: GHS {balance}. Call {phone}. {company}',
      DISBURSEMENT: 'Dear {name}, your loan {loanNo} of GHS {amount} has been paid out. First payment of GHS {instalment} is due on {dueDate}. {company}',
      DUE_REMINDER: 'Dear {name}, a reminder that GHS {amount} for loan {loanNo} is due on {dueDate}. Thank you. {company}',
      ARREARS: 'Dear {name}, your loan {loanNo} is {days} days overdue with GHS {arrears} unpaid. Please pay today or call {phone}. {company}',
      PROMISE: 'Dear {name}, as agreed, GHS {amount} for loan {loanNo} is due on {dueDate}. Thank you. {company}',
    },
    reminderDaysBefore: 1,
    // Reminders, arrears notices, promise reminders and broadcasts are not sent in these hours (Ghana time); they
    // go out when the quiet hours end. Receipts and payout notices always go at once.
    quietHours: { enabled: true, from: '20:00', to: '07:00' },
    arrearsDays: [1, 7, 30], // arrears notices on these days past due
    // On every public holiday (Calendar & holidays) at 08:00, a greeting to all active customers. A holiday can
    // have its own message or none. {holiday} {name} {company}
    holidayGreetings: {
      enabled: true,
      staff: false, // also greet staff
      template: 'Happy {holiday}, {name}! Thank you for being with us. {company}',
    },
    // A line added to the texts ticked here, so a customer who paid a loan officer and got no text receipt tells
    // the office. {phone} is the branch's phone (or the company's). Left off when there is no phone to call.
    receiptCheck: {
      text: 'Always get a text receipt when you pay. No receipt? Call {phone}.',
      DISBURSEMENT: true,
      DUE_REMINDER: false, // off by default: it can make a reminder two SMS parts
    },
  },
  collections: {
    // At this time (Ghana time) branch managers and others who take daily accounts get a text naming the loan
    // officers who have not yet accounted for the day's collections, and any earlier days still not accounted for.
    eveningAlert: true,
    eveningAt: '18:00',
    // Loan officers may not take payments (nor download a collection sheet) while a day older than this many days
    // is not accounted for; null = never blocked. Only days from when the block was switched on count.
    blockAfterDays: null,
    blockSince: null, // set by the server when the block is switched on
  },
  approvals: {
    // Largest single loan (or group loan total) each role may approve alone, in pesewas; null = no limit.
    limits: { BRANCH_MANAGER: 1_000_000, ADMIN: null, MANAGING_DIRECTOR: null },
    // At or above this amount two different approvers are needed (a credit committee).
    committeeFrom: 5_000_000,
    // Reversals (repayments, group receipts, old-system payments, collateral), restructures and write-offs are asked
    // for by one person and done only when someone else approves them.
    secondApprover: true,
    // Lower ceilings for approvers outside head office, by product id and by branch id (GH₵ minor units). Above the
    // ceiling the loan goes to head office (a company-wide approver), whatever the role's own limit.
    productLimits: {},
    branchLimits: {},
    approverCannotDisburse: false, // whoever approved a loan may not also pay it out
    restructureHeadOfficeFrom: null, // restructuring a loan with this much principal left or more is done by head office only
  },
  fieldApp: {
    // The offline Field app is hidden and can't download a collection list until someone with the Operations
    // settings responsibility (an administrator unless roles are changed) switches it on. Payments already
    // recorded on a phone can still be sent while it is off, so no money collected is lost.
    enabled: false,
  },
  // The AI helpers are hidden and refuse questions until someone with the Operations settings responsibility
  // switches each on: Ask SikaDesk (questions about the business, for managers) and Sikaba (the in-app guide).
  askSikaDesk: { enabled: false },
  sikaba: { enabled: false },

  settlement: {
    rebatePct: 100, // share of the not-yet-due interest waived when a loan is settled early
  },
  commission: {
    ratePct: 5, // % of the interest, charges and penalties collected on the officer's loans in the month
    par30FullUpTo: 5, // full commission while the officer's PAR>30 is at or below this %
    par30ZeroFrom: 15, // no commission from this PAR>30 %; reduced in a straight line in between
  },
});

/** Commission factor (0–1) for a PAR>30 %. */
export function commissionFactor(par30Pct, { par30FullUpTo, par30ZeroFrom }) {
  if (par30Pct <= par30FullUpTo) return 1;
  if (par30Pct >= par30ZeroFrom) return 0;
  return Math.round(((par30ZeroFrom - par30Pct) / (par30ZeroFrom - par30FullUpTo)) * 10000) / 10000;
}

/** Fill {placeholders} in a message template; unknown ones are left as they are. */
export function fillTemplate(template, values) {
  return String(template ?? '').replace(/\{(\w+)\}/g, (m, k) => (values[k] == null ? m : String(values[k])));
}

/** Ghana mobile number → 233XXXXXXXXX (or null if it isn't one). Mobile numbers start 02 or 05 (233 2… / 233 5…). */
export function msisdn(phone) {
  const d = String(phone ?? '').replace(/\D/g, '');
  const local = /^0\d{9}$/.test(d) ? d.slice(1) : /^233\d{9}$/.test(d) ? d.slice(3) : /^\d{9}$/.test(d) ? d : null;
  return local && /^[25]\d{8}$/.test(local) ? `233${local}` : null;
}

// --- Broadcast text messages ----------------------------------------------------------------------------------
/** Placeholders a broadcast may use; each recipient gets their own first name. */
export const BROADCAST_PLACEHOLDERS = { name: "Recipient's first name", company: 'Company name' };
/** Kinds of customer text the company can subscribe to, each with what it is. */
export const SMS_TYPES = {
  REPAYMENT: ['Payment receipts', 'When a repayment is taken'],
  REVERSAL: ['Payment reversal notices', 'When a payment taken in error is reversed'],
  DISBURSEMENT: ['Payout notices', 'When a loan is paid out'],
  DUE_REMINDER: ['Payment due reminders', 'Before an instalment is due'],
  ARREARS: ['Arrears notices', 'On the days late chosen below'],
  PROMISE: ['Promise reminders', 'The day before a promised payment'],
  CUSTOM: ['Messages written by staff', 'Sent from a loan or the follow-up list'],
  BROADCAST: ['Broadcasts', 'One message to many customers (Broadcast SMS)'],
};

/** A sender ID: 3 to 11 letters, digits, spaces, dashes, dots or &, starting with a letter or digit. It must match what the provider approved. */
export const SENDER_ID_RE = /^[A-Za-z0-9][A-Za-z0-9 .&-]{2,10}$/;
export const BROADCAST_MAX = 480; // three SMS parts
export const BROADCAST_LOAN_FILTERS = {
  ALL: 'All customers',
  ACTIVE_LOAN: 'With a running loan',
  IN_ARREARS: 'In arrears',
  NO_LOAN: 'Without a running loan',
};

// GSM 03.38 characters (the extension table counts twice); anything else makes the message Unicode.
const GSM = '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà';
const GSM_EXT = '^{}\\[~]|€';

/** How a text is billed: { chars, parts, unicode, perPart }. One SMS is 160 GSM characters (153 each when split), or 70 Unicode (67). */
export function smsParts(text) {
  const t = String(text ?? '');
  let unicode = false;
  let chars = 0;
  for (const ch of t) {
    if (GSM.includes(ch)) chars += 1;
    else if (GSM_EXT.includes(ch)) chars += 2;
    else { unicode = true; break; }
  }
  if (unicode) chars = [...t].length;
  const single = unicode ? 70 : 160;
  const multi = unicode ? 67 : 153;
  const parts = chars === 0 ? 0 : chars <= single ? 1 : Math.ceil(chars / multi);
  return { chars, parts, unicode, perPart: parts > 1 ? multi : single };
}

/** Customer texts held back during quiet hours. */
export const QUIET_EVENTS = ['DUE_REMINDER', 'ARREARS', 'PROMISE', 'BROADCAST', 'HOLIDAY'];
/** Is `time` ('HH:MM', Ghana time = UTC) inside the quiet hours (which may run over midnight)? */
export function inQuietHours(time, q) {
  if (!q?.enabled || !q.from || !q.to || q.from === q.to) return false;
  return q.from < q.to ? time >= q.from && time < q.to : time >= q.from || time < q.to;
}
