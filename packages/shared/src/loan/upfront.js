import { percentOf } from '../money.js';

/**
 * Before any loan can be approved, whatever its product, the applicant pays a processing fee and a
 * cash collateral. Both are a company-wide percentage of the principal (Settings.processingFeePct /
 * Settings.collateralPct). The fee is income and is not refunded; the collateral is held (locked) in
 * the customer's savings account until the loan is repaid or rejected, and may be applied to the loan.
 */
export const UPFRONT_PAYMENT_METHODS = ['CASH', 'MOBILE_MONEY', 'BANK_TRANSFER', 'CHEQUE', 'SAVINGS'];

/** Amounts (minor units) an application of `principal` must pay before approval. */
export function upfrontDue(principal, { processingFeePct = 0, collateralPct = 0 } = {}) {
  const fee = percentOf(principal, processingFeePct ?? 0);
  const collateral = percentOf(principal, collateralPct ?? 0);
  return { fee, collateral, total: fee + collateral };
}
