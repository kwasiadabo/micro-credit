/** Finance settings (tax rates, payroll statutory rates, prudential minimums): saved values over the defaults. */
import { DEFAULT_FINANCE_SETTINGS } from '@mc/shared';
import { audit } from '../../lib/audit.js';
import { bookSettings } from '../accounting/gl.service.js';

const merge = (base, over) => {
  if (!over || typeof over !== 'object' || Array.isArray(over)) return over ?? base;
  const out = { ...base };
  for (const [k, v] of Object.entries(over)) out[k] = base && typeof base[k] === 'object' && !Array.isArray(base[k]) ? merge(base[k], v) : v;
  return out;
};

export async function financeSettings(transaction) {
  const s = await bookSettings(transaction);
  return merge(structuredClone(DEFAULT_FINANCE_SETTINGS), s.financeSettings ?? {});
}

export async function updateFinanceSettings(req, patch) {
  const s = await bookSettings();
  const next = merge(await financeSettings(), patch);
  await s.update({ financeSettings: next });
  await audit(req, 'finance.settings', 'Setting', 1, patch);
  return next;
}
