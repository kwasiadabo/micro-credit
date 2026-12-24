/** Morning review text: yesterday's reversals and suspicious activity, to head office; nothing on a quiet day. */
import { describe, expect, it } from 'vitest';
import { AuditLog, SmsMessage, User } from '../src/models/index.js';
import { morningReview, reviewText } from '../src/modules/audit/daily-review.js';

describe('morning review text', () => {
  it('sums up a day of reversals and suspicious activity, once, and stays quiet on a quiet day', async () => {
    const admin = await User.findOne({ where: { email: 'admin@microcredit.local' } });
    // A weekday well in the past, so nothing else in the test data falls on it.
    const base = new Date(Date.now() - 900 * 86_400_000);
    while ([0, 6].includes(base.getUTCDay())) base.setUTCDate(base.getUTCDate() - 1);
    const day = base.toISOString().slice(0, 10);
    const quiet = new Date(base.getTime() - 7 * 86_400_000).toISOString().slice(0, 10);

    await AuditLog.create({ userId: admin.id, action: 'repayment.reverse', entityType: 'Loan', entityId: '999998', details: { receiptNo: 'RC-REVIEW', amount: 35_000, reason: 'Wrong loan' }, createdAt: new Date(`${day}T10:00:00Z`) });
    await AuditLog.create({ userId: admin.id, action: 'repayment.reverse', entityType: 'Loan', entityId: '999998', details: { receiptNo: 'RC-REVIEW2', amount: 15_000, reason: 'Typed twice' }, createdAt: new Date(`${day}T22:30:00Z`) });

    const text = await reviewText(day);
    expect(text).toMatch(/2 payments reversed \(GHS 500\.00\)/);
    expect(text).toMatch(/Suspicious activity: \d+ to look at first/); // 22:30 is outside working hours
    expect(text).toMatch(/See SikaDesk, Audit log\.$/);

    const phone = admin.phone;
    await admin.update({ phone: '0244000111' });
    try {
      const sent = await morningReview(day);
      expect(sent.texts).toBeGreaterThanOrEqual(1);
      const msg = await SmsMessage.findOne({ where: { dedupeKey: `review:${day}:${admin.id}` } });
      expect(msg).toMatchObject({ event: 'REVIEW', body: text });
      await morningReview(day);
      expect(await SmsMessage.count({ where: { dedupeKey: `review:${day}:${admin.id}` } }), 'sent once').toBe(1);
      // A quiet day sends nothing, unless reversals are waiting for approval.
      const quietText = await reviewText(quiet);
      if (quietText) expect(quietText).toMatch(/waiting for approval/);
      else expect((await morningReview(quiet)).texts).toBe(0);
    } finally {
      await admin.update({ phone });
    }
  });
});
