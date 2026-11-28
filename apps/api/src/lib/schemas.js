import { z } from 'zod';
import { toMinor } from '@mc/shared';

export const MAX_MINOR = 100_000_000_000; // GHS 1,000,000,000.00

/** Money arrives from clients as a major-unit decimal ("150.50" or 150.5) and is converted to pesewas. */
export const moneyInput = z
  .union([z.string(), z.number()])
  .transform((v, ctx) => {
    try {
      const m = toMinor(v);
      // Non-negative and capped (GHS 1 billion) so amounts stay exact integers and absurd values are refused.
      if (m < 0 || m > MAX_MINOR) throw new Error();
      return m;
    } catch {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Enter a valid amount' });
      return z.NEVER;
    }
  });
export const positiveMoney = moneyInput.refine((v) => v > 0, 'Amount must be greater than zero');
export const rateInput = z.union([z.string(), z.number()]).transform(String).refine((v) => /^\d+(\.\d{1,6})?$/.test(v), 'Enter a valid rate');
export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
export const idParam = z.object({ id: z.coerce.number().int().positive() });
export const optionalString = (max = 255) => z.string().trim().max(max).optional().nullable().transform((v) => (v === '' ? null : v));
