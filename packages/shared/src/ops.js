/**
 * Operations defaults: SMS wording and schedule, amount-based approval limits, early settlement and officer
 * commission. Saved values (Administration → Operations settings) are merged over these.
 */
export const DEFAULT_OPS_SETTINGS = Object.freeze({
  sms: {
    enabled: true,
    // Reminders, arrears notices and promise reminders wait on the Messages page until someone sends them
    // (customers can be taken off first). Receipts and payout notices always go at once.
    reviewBulk: true,
    // {name} {loanNo} {amount} {balance} {dueDate} {receiptNo} {days} {arrears} {company} {phone}
    templates: {
      REPAYMENT: 'Dear {name}, we have received GHS {amount} for loan {loanNo} (receipt {receiptNo}). Balance: GHS {balance}. Thank you. {company}',
      DISBURSEMENT: 'Dear {name}, your loan {loanNo} of GHS {amount} has been paid out. First payment of GHS {instalment} is due on {dueDate}. {company}',
      DUE_REMINDER: 'Dear {name}, a reminder that GHS {amount} for loan {loanNo} is due on {dueDate}. Thank you. {company}',
      ARREARS: 'Dear {name}, your loan {loanNo} is {days} days overdue with GHS {arrears} unpaid. Please pay today or call {phone}. {company}',
      PROMISE: 'Dear {name}, as agreed, GHS {amount} for loan {loanNo} is due on {dueDate}. Thank you. {company}',
    },
    reminderDaysBefore: 1,
    arrearsDays: [1, 7, 30], // arrears notices on these days past due
  },
  approvals: {
    // Largest single loan (or group loan total) each role may approve alone, in pesewas; null = no limit.
    limits: { BRANCH_MANAGER: 1_000_000, ADMIN: null },
    // At or above this amount two different approvers are needed (a credit committee).
    committeeFrom: 5_000_000,
  },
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

/** Ghana mobile number → 233XXXXXXXXX (or null if it doesn't look like one). */
export function msisdn(phone) {
  const d = String(phone ?? '').replace(/\D/g, '');
  if (/^0\d{9}$/.test(d)) return `233${d.slice(1)}`;
  if (/^233\d{9}$/.test(d)) return d;
  if (/^\d{9}$/.test(d)) return `233${d}`;
  return null;
}
