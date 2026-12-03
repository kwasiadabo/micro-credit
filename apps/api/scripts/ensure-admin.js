/**
 * Break-glass admin access, run on every deploy (Dokploy / docker compose "migrate" step).
 *
 * Does nothing unless ADMIN_PASSWORD_RESET is set. When it is, the administrator SEED_ADMIN_EMAIL
 * gets that password (the account is created if it doesn't exist), is re-activated and unlocked,
 * its two-step sign-in is removed (a lost phone), all of its sessions are signed out, and the administrator must
 * choose their own password at the next sign-in (the reset one is readable in the environment). Remove ADMIN_PASSWORD_RESET from the environment once you
 * can sign in. Leaving it set is harmless between deploys (an unchanged password is not reset again)
 * but it means anyone who can read the environment knows the admin password.
 *
 *   ADMIN_PASSWORD_RESET='new-strong-password' node scripts/ensure-admin.js
 */
import argon2 from 'argon2';
import { passwordProblem } from '@mc/shared';
import { audit } from '../src/lib/audit.js';
import { User, sequelize } from '../src/models/index.js';

const password = process.env.ADMIN_PASSWORD_RESET;
if (!password) process.exit(0);

const email = (process.env.SEED_ADMIN_EMAIL || '').trim().toLowerCase();
if (!email) {
  console.error('ADMIN_PASSWORD_RESET is set but SEED_ADMIN_EMAIL is empty: set the admin email too');
  process.exit(1);
}
const problem = password.length < 12 ? 'must be at least 12 characters' : password === 'Admin@12345' ? 'must not be the development password' : passwordProblem(password, { email });
if (problem) {
  console.error(`ADMIN_PASSWORD_RESET is too weak: ${problem}`);
  process.exit(1);
}

const deploy = { user: null, ip: 'deploy' }; // audit entries made by this script
try {
  const user = await User.unscoped().findOne({ where: { email } });
  if (!user) {
    const created = await User.create({ name: 'System Administrator', email, role: 'ADMIN', active: true, passwordHash: await argon2.hash(password), mustChangePassword: true });
    await audit(deploy, 'auth.admin_password_reset', 'User', created.id, { email, created: true });
    console.log(`Admin account ${email} created with ADMIN_PASSWORD_RESET. Sign in, then remove ADMIN_PASSWORD_RESET from the environment.`);
  } else if (user.active && user.role === 'ADMIN' && !user.lockedUntil && (await argon2.verify(user.passwordHash, password).catch(() => false))) {
    console.log(`Admin ${email} already uses ADMIN_PASSWORD_RESET; nothing to change. Remove the setting once you can sign in.`);
  } else {
    await user.update({ passwordHash: await argon2.hash(password), role: 'ADMIN', active: true, failedLoginCount: 0, lockedUntil: null, passwordChangedAt: new Date(), sessionVersion: user.sessionVersion + 1, totpEnabled: false, totpSecret: null, totpRecoveryCodes: null, totpEnabledAt: null, mustChangePassword: true });
    await audit(deploy, 'auth.admin_password_reset', 'User', user.id, { email });
    console.log(`Admin ${email}: password reset from ADMIN_PASSWORD_RESET, account unlocked, two-step sign-in removed (set it up again after signing in). Sign in, then remove ADMIN_PASSWORD_RESET from the environment.`);
  }
} finally {
  await sequelize.close();
}
