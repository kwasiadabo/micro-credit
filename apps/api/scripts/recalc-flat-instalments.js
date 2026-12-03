/**
 * Equal instalments for running flat-interest loans (one-off, after the change to how flat loans are split).
 *
 *   node scripts/recalc-flat-instalments.js           # shows what would change; saves nothing
 *   node scripts/recalc-flat-instalments.js --apply   # recalculates and records it in the audit log
 *
 * Totals owed and ledger totals don't change; see src/modules/loans/recalc.service.js.
 */
import { audit } from '../src/lib/audit.js';
import { sequelize } from '../src/models/index.js';
import { recalcFlatLoans } from '../src/modules/loans/recalc.service.js';

const apply = process.argv.includes('--apply');
try {
  const out = await recalcFlatLoans({ apply });
  if (apply) await audit({ user: null, ip: 'script' }, 'loans.recalc_flat_instalments', 'Loan', null, { changed: out.changed.map((c) => c.loanNo), skipped: out.skipped });
  else if (out.changed.length) console.log('\nNothing saved. Run again with --apply to recalculate.');
} finally {
  await sequelize.close();
}
