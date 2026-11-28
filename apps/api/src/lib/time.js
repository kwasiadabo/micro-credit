import env from '../config/env.js';

/** Today's business date (YYYY-MM-DD) in the lender's time zone. */
export function today(tz = env.TZ_BUSINESS) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}
