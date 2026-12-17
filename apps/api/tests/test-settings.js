// Run by global-setup after seeding. Most tests pay out a loan and take a payment the same day, before the first
// instalment is due, so the "repayments only once due" rule is off for them; operations.test.js turns it on to test it.
// Most tests also lend to customers whose KYC isn't verified and who have no consent recorded, so "KYC before a loan" and
// "consent before a loan" are off; upfront.test.js and kyc.test.js test them. They pay out without recording the
// customer's acceptance of the terms, so "acceptance before payout" is off; acceptance.test.js tests it.
// And they reverse, restructure and write off directly, so the second approver is off; requests.test.js tests it.
// Sessions are not timed out for being idle (a long suite would outlast them); sessions.test.js tests it.
// Texts are sent whatever the time of day the tests run, so the SMS quiet hours are off; arrears.test.js tests them.
import { sequelize } from '../src/models/index.js';
import { bookSettings } from '../src/modules/accounting/gl.service.js';

const s = await bookSettings();
await s.update({
  opsSettings: { ...(s.opsSettings ?? {}), repayments: { onlyWhenDue: false }, sms: { ...(s.opsSettings?.sms ?? {}), quietHours: { enabled: false, from: '20:00', to: '07:00' } }, approvals: { ...(s.opsSettings?.approvals ?? {}), secondApprover: false } },
  complianceSettings: { ...(s.complianceSettings ?? {}), kycBeforeLoan: false, consentBeforeLoan: false, acceptanceBeforePayout: false, idleTimeoutMinutes: 0 },
});
await sequelize.close();
