/** Compliance settings (affordability limit, credit-check rule, CTR threshold, two-step sign-in roles). */
import { DEFAULT_COMPLIANCE_SETTINGS } from '@mc/shared';
import { audit } from '../../lib/audit.js';
import { bookSettings } from '../accounting/gl.service.js';

export async function complianceSettings(transaction) {
  const s = await bookSettings(transaction);
  return { ...structuredClone(DEFAULT_COMPLIANCE_SETTINGS), ...(s.complianceSettings ?? {}) };
}

export async function updateComplianceSettings(req, patch) {
  const s = await bookSettings();
  const next = { ...(await complianceSettings()), ...patch };
  await s.update({ complianceSettings: next });
  (await import('../../lib/sessions.js')).forgetIdleSetting();
  await audit(req, 'compliance.settings', 'Setting', 1, patch);
  return next;
}
