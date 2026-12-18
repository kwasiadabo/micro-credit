/**
 * The company's texts: its SikaDesk plan includes a number every month (the price band's, or SMS_ALLOWANCE).
 * Texts never stop when they run out: each text above the month's allowance is added to the next month's bill from
 * Variable-X at SMS_EXTRA_RATE (GH¢0.05 unless agreed otherwise), on the same invoice as the plan (modules/vendor).
 *
 * A long message counts as two or more texts (smsParts, recorded on each message when it is sent). Included texts
 * are for the calendar month.
 */
import { Op, fn, col } from 'sequelize';
import { SmsMessage } from '../../models/index.js';
import { monthPlan } from '../vendor/plan.js';

/** Below this share of the month's included texts left, administrators are warned. */
const LOW_SHARE = 0.1;

const monthBounds = (period) => {
  const y = Number(period.slice(0, 4));
  const m = Number(period.slice(5, 7));
  return { from: new Date(Date.UTC(y, m - 1, 1)), to: new Date(Date.UTC(y, m, 1)) };
};
const thisPeriod = () => new Date().toISOString().slice(0, 7);

/** Texts sent in a month (messages sent before parts were recorded count as one each). */
export async function textsSent(period) {
  const { from, to } = monthBounds(period);
  const [row] = await SmsMessage.findAll({
    attributes: [[fn('SUM', fn('COALESCE', col('parts'), 1)), 'used']],
    // Texts to the software vendor about its own bills are not the company's: they don't use its allowance.
    where: { status: 'SENT', sentAt: { [Op.gte]: from, [Op.lt]: to }, [Op.or]: [{ event: null }, { event: { [Op.ne]: 'VENDOR_ALERT' } }] },
    raw: true,
  });
  return Number(row?.used ?? 0);
}

/**
 * A month's texts: included, sent, and the extra ones above the allowance with what they cost (pesewas).
 * `plan` (its texts and rate) is the month's plan when the caller already has it.
 */
export async function textsFor(period = thisPeriod(), plan = null) {
  const { texts: allowance, rate } = plan ?? (await monthPlan(period));
  const used = await textsSent(period);
  const extra = Math.max(used - allowance, 0);
  const includedLeft = Math.max(allowance - used, 0);
  return {
    period,
    limited: true,
    allowance,
    used,
    includedLeft,
    extra,
    rate,
    extraCost: extra * rate,
    low: includedLeft > 0 && includedLeft < Math.max(allowance * LOW_SHARE, 1),
    over: extra > 0,
  };
}
