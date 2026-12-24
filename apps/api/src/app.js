import express from 'express';
import { buildOpenApi } from './lib/openapi.js';
import cors from 'cors';
import helmet from 'helmet';
import pinoHttp from 'pino-http';
import rateLimit from 'express-rate-limit';
import crypto from 'node:crypto';
import env from './config/env.js';
import logger from './lib/logger.js';
import { authenticate, requirePermission } from './middleware/auth.js';
import { idempotency } from './middleware/idempotency.js';
import { sequelize } from './config/database.js';
import { errorHandler, notFoundHandler } from './middleware/error-handler.js';
import authRoutes from './modules/auth/auth.routes.js';
import userRoutes from './modules/users/users.routes.js';
import branchRoutes from './modules/branches/branches.routes.js';
import calendarRoutes from './modules/calendar/calendar.routes.js';
import productRoutes from './modules/products/products.routes.js';
import customerRoutes from './modules/customers/customers.routes.js';
import accountRoutes from './modules/accounts/accounts.routes.js';
import loanRoutes from './modules/loans/loans.routes.js';
import repaymentRoutes from './modules/repayments/repayments.routes.js';
import approvalRequestRoutes from './modules/requests/requests.routes.js';
import receiptRoutes from './modules/receipts/receipts.routes.js';
import reportRoutes from './modules/reports/reports.routes.js';
import dashboardRoutes from './modules/dashboard/dashboard.routes.js';
import auditRoutes from './modules/audit/audit.routes.js';
import eodRoutes from './modules/eod/eod.routes.js';
import bankAccountRoutes from './modules/bank-accounts/bank-accounts.routes.js';
import chequeRoutes from './modules/cheques/cheques.routes.js';
import collectionRoutes from './modules/collections/collections.routes.js';
import arrearsRoutes from './modules/arrears/arrears.routes.js';
import brandingRoutes from './modules/branding/branding.routes.js';
import insightRoutes from './modules/insights/insights.routes.js';
import { groupLoansRouter, groupsRouter } from './modules/groups/groups.routes.js';
import accountingRoutes from './modules/accounting/accounting.routes.js';
import expenseRoutes from './modules/expenses/expenses.routes.js';
import financeRoutes from './modules/finance/finance.routes.js';
import employeesRoutes from './modules/employees/employees.routes.js';
import migrationRoutes from './modules/migration/migration.routes.js';
import opsRoutes, { momoCallbackRouter, smsDeliveryRouter } from './modules/ops/ops.routes.js';
import complianceRoutes from './modules/compliance/compliance.routes.js';
import caseRoutes from './modules/cases/cases.routes.js';
import overpaymentRoutes from './modules/repayments/overpayments.routes.js';
import { reportLog } from './middleware/report-log.js';
import { redactDeliveryPath } from './modules/sms/delivery.js';
import savingsRoutes from './modules/savings/savings.routes.js';
import vendorRoutes, { paystackWebhook } from './modules/vendor/vendor.routes.js';
import rolesRoutes from './modules/roles/roles.routes.js';
import backupRoutes from './modules/backups/backups.routes.js';
import investmentRoutes from './modules/investments/investments.routes.js';
import helpRoutes from './modules/help/help.routes.js';
import sikabaRoutes from './modules/sikaba/sikaba.routes.js';

/** Request logs: the SMS delivery-report address carries a secret in its path, so it is logged without it. */
export const logSerializers = {
  req: (req) => {
    req.url = redactDeliveryPath(req.url);
    return req;
  },
};

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  // Only trusted proxies may supply the client IP; otherwise X-Forwarded-For could be forged to dodge rate limits.
  app.set('trust proxy', /^\d+$/.test(env.TRUST_PROXY) ? Number(env.TRUST_PROXY) : env.TRUST_PROXY);
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(cors({ origin: env.WEB_ORIGIN.split(','), exposedHeaders: ['Content-Disposition', 'X-Document-Title'] }));
  // The raw body is kept for Paystack's webhook, whose signature is over the exact bytes sent.
  app.use(express.json({ limit: '1mb', verify: (req, _res, buf) => { if (req.originalUrl.startsWith('/api/v1/paystack/')) req.rawBody = buf; } }));
  if (!env.isTest) app.use(pinoHttp({ logger, serializers: logSerializers, genReqId: () => crypto.randomUUID(), autoLogging: { ignore: (req) => req.url === '/api/health' || req.url === '/api/ready' } }));

  app.get('/api/health', (_req, res) => res.json({ ok: true })); // process is up (liveness)
  // Ready to serve: the database answers. Used by container health checks and the reverse proxy.
  app.get('/api/ready', async (_req, res) => {
    try {
      await sequelize.query('SELECT 1');
      res.json({ ok: true });
    } catch {
      res.status(503).json({ ok: false });
    }
  });
  // Financial data must not sit in browser or proxy caches.
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
    next();
  });
  // Coarse per-IP ceiling for every API call (sign-in has its own, stricter limiter).
  app.use('/api', rateLimit({ windowMs: 60_000, limit: env.isTest ? 1_000_000 : env.RATE_LIMIT_API, standardHeaders: true, legacyHeaders: false }));
  const v1 = express.Router();
  v1.use('/auth', authRoutes);
  v1.use('/branding', brandingRoutes); // public reads (sign-in page); writes require an administrator
  v1.use('/sms/delivery', smsDeliveryRouter); // SMS delivery reports from the provider (secret in the path)
  v1.use('/momo/callback', momoCallbackRouter); // MTN MoMo callbacks: only trigger a status check with MTN
  v1.use('/paystack/webhook', paystackWebhook); // Paystack: payments to the software vendor (signed; only triggers a check with Paystack)
  v1.use(authenticate);
  v1.use(idempotency); // a save sent twice (Idempotency-Key) is done once
  v1.use(reportLog); // reports viewed and exported go to the audit log
  const business = requirePermission('business.view'); // customers, loans and money: not the IT administrator
  v1.use('/users', userRoutes);
  v1.use('/branches', branchRoutes);
  v1.use('/calendar', calendarRoutes);
  v1.use('/products', productRoutes);
  v1.use('/customers', business, customerRoutes);
  v1.use('/accounts', business, accountRoutes);
  v1.use('/loans', business, loanRoutes);
  v1.use('/repayments', business, repaymentRoutes);
  v1.use('/approval-requests', business, approvalRequestRoutes); // reversals, restructures and write-offs waiting for a second person
  v1.use('/receipts', business, receiptRoutes);
  v1.use('/reports', reportRoutes);
  v1.use('/dashboard', business, dashboardRoutes);
  v1.use('/audit', auditRoutes);
  v1.use('/eod', eodRoutes);
  v1.use('/bank-accounts', bankAccountRoutes);
  v1.use('/cheques', business, chequeRoutes);
  v1.use('/collections', business, collectionRoutes);
  v1.use('/arrears', business, arrearsRoutes);
  v1.use('/insights', insightRoutes);
  v1.use('/groups', business, groupsRouter);
  v1.use('/group-loans', business, groupLoansRouter);
  v1.use('/accounting', accountingRoutes);
  v1.use('/expenses', expenseRoutes); // spending recorded by branch staff and the accountant (payment vouchers)
  v1.use('/finance', financeRoutes);
  v1.use('/employees', employeesRoutes);
  v1.use('/migration', migrationRoutes);
  v1.use('/ops', opsRoutes);
  v1.use('/compliance', complianceRoutes);
  v1.use('/overpayments', business, overpaymentRoutes); // money received beyond what was owed, until refunded
  v1.use('/cases', business, caseRoutes); // complaints, credit bureau disputes, data protection requests, data breaches
  v1.use('/savings', business, savingsRoutes);
  v1.use('/vendor', vendorRoutes);
  v1.use('/roles', rolesRoutes);
  v1.use('/backups', backupRoutes);
  v1.use('/investments', business, investmentRoutes);
  v1.use('/help', helpRoutes); // the manual to download
  v1.use('/sikaba', sikabaRoutes); // the guide to using the app, for everyone signed in
  // The API description, built from the routes above (method, path, validated input, permission).
  let openapi = null;
  v1.get('/openapi.json', (_req, res) => res.json((openapi ??= buildOpenApi(v1))));
  app.use('/api/v1', v1);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
