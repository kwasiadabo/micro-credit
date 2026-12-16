/**
 * The SikaDesk plan Variable-X bills each month: the price band for the company's active loans at the end of the
 * month (moving up only after 3 months above a band's limit; see plans.js in @mc/shared), with its texts included.
 *
 * What was agreed with the company is set on the server: PLAN_PRICE (Enterprise or an agreed price), PLAN_DISCOUNT_PCT,
 * SMS_ALLOWANCE (texts, if not the band's) and SMS_EXTRA_RATE (each text above the allowance).
 */
import { Op } from 'sequelize';
import { chargedBand, planFee } from '@mc/shared';
import env from '../../config/env.js';
import { Loan, VendorInvoice } from '../../models/index.js';

/** What was agreed with the company (amounts in pesewas). */
export async function planTerms() {
  return {
    agreedFee: env.PLAN_PRICE != null ? Math.round(env.PLAN_PRICE * 100) : null,
    discountPct: env.PLAN_DISCOUNT_PCT ?? 0,
    textsOverride: env.SMS_ALLOWANCE ?? null,
    rate: Math.round(env.SMS_EXTRA_RATE * 100),
  };
}

export const monthBefore = (period, n = 1) => {
  const d = new Date(`${period}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() - n);
  return d.toISOString().slice(0, 7);
};

/** Loans with a balance outstanding right now. */
export const activeLoansNow = (transaction) => Loan.count({ where: { status: 'ACTIVE' }, transaction });

/**
 * The plan for a month with `activeLoans` at its end: the band charged (the lowest of this month's and the two
 * before, from their bills), its fee after any agreed price or discount, and the texts included.
 */
export async function planFor(period, activeLoans, transaction) {
  const before = [monthBefore(period, 1), monthBefore(period, 2)];
  const earlier = await VendorInvoice.findAll({ where: { period: { [Op.in]: before } }, attributes: ['period', 'activeLoans'], transaction });
  const counts = [activeLoans, ...before.map((p) => earlier.find((e) => e.period === p)?.activeLoans ?? null)];
  const band = chargedBand(counts);
  const terms = await planTerms();
  const price = planFee(band, terms);
  return { period, activeLoans, band, listFee: price.listFee, discount: price.discount, fee: price.fee, discountPct: terms.discountPct, texts: terms.textsOverride ?? band.texts, rate: terms.rate };
}

/** A month's plan: from its bill once raised, else as it stands now. */
export async function monthPlan(period) {
  const inv = await VendorInvoice.findOne({ where: { period } });
  if (inv?.band) return { period, fromBill: true, activeLoans: inv.activeLoans, bandCode: inv.band, listFee: inv.planListFee, discount: inv.planDiscount, fee: inv.planFee, texts: inv.textsIncluded, rate: inv.textRate };
  return planFor(period, await activeLoansNow());
}
