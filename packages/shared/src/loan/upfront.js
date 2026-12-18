import { percentOf } from '../money.js';

/**
 * Before any loan can be approved, whatever its product, the applicant pays:
 *   - the registration fee: a fixed amount set in the company settings (income, not refunded);
 *   (Until 2026-12 a software support fee was also charged on every loan for the software vendor; the vendor now
 *   bills the company a monthly plan instead, so it is 0 on new loans. `supportFee` stays for old loans.)
 *   - cash collateral, when the credit product requires it: the product's percentage of the principal
 *     (0% = none), held (locked) in the customer's savings account until the loan is repaid or rejected, and may be
 *     applied to the loan.
 */
export const UPFRONT_PAYMENT_METHODS = ['CASH', 'MOBILE_MONEY', 'BANK_TRANSFER', 'CHEQUE', 'SAVINGS'];

/** Amounts (minor units) an application of `principal` must pay before approval. */
export function upfrontDue(principal, { registrationFee = 0, supportFee = 0, collateralPct = 0 } = {}) {
  const reg = Number(registrationFee ?? 0);
  const sup = Number(supportFee ?? 0);
  const collateral = Number(collateralPct ?? 0) > 0 ? percentOf(principal, collateralPct) : 0;
  return { registrationFee: reg, supportFee: sup, fee: reg + sup, collateral, total: reg + sup + collateral };
}

/**
 * The registration fee is set once in the company settings and charged on every application, so a credit product
 * may not add it again as one of its charges. Returns a message, or null.
 */
export function companyFeeChargeProblem(name) {
  const n = String(name ?? '').toLowerCase();
  if (/regist(ration|er)/.test(n)) return 'The registration fee is set in Company settings and charged on every loan, so it is not a product charge';
  return null;
}

/** Software vendor (SikaDesk plan) bill: due on the 12th of the following month; from the 13th it grows by 5% of the bill a day. */
export const VENDOR_PAYMENT_DAYS = 12;
export const VENDOR_LATE_PCT_PER_DAY = 5;
/** From this day of the month the bill shows on the dashboard (light red), until it is confirmed paid. */
export const VENDOR_ALERT_DAY = 25;
/** Paying the SikaDesk plan for a whole year at once: 12 months for the price of 10 (two months free). */
export const VENDOR_YEAR_MONTHS = 12;
export const VENDOR_YEAR_MONTHS_CHARGED = 10;

export function vendorAmountDue({ amount, dueDate }, asOf) {
  const late = Math.max(0, Math.round((Date.parse(`${asOf}T00:00:00Z`) - Date.parse(`${dueDate}T00:00:00Z`)) / 86_400_000));
  const penalty = Math.round((amount * VENDOR_LATE_PCT_PER_DAY * late) / 100);
  return { daysLate: late, penalty, total: amount + penalty };
}
