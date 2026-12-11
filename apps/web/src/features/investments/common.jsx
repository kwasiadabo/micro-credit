import { Badge } from '../../components/ui.jsx';

export const FREQ = { MATURITY: 'At maturity', MONTHLY: 'Monthly', QUARTERLY: 'Quarterly' };
export const INSTRUCTION = { PAYOUT: 'Pay out principal and interest', ROLLOVER_PRINCIPAL: 'Roll over the principal, pay the interest', ROLLOVER_ALL: 'Roll over principal and interest' };
export const METHOD = { CASH: 'Cash', BANK_TRANSFER: 'Bank transfer', CHEQUE: 'Cheque', MOBILE_MONEY: 'Mobile money', ROLLOVER: 'Rolled over' };
export const MONEY_METHODS = ['CASH', 'MOBILE_MONEY', 'BANK_TRANSFER', 'CHEQUE'];
export const KIND = { INTEREST: 'Interest', MATURITY: 'Maturity', EARLY_CLOSE: 'Early closing' };
export const ID_TYPES = { GHANA_CARD: 'Ghana Card', PASSPORT: 'Passport', VOTER_ID: "Voter's ID", DRIVERS_LICENCE: "Driver's licence", COMPANY_REG: 'Company registration' };

const STATUS = {
  PENDING: ['amber', 'Awaiting approval'], ACTIVE: ['green', 'Running'], PAYOUT_DUE: ['blue', 'Awaiting payout'], CLOSED: ['slate', 'Closed'], REJECTED: ['red', 'Rejected'],
};
export function InvestmentStatus({ inv }) {
  if (inv.status === 'ACTIVE' && inv.earlyCloseRequest) return <Badge tone="amber">Early closing asked</Badge>;
  if (inv.status === 'ACTIVE' && inv.instructionChange?.status === 'PENDING') return <Badge tone="amber">Change asked</Badge>;
  const [tone, label] = STATUS[inv.status] ?? ['slate', inv.status];
  return <Badge tone={tone}>{label}</Badge>;
}
const PAY = { SCHEDULED: ['slate', 'Scheduled'], DUE: ['amber', 'Due'], PAID: ['green', 'Paid'], ROLLED: ['blue', 'Rolled over'], CANCELLED: ['slate', 'Cancelled'] };
export function PaymentStatus({ p, today }) {
  const [tone, label] = p.status === 'DUE' && p.dueDate < today ? ['red', 'Overdue'] : PAY[p.status] ?? ['slate', p.status];
  return <Badge tone={tone}>{label}</Badge>;
}

/** How the investor wants to be paid, in one line. */
export const payoutDetails = (i) => (!i ? '' : i.payoutMethod === 'BANK_TRANSFER' ? [i.bankName, i.bankAccountName, i.bankAccountNumber].filter(Boolean).join(' · ') : i.payoutMethod === 'MOBILE_MONEY' ? [i.momoNumber, i.momoName].filter(Boolean).join(' · ') : METHOD[i.payoutMethod] ?? '');
