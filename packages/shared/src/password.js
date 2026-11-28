/**
 * Password policy shared by the API (enforced) and the web app (shown as hints).
 * Long passphrases beat complexity rules; we require length plus letters and digits, and reject the
 * most common choices and anything containing the user's own email name.
 */
export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_HINT = `At least ${PASSWORD_MIN_LENGTH} characters, with letters and numbers. Avoid your name or email.`;

const COMMON = new Set([
  'password1', 'password12', 'password123', 'passw0rd', 'passw0rd1', 'passw0rd!', 'p@ssw0rd', 'p@ssword1', 'qwerty123', 'qwertyuiop',
  'abc123456', 'abcd1234', '123456789a', 'a123456789', 'iloveyou1', 'welcome1', 'welcome123', 'admin123', 'admin@123', 'admin@12345',
  'administrator', 'letmein1', 'changeme1', 'microcredit', 'microcredit1', 'ghana12345', 'accra12345',
]);

/** Returns an error message, or null when the password is acceptable. */
export function passwordProblem(password, { email } = {}) {
  const p = String(password ?? '');
  if (p.length < PASSWORD_MIN_LENGTH) return `Password must be at least ${PASSWORD_MIN_LENGTH} characters`;
  if (p.length > 128) return 'Password must be at most 128 characters';
  if (!/[A-Za-z]/.test(p) || !/\d/.test(p)) return 'Password must contain both letters and numbers';
  if (COMMON.has(p.toLowerCase())) return 'This password is too common — choose another';
  const name = String(email ?? '').split('@')[0].toLowerCase();
  if (name.length >= 3 && p.toLowerCase().includes(name)) return 'Password must not contain your username';
  return null;
}
