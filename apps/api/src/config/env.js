import './load-env.js';
import { z } from 'zod';

const bool = (fallback) => z.enum(['true', 'false']).default(fallback ? 'true' : 'false').transform((v) => v === 'true');

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'staging', 'production']).default('development'),
  PORT: z.coerce.number().int().default(4100),
  // Interface to listen on. 127.0.0.1 in development (phones reach the API through the web dev server);
  // 0.0.0.0 inside a container behind a reverse proxy.
  HOST: z.string().default('127.0.0.1'),
  // Express 'trust proxy': which hops may set X-Forwarded-For. 'loopback' = only the local web server/proxy.
  TRUST_PROXY: z.string().default('loopback'),
  WEB_ORIGIN: z.string().default('http://localhost:5174'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  // Software vendor (Variable-X Solutions): support fee per loan and where the monthly bill is paid.
  VENDOR_NAME: z.string().default('Variable-X Solutions'),
  VENDOR_MOMO_NUMBER: z.string().default('0500008001'),
  VENDOR_ADDRESS: z.string().default('No. 2 Saxel Street, Tesano, Accra'),
  // The vendor's phone: a text when a company pays a bill.
  VENDOR_ALERT_PHONE: z.string().optional(),
  // Paystack (Variable-X's account): bills are paid through it. Unset: paying is off.
  PAYSTACK_SECRET_KEY: z.string().regex(/^sk_(test|live)_\w+$/, 'must be a Paystack secret key (sk_test_… or sk_live_…)').optional(),
  // Paystack's charge on Variable-X's account, in percent (e.g. 1.95), added to each payment so the vendor receives the whole bill.
  PAYSTACK_CHARGE_PCT: z.coerce.number().min(0).max(10).optional(),
  // The email Paystack sends the company's payment receipt to (default: the company's email in Settings).
  PAYSTACK_EMAIL: z.string().email().optional(),
  TOTP_ENCRYPTION_KEY: z.string().min(32).optional(), // encrypts two-step sign-in secrets; default: derived from JWT_SECRET
  JWT_EXPIRES_IN: z.string().default('8h'),
  DB_HOST: z.string(),
  DB_PORT: z.coerce.number().int().default(1433),
  DB_NAME: z.string(),
  DB_USER: z.string(),
  DB_PASSWORD: z.string(),
  DB_ENCRYPT: bool(true),
  DB_TRUST_SERVER_CERT: bool(false),
  DB_LOGGING: bool(false),
  REDIS_URL: z.string().default('redis://localhost:6379'),
  EOD_CRON: z.string().default('0 30 23 * * *'),
  TZ_BUSINESS: z.string().default('Africa/Accra'),
  UPLOAD_DIR: z.string().default('uploads'),
  RATE_LIMIT_AUTH: z.coerce.number().int().positive().default(20),
  RATE_LIMIT_API: z.coerce.number().int().positive().default(600), // per IP per minute
  // Only for an in-house pilot on a private network without a domain/HTTPS. Never on the internet.
  ALLOW_INSECURE_HTTP: bool(false),
  // "Ask SikaDesk" analytics assistant (Claude). Off until an Anthropic API key is set.
  ANTHROPIC_API_KEY: z.string().optional(),
  AI_MODEL: z.string().default('claude-opus-5-5'),
  AI_EFFORT: z.enum(['low', 'medium', 'high', 'xhigh', 'max']).default('medium'),
  AI_MONTHLY_BUDGET_USD: z.coerce.number().min(0).default(100), // whole company; questions stop when reached
  AI_DAILY_QUESTIONS: z.coerce.number().int().min(1).default(80), // per user
  // Sikaba, the guide to using the app (answers from the built-in manual). Shares the company's monthly AI budget.
  SIKABA_EFFORT: z.enum(['low', 'medium', 'high', 'xhigh', 'max']).default('low'),
  SIKABA_DAILY_QUESTIONS: z.coerce.number().int().min(1).default(60), // per user
  // SMS: 'log' records messages without sending (default until a provider account is set up).
  SMS_PROVIDER: z.enum(['log', 'nalo', 'hubtel', 'mnotify', 'arkesel']).default('log'),
  SMS_SENDER_ID: z.string().max(11).default('FTG'),
  SMS_API_KEY: z.string().optional(), // mNotify / Arkesel key, or Hubtel client id
  SMS_API_SECRET: z.string().optional(), // Hubtel client secret
  SMS_DELIVERY_URL: z.string().optional(), // public https address for delivery reports (default: WEB_ORIGIN)
  // Nalo Solutions: an auth key (preferred), or the account username and password.
  NALO_AUTH_KEY: z.string().optional(),
  NALO_USERNAME: z.string().optional(),
  NALO_PASSWORD: z.string().optional(),
  NALO_BASE_URL: z.string().url().default('https://sms.nalosolutions.com/smsbackend/Resl_Nalo'),
  // How numbers are sent to Nalo. Tested on 2026-12-03: messages to 233XXXXXXXXX were accepted (1701) but never
  // delivered, while 0XXXXXXXXX arrived, so the Ghana local form is the default.
  // get: GET {host}/clientapi/{prefix}/send-message/ (delivery reports via callback_url); json: POST {base}/send-message/
  NALO_API: z.enum(['get', 'json']).default('get'),
  NALO_NUMBER_FORMAT: z.enum(['local', 'international']).default('local'),
  // The SikaDesk plan billed by Variable-X each month (price bands in @mc/shared plans.js). Set only what was agreed:
  //   PLAN_PRICE         a monthly price agreed with the company (GH¢; Enterprise, over 1,500 active loans), else the band's
  //   PLAN_DISCOUNT_PCT  a discount on it (e.g. 30 for a founding customer)
  //   SMS_ALLOWANCE      texts included every month, if not the band's
  //   SMS_EXTRA_RATE     GH¢ per text above the allowance, added to the bill
  PLAN_PRICE: z.preprocess((v) => (v === '' ? undefined : v), z.coerce.number().min(0).max(1_000_000).optional()),
  PLAN_DISCOUNT_PCT: z.coerce.number().min(0).max(100).default(0),
  SMS_ALLOWANCE: z.preprocess((v) => (v === '' ? undefined : v), z.coerce.number().int().min(0).optional()),
  SMS_EXTRA_RATE: z.coerce.number().min(0.01).max(1).default(0.05),
  // MTN MoMo API (collections and disbursements). 'off' hides it; 'mock' simulates it for testing.
  MOMO_MODE: z.enum(['off', 'mock', 'sandbox', 'production']).default('off'),
  MOMO_BASE_URL: z.string().optional(), // default: sandbox or production host for the mode
  MOMO_TARGET_ENV: z.string().optional(), // 'sandbox' or 'mtnghana'
  MOMO_CURRENCY: z.string().length(3).optional(), // EUR in the sandbox, GHS in production
  MOMO_COLLECTION_KEY: z.string().optional(), // Ocp-Apim-Subscription-Key of the Collections product
  MOMO_COLLECTION_USER: z.string().optional(),
  MOMO_COLLECTION_API_KEY: z.string().optional(),
  MOMO_DISBURSEMENT_KEY: z.string().optional(),
  MOMO_DISBURSEMENT_USER: z.string().optional(),
  MOMO_DISBURSEMENT_API_KEY: z.string().optional(),
  MOMO_CALLBACK_URL: z.string().optional(), // https://<domain>/api/v1/momo/callback (same domain as the API user)
  // Automatic backups, run by the worker. SQL Server writes the database backup into BACKUP_SQL_DIR (the folder
  // as SQL Server sees it); the worker sees the same folder as BACKUP_DIR, adds the uploaded files and copies
  // both off the server when BACKUP_S3_BUCKET is set.
  BACKUP_ENABLED: bool(false),
  BACKUP_CRON: z.string().default('0 15 1 * * *'), // 01:15 daily (TZ_BUSINESS)
  BACKUP_SQL_DIR: z.string().default('/var/opt/mssql/backup'),
  BACKUP_DIR: z.string().default('/backups'),
  BACKUP_KEEP_DAYS: z.coerce.number().int().min(1).max(365).default(14), // on the server
  BACKUP_S3_ENDPOINT: z.string().url().optional(), // empty = AWS S3; otherwise e.g. https://<account>.r2.cloudflarestorage.com
  BACKUP_S3_REGION: z.string().default('auto'),
  BACKUP_S3_BUCKET: z.string().optional(),
  BACKUP_S3_PREFIX: z.string().default('sikadesk/'),
  BACKUP_S3_ACCESS_KEY_ID: z.string().optional(),
  BACKUP_S3_SECRET_ACCESS_KEY: z.string().optional(),
  BACKUP_S3_FORCE_PATH_STYLE: bool(false), // true for MinIO and most self-hosted S3
  BACKUP_ENCRYPTION_KEY: z.string().min(32).optional(), // copies off the server are encrypted with it (AES-256-GCM); keep it safe and apart from the backups
  BACKUP_S3_KEEP_DAYS: z.coerce.number().int().min(0).max(3650).default(90), // off the server; 0 = never delete
});

// Compose passes unset optional settings as empty strings: treat those as not set.
// Tests never use a developer's Paystack account (they set a stand-in themselves).
const raw = Object.fromEntries(Object.entries(process.env).filter(([k, v]) => !(v === '' && /^(SMS|MOMO|NALO|VENDOR|SOFTWARE|TOTP|BACKUP|PLAN|PAYSTACK)_/.test(k)) && !(process.env.NODE_ENV === 'test' && k.startsWith('PAYSTACK_'))));
const parsed = schema.safeParse(raw);
if (!parsed.success) {
  console.error('Invalid environment configuration', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

const env = { ...parsed.data };
env.isProd = env.NODE_ENV === 'production';
env.isTest = env.NODE_ENV === 'test';

// Production must not run with development shortcuts.
if (env.isProd) {
  const problems = [];
  if (/change-me|secret|password|example|generate|openssl/i.test(env.JWT_SECRET) || new Set(env.JWT_SECRET).size < 16) problems.push('JWT_SECRET looks like a placeholder; generate one with `openssl rand -base64 48`');
  if (!env.DB_ENCRYPT) problems.push('DB_ENCRYPT must be true (encrypt database traffic)');
  // A self-signed database certificate is acceptable only for a database container on the same private
  // Docker network (bare service name such as "mssql"); any other host must present a verifiable certificate.
  const containerDb = /^[a-z0-9_-]+$/i.test(env.DB_HOST) && env.DB_HOST !== 'localhost';
  if (env.DB_TRUST_SERVER_CERT && !containerDb) problems.push('DB_TRUST_SERVER_CERT must be false for a database outside this Docker network (verify its certificate)');
  if (!env.WEB_ORIGIN.split(',').every((o) => o.startsWith('https://')) && !env.ALLOW_INSECURE_HTTP) problems.push('WEB_ORIGIN must be https:// (set ALLOW_INSECURE_HTTP=true only for a private-network pilot)');
  if (env.DB_USER.toLowerCase() === 'sa') problems.push('DB_USER must be a least-privilege application login, not sa');
  if (problems.length) {
    console.error('Refusing to start in production:\n - ' + problems.join('\n - '));
    process.exit(1);
  }
  // Two-step secrets are encrypted with TOTP_ENCRYPTION_KEY, or a key derived from JWT_SECRET when it is not set.
  // Warn, but still start: running sites already hold secrets sealed with the derived key, and changing the key
  // would make every enrolled authenticator stop working. Set it only on a new site, or together with a plan to
  // have everyone set up two-step sign-in again.
  if (!env.TOTP_ENCRYPTION_KEY) {
    console.warn('WARNING: TOTP_ENCRYPTION_KEY is not set. Two-step sign-in secrets are encrypted with a key derived from JWT_SECRET, so anyone who learns JWT_SECRET can also read them. On a new installation set TOTP_ENCRYPTION_KEY (openssl rand -base64 48) before anyone turns on two-step sign-in.');
  }
}
export default env;
