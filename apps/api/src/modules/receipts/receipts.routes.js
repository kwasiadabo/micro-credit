/**
 * Receipt register: every receipt issued, in one searchable list — loan repayments (including early settlements
 * and recoveries), registration fee and collateral payments, and group payments. Each row says where its PDF is,
 * so it can be viewed, printed or downloaded at any time. Members' shares of a group payment are not listed
 * separately: the group receipt is the one the group was given (each share still prints from its loan page).
 */
import { Router } from 'express';
import { z } from 'zod';
import { QueryTypes } from 'sequelize';
import { requirePermission, scopeWhere } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler, ok } from '../../lib/response.js';
import { isoDate } from '../../lib/schemas.js';
import { pageMeta, pageQuery } from '../../lib/pagination.js';
import { sequelize } from '../../models/index.js';

const router = Router();
export const RECEIPT_KINDS = ['REPAYMENT', 'UPFRONT', 'GROUP'];

const UNION = `
  SELECT CASE WHEN r.isRecovery = 1 THEN 'RECOVERY' ELSE 'REPAYMENT' END AS kind, r.id, r.receiptNo, r.paymentDate AS date, r.amount, r.method,
         r.reversed, r.createdAt, l.id AS loanId, l.loanNo, NULL AS groupLoanId, l.branchId, l.officerId,
         LTRIM(RTRIM(CONCAT(c.firstName, ' ', c.lastName))) AS payer, c.customerNo AS payerNo, c.phone, u.name AS receivedBy
    FROM Repayments r JOIN Loans l ON l.id = r.loanId JOIN Customers c ON c.id = l.customerId LEFT JOIN Users u ON u.id = r.receivedBy
   WHERE r.groupRepaymentId IS NULL
  UNION ALL
  SELECT 'UPFRONT', l.id, l.upfrontReceiptNo, l.upfrontPaidDate, l.processingFee + COALESCE(l.supportFee, 0) + l.collateralAmount - COALESCE(l.collateralAdded, 0), l.upfrontMethod,
         CAST(0 AS BIT), l.upfrontPaidAt, l.id, l.loanNo, NULL, l.branchId, l.officerId,
         LTRIM(RTRIM(CONCAT(c.firstName, ' ', c.lastName))), c.customerNo, c.phone, u.name
    FROM Loans l JOIN Customers c ON c.id = l.customerId LEFT JOIN Users u ON u.id = l.upfrontReceivedBy
   WHERE l.upfrontReceiptNo IS NOT NULL
  UNION ALL
  SELECT 'GROUP', g.id, g.receiptNo, g.paymentDate, g.amount, g.method, g.reversed, g.createdAt, NULL, gl.groupLoanNo, gl.id, gl.branchId, gl.officerId,
         gr.name, gr.groupNo, NULL, u.name
    FROM GroupRepayments g JOIN GroupLoans gl ON gl.id = g.groupLoanId JOIN Groups gr ON gr.id = gl.groupId LEFT JOIN Users u ON u.id = g.receivedBy`;

/** Where each receipt's PDF is served. */
export const receiptPath = (r) => (r.kind === 'UPFRONT' ? `/loans/${r.id}/upfront-receipt` : r.kind === 'GROUP' ? `/group-loans/repayments/${r.id}/receipt` : `/repayments/${r.id}/receipt`);

router.get(
  '/',
  requirePermission('reports.view'),
  validate({
    query: z.object({
      ...pageQuery,
      kind: z.enum([...RECEIPT_KINDS, 'RECOVERY']).optional(),
      from: isoDate.optional(),
      to: isoDate.optional(),
      branchId: z.coerce.number().int().optional(),
      method: z.string().trim().max(20).optional(),
      includeReversed: z.enum(['true', 'false']).default('true'),
    }),
  }),
  asyncHandler(async (req, res) => {
    const q = req.validatedQuery;
    const cond = [];
    const rep = {};
    const scope = scopeWhere(req.user);
    if (scope.branchId !== undefined) { cond.push('x.branchId = :scopeBranch'); rep.scopeBranch = scope.branchId; }
    if (scope.officerId !== undefined) { cond.push('x.officerId = :scopeOfficer'); rep.scopeOfficer = scope.officerId; }
    if (q.branchId) { cond.push('x.branchId = :branchId'); rep.branchId = q.branchId; }
    if (q.kind) { cond.push('x.kind = :kind'); rep.kind = q.kind; }
    if (q.method) { cond.push('x.method = :method'); rep.method = q.method; }
    if (q.from) { cond.push('x.date >= :from'); rep.from = q.from; }
    if (q.to) { cond.push('x.date <= :to'); rep.to = q.to; }
    if (q.includeReversed === 'false') cond.push('x.reversed = 0');
    if (q.q) {
      cond.push('(x.receiptNo LIKE :q OR x.payer LIKE :q OR x.payerNo LIKE :q OR x.loanNo LIKE :q OR x.phone LIKE :q)');
      rep.q = `%${q.q.replace(/[%_[]/g, (m) => `[${m}]`)}%`;
    }
    const where = cond.length ? `WHERE ${cond.join(' AND ')}` : '';
    const [totals] = await sequelize.query(`SELECT COUNT(*) AS n, SUM(CASE WHEN x.reversed = 0 THEN CAST(x.amount AS BIGINT) ELSE 0 END) AS amount FROM (${UNION}) x ${where}`, { replacements: rep, type: QueryTypes.SELECT });
    const rows = await sequelize.query(
      `SELECT x.* FROM (${UNION}) x ${where} ORDER BY x.date DESC, COALESCE(x.createdAt, x.date) DESC, x.receiptNo DESC OFFSET :offset ROWS FETCH NEXT :limit ROWS ONLY`,
      { replacements: { ...rep, offset: (q.page - 1) * q.pageSize, limit: q.pageSize }, type: QueryTypes.SELECT },
    );
    const data = rows.map((r) => ({ ...r, amount: Number(r.amount), reversed: !!r.reversed, pdf: receiptPath(r) }));
    ok(res, data, { ...pageMeta(q, Number(totals.n)), totalAmount: Number(totals.amount ?? 0) });
  }),
);

export default router;
