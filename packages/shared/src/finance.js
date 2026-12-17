/**
 * Pure finance calculations (no database): PAYE and SSNIT for payroll, VAT/levies and withholding tax on
 * supplier bills, and depreciation. All money is in integer minor units (pesewas).
 *
 * Statutory rates are DEFAULTS only and are editable in the app (Accounting → Tax & payroll settings).
 * They follow GRA / SSNIT guidance as published for 2026 and must be checked whenever the law changes.
 */
import { percentOf } from './money.js';

/** Monthly PAYE bands for resident individuals (GRA table for 2026): [band width in minor units | null = rest, rate %]. */
export const DEFAULT_PAYE_BANDS = [
  [58_800, 0],
  [8_000, 5],
  [10_000, 10],
  [290_000, 17.5],
  [1_600_000, 25],
  [3_033_200, 30],
  [null, 35],
];

export const DEFAULT_FINANCE_SETTINGS = Object.freeze({
  payroll: {
    ssnitEmployeePct: 5.5, // of basic salary, deducted before PAYE
    ssnitEmployerPct: 13, // of basic salary
    tier1Pct: 13.5, // of the 18.5% total, remitted to SSNIT
    tier2Pct: 5, // to the employee's tier 2 trustee
    ssnitCeiling: 6_900_000, // monthly insurable earnings cap (GH¢69,000)
    // Monthly schedule: the system prepares the month's payroll on prepareDay; someone else approves and pays it.
    autoPrepare: true,
    prepareDay: 25,
    payDay: 28, // alert if the month's payroll is not approved and paid by this day
    remindStatutoryDay: 10, // remind to pay last month's PAYE (by the 15th) and SSNIT (by the 14th)
    payeBands: DEFAULT_PAYE_BANDS,
  },
  tax: {
    vatRegistered: false, // lending is VAT-exempt: VAT on purchases is a cost, not claimable
    rates: [
      { code: 'VAT', name: 'VAT', ratePct: 15 },
      { code: 'NHIL', name: 'NHIL', ratePct: 2.5 },
      { code: 'GETFUND', name: 'GETFund levy', ratePct: 2.5 },
    ],
    whtThreshold: 200_000, // payments above GH¢2,000 attract withholding tax
    wht: { GOODS: 3, WORKS: 5, SERVICES: 7.5, RENT_RESIDENTIAL: 8, RENT_COMMERCIAL: 15, NONE: 0 },
  },
  prudential: {
    minCapitalAdequacyPct: 10,
    minLiquidityPct: 10,
    largeExposurePct: 10, // a single borrower above this % of equity is a large exposure
    sectorConcentrationPct: 25, // one sector above this % of the loan portfolio is a concentration
  },
  // What the Bank of Ghana return asks about the company and is not recorded anywhere else.
  bog: {
    proprietor: '',
    membershipNo: '', // MCAG membership / licence number
    town: '',
    region: '',
    digitalAddress: '',
    boardMeetings: 0, // held in the period
    staff: [], // management and staff, for the staff sheet: [{ name, designation, qualification, appointed, phone, card, management }]; payroll fills in the rest
    committee: [], // advisory committee: [{ name, designation, qualification, appointed, phone, card, meetings }]
  },
});

/** The regions of Ghana, spelt as in the Bank of Ghana return. */
export const REGIONS = ['Ahafo', 'Ashanti', 'Bono', 'Bono East', 'Central', 'Eastern', 'Greater Accra', 'North-East', 'Northern', 'Oti', 'Savannah', 'Upper East', 'Upper West', 'Volta', 'Western', 'Western North'];

export const WHT_CATEGORIES = ['NONE', 'GOODS', 'WORKS', 'SERVICES', 'RENT_RESIDENTIAL', 'RENT_COMMERCIAL'];
export const ASSET_CATEGORIES = { FURNITURE: '1500', EQUIPMENT: '1500', VEHICLE: '1510', COMPUTER: '1520', BUILDING: '1530', OTHER: '1500' };

const r = (x) => String(x ?? 0);

/** PAYE on a month's chargeable income. */
export function computePaye(taxable, bands = DEFAULT_PAYE_BANDS) {
  let left = Math.max(0, taxable);
  let tax = 0;
  for (const [width, ratePct] of bands) {
    const slice = width == null ? left : Math.min(left, width);
    tax += percentOf(slice, r(ratePct));
    left -= slice;
    if (left <= 0) break;
  }
  return tax;
}

/**
 * One employee's payslip for a month.
 *   gross       = basic + all allowances
 *   SSNIT       = % of basic (capped), employee share deducted before tax
 *   taxable     = basic + taxable allowances − employee SSNIT
 *   net         = gross − employee SSNIT − PAYE − other deductions
 */
export function computePayslip({ basicSalary, allowances = [], deductions = [], ssnitExempt = false }, payroll = DEFAULT_FINANCE_SETTINGS.payroll) {
  const basic = basicSalary;
  const allowanceTotal = allowances.reduce((a, x) => a + (x.amount ?? 0), 0);
  const taxableAllowances = allowances.filter((x) => x.taxable !== false).reduce((a, x) => a + (x.amount ?? 0), 0);
  const insurable = Math.min(basic, payroll.ssnitCeiling ?? basic);
  const ssnitEmployee = ssnitExempt ? 0 : percentOf(insurable, r(payroll.ssnitEmployeePct));
  const ssnitEmployer = ssnitExempt ? 0 : percentOf(insurable, r(payroll.ssnitEmployerPct));
  const total = ssnitEmployee + ssnitEmployer;
  const tier1 = ssnitExempt ? 0 : Math.min(total, percentOf(insurable, r(payroll.tier1Pct)));
  const tier2 = total - tier1;
  const taxable = Math.max(0, basic + taxableAllowances - ssnitEmployee);
  const paye = computePaye(taxable, payroll.payeBands);
  const otherDeductions = deductions.reduce((a, x) => a + (x.amount ?? 0), 0);
  const gross = basic + allowanceTotal;
  return { basic, gross, ssnitEmployee, ssnitEmployer, tier1, tier2, taxable, paye, otherDeductions, net: gross - ssnitEmployee - paye - otherDeductions };
}

/** VAT and levies on a bill's subtotal (all on the same base, as from 2026). */
export function computeBillTaxes(subtotal, codes, rates = DEFAULT_FINANCE_SETTINGS.tax.rates) {
  const taxes = rates.filter((t) => codes.includes(t.code)).map((t) => ({ code: t.code, name: t.name, ratePct: t.ratePct, amount: percentOf(subtotal, r(t.ratePct)) }));
  return { taxes, taxTotal: taxes.reduce((a, t) => a + t.amount, 0) };
}

/** Withholding tax on a payment to a supplier (on the amount before VAT), or 0 below the threshold. */
export function computeWithholding(amountExVat, category, tax = DEFAULT_FINANCE_SETTINGS.tax) {
  const ratePct = tax.wht?.[category] ?? 0;
  if (!ratePct || amountExVat <= (tax.whtThreshold ?? 0)) return { ratePct: 0, amount: 0 };
  return { ratePct, amount: percentOf(amountExVat, r(ratePct)) };
}

const monthsBetween = (from, to) => {
  const [fy, fm] = from.split('-').map(Number);
  const [ty, tm] = to.split('-').map(Number);
  return (ty - fy) * 12 + (tm - fm);
};
const monthEnd = (iso) => {
  const [y, m] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
};

/**
 * Depreciation due on an asset from where it was last depreciated up to `through` (a month-end), whole months.
 * The month of acquisition counts as a full month. Never takes the book value below the residual value.
 *   Straight line      (cost − residual) / useful life, each month
 *   Reducing balance   book value × annual rate / 12, each month
 */
export function depreciationDue(asset, through) {
  if (asset.status !== 'ACTIVE') return { months: 0, amount: 0 };
  const start = asset.depreciatedThrough ?? null;
  const firstMonth = start ? monthsBetween(asset.acquisitionDate, start) + 1 : 0; // months already charged
  const lastMonth = monthsBetween(asset.acquisitionDate, monthEnd(through)) + 1; // months up to `through`
  const months = Math.max(0, lastMonth - firstMonth);
  const depreciable = asset.cost - (asset.residualValue ?? 0);
  const accumulated = asset.accumulatedDepreciation ?? 0;
  if (asset.method !== 'REDUCING_BALANCE') {
    // Cumulative so rounding never drifts: after n months the total is depreciable × n / life.
    const target = Math.min(depreciable, Math.round((depreciable * lastMonth) / Math.max(1, asset.usefulLifeMonths)));
    return { months, amount: months ? Math.max(0, target - accumulated) : 0, through: monthEnd(through) };
  }
  let book = asset.cost - accumulated;
  let amount = 0;
  for (let i = 0; i < months; i++) {
    const room = book - (asset.residualValue ?? 0);
    if (room <= 0) break;
    const charge = Math.round((book * Number(asset.ratePct ?? 0)) / 1200);
    const c = Math.min(charge, room);
    amount += c;
    book -= c;
  }
  return { months, amount, through: monthEnd(through) };
}
