import { percentOf } from '../money.js';

/**
 * Before any loan can be approved, whatever its product, the applicant pays:
 *   - the registration fee: a fixed amount set in the company settings (income, not refunded);
 *   - the software support fee: GH¢10 on every loan processed, collected for the software vendor and paid
 *     over to them monthly (see the vendor bill); it is not company income;
 *   - cash collateral, when the company settings enforce it: the product's percentage of the principal,
 *     held (locked) in the customer's savings account until the loan is repaid or rejected, and may be
 *     applied to the loan.
 */
export const UPFRONT_PAYMENT_METHODS = ['CASH', 'MOBILE_MONEY', 'BANK_TRANSFER', 'CHEQUE', 'SAVINGS'];

/** The software support fee can't be set below GH¢10 (minor units). */
export const MIN_SOFTWARE_SUPPORT_FEE = 1_000;

/** Amounts (minor units) an application of `principal` must pay before approval. */
export function upfrontDue(principal, { registrationFee = 0, supportFee = 0, collateralPct = 0, enforceCollateral = false } = {}) {
  const reg = Number(registrationFee ?? 0);
  const sup = Number(supportFee ?? 0);
  const collateral = enforceCollateral ? percentOf(principal, collateralPct ?? 0) : 0;
  return { registrationFee: reg, supportFee: sup, fee: reg + sup, collateral, total: reg + sup + collateral };
}

/**
 * The registration fee and the software support fee are set once in the company settings and charged on every
 * application, so a credit product may not add them again as one of its charges. Returns a message, or null.
 */
export function companyFeeChargeProblem(name) {
  const n = String(name ?? '').toLowerCase();
  if (/regist(ration|er)/.test(n)) return 'The registration fee is set in Company settings and charged on every loan, so it is not a product charge';
  if (/software|support fee/.test(n)) return 'The software support fee is set in Company settings and charged on every loan, so it is not a product charge';
  return null;
}

/** Software vendor bill: due on the 12th of the following month; from the 13th it grows by 5% of the bill a day. */
export const VENDOR_PAYMENT_DAYS = 12;
export const VENDOR_LATE_PCT_PER_DAY = 5;

export function vendorAmountDue({ amount, dueDate }, asOf) {
  const late = Math.max(0, Math.round((Date.parse(`${asOf}T00:00:00Z`) - Date.parse(`${dueDate}T00:00:00Z`)) / 86_400_000));
  const penalty = Math.round((amount * VENDOR_LATE_PCT_PER_DAY * late) / 100);
  return { daysLate: late, penalty, total: amount + penalty };
}
