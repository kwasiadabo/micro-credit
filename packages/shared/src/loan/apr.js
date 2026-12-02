/**
 * Cost-of-credit disclosure (Bank of Ghana consumer-protection rules expect the annual percentage rate
 * and the total cost of credit to be shown before a customer signs).
 *
 * The rate is the one that makes what the customer receives equal, in today's money, to what they pay
 * back on the actual dates (internal rate of return on a daily basis, like XIRR). Fees taken up front
 * reduce what is received, so they raise the rate even though they are not "interest".
 */

const DAY = 86_400_000;
const days = (from, to) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY);

/** Daily rate d with Σ flowₖ·(1+d)^(−tₖ) = 0. Flows: [{ date, amount }] (+ received, − paid, from the customer's side). */
export function dailyIrr(flows) {
  const t0 = flows[0].date;
  const pts = flows.map((f) => ({ t: days(t0, f.date), a: f.amount }));
  const npv = (d) => pts.reduce((s, p) => s + p.a * (1 + d) ** -p.t, 0);
  let lo = -0.99;
  let hi = 0.05; // 5% a day ≈ 5.4 million % a year: well beyond any real loan
  let fLo = npv(lo);
  const fHi = npv(hi);
  if (Math.sign(fLo) === Math.sign(fHi)) return fHi > 0 && fLo > 0 ? null : 0;
  for (let k = 0; k < 200; k += 1) {
    const mid = (lo + hi) / 2;
    const f = npv(mid);
    if (Math.abs(f) < 1e-7 || hi - lo < 1e-14) return mid;
    if (Math.sign(f) === Math.sign(fLo)) {
      lo = mid;
      fLo = f;
    } else hi = mid;
  }
  return (lo + hi) / 2;
}

const PERIODS_PER_YEAR = { DAILY: 365, WEEKLY: 52, BIWEEKLY: 26, MONTHLY: 12 };
const round2 = (x) => Math.round(x * 100) / 100;

/**
 * schedule: the result of buildSchedule(); processingFee: the company-wide fee paid before approval (minor).
 * Returns amounts in minor units and rates in percent (2 decimals):
 *   amountReceived     what the customer actually gets (principal − deducted fees − fees paid at disbursement − processing fee)
 *   totalRepayable     sum of all instalments
 *   totalCostOfCredit  everything paid beyond the principal: interest, every charge and the processing fee
 *   apr                annual percentage rate (nominal: the periodic rate × periods in a year)
 *   effectiveAnnualRate the same cost compounded over a year
 */
export function costOfCredit(schedule, { disbursementDate, processingFee = 0, frequency } = {}) {
  const principal = schedule.totals.principal;
  const amountReceived = schedule.netDisbursement - schedule.charges.upfrontPaid - processingFee;
  const totalRepayable = schedule.totals.repayable;
  const totalCostOfCredit = schedule.totals.costOfCredit + processingFee;
  const flows = [{ date: disbursementDate, amount: amountReceived }, ...schedule.rows.map((r) => ({ date: r.dueDate, amount: -r.totalDue }))];
  const d = dailyIrr(flows);
  const m = PERIODS_PER_YEAR[frequency] ?? 12;
  const result = { principal, amountReceived, totalRepayable, totalCostOfCredit, processingFee, apr: null, effectiveAnnualRate: null, instalments: schedule.rows.length };
  if (d == null) return result;
  result.effectiveAnnualRate = round2(((1 + d) ** 365 - 1) * 100);
  result.apr = round2(m * ((1 + d) ** (365 / m) - 1) * 100);
  return result;
}
