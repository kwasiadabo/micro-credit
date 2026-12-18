/**
 * The software vendor's bills as a report (screen, PDF, Excel): what Variable-X billed in a period, what was paid
 * and when, what waits for the vendor's confirmation or is still owed, and what is left of a yearly plan paid ahead.
 */
import { Op } from 'sequelize';
import { displayDate } from '@mc/shared';
import { badRequest } from '../../lib/errors.js';
import { today } from '../../lib/time.js';
import { VendorInvoice } from '../../models/index.js';
import { accountTotals, systemAccount } from '../accounting/gl.service.js';
import { invoiceNo, vendorStatus, withAmountDue } from './vendor.service.js';

const monthName = (p) => new Date(`${p}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });
const STATUS = { DUE: 'Not paid', CONFIRMING: 'Paid, waiting for the vendor', PAID: 'Paid', NIL: 'Nothing to pay' };

export const VENDOR_REPORTS = {
  'software-vendor': {
    title: 'Software vendor bills',
    description: 'The SikaDesk bills from Variable-X raised in a period (monthly plan, extra texts, yearly plan), what was paid and when with the vendor\'s receipt numbers, what waits for the vendor to confirm, what is still owed, and the yearly plan paid ahead (Prepaid software subscription).',
    filters: ['from', 'to'],
    permission: 'vendor.billing',
    category: 'Accounting',
    numbered: false,
    async run(_user, f) {
      const to = f.to ?? today();
      const from = f.from ?? `${to.slice(0, 4)}-01-01`;
      if (from > to) throw badRequest('"From" must be on or before "to"');
      const raised = { [Op.gte]: new Date(`${from}T00:00:00Z`), [Op.lt]: new Date(new Date(`${to}T00:00:00Z`).getTime() + 86_400_000) };
      const bills = (await VendorInvoice.findAll({ where: { createdAt: raised, status: { [Op.ne]: 'CANCELLED' } }, order: [['createdAt', 'ASC']] })).map((b) => withAmountDue(b));
      const rows = bills.map((b) => ({
        invoiceNo: invoiceNo(b.period),
        for: b.kind === 'YEAR' ? `Yearly plan${b.coversFrom ? `, ${monthName(b.coversFrom)} to ${monthName(b.coversTo)}` : ''}` : monthName(b.period),
        plan: b.kind === 'YEAR' ? b.planFee : b.band ? b.planFee : b.fees,
        texts: b.textsAmount ?? 0,
        late: b.status === 'DUE' ? b.penalty : b.penaltyPaid ?? 0,
        total: b.status === 'PAID' || b.status === 'CONFIRMING' ? b.paidAmount : b.status === 'DUE' ? b.totalDue : 0,
        status: b.kind !== 'YEAR' && b.coveredById && b.status === 'NIL' ? 'In the yearly plan' : b.status === 'DUE' && b.overdue ? `Late (${b.daysLate} days)` : STATUS[b.status] ?? b.status,
        paidDate: b.paidDate,
        charge: b.paymentCharge ?? 0,
        receiptNo: b.momoReference?.startsWith('VXP-') ? `Paystack ${b.momoReference}` : b.receiptNo ?? (b.momoReference ? `MoMo ${b.momoReference}` : ''),
      }));
      const paidIn = await VendorInvoice.findAll({ where: { status: { [Op.in]: ['PAID', 'CONFIRMING'] }, paidDate: { [Op.gte]: from, [Op.lte]: to } }, attributes: ['paidAmount', 'paymentCharge', 'status'] });
      const sum = (xs, k) => xs.reduce((t, x) => t + (Number(x[k]) || 0), 0);
      const s = await vendorStatus();
      const prepaid = await systemAccount('PREPAID_SOFTWARE');
      const t = (await accountTotals({ to, accountId: prepaid.id })).get(prepaid.id) ?? { debit: 0, credit: 0 };
      const year = s.years.find((y) => ['CONFIRMING', 'PAID'].includes(y.status) && y.coversTo >= to.slice(0, 7));
      return {
        title: `Software vendor bills: ${displayDate(from)} to ${displayDate(to)}`,
        columns: [
          { key: 'invoiceNo', label: 'Invoice', type: 'text', width: 1.1 },
          { key: 'for', label: 'For', type: 'text', width: 2 },
          { key: 'plan', label: 'Plan', type: 'money' },
          { key: 'texts', label: 'Extra texts', type: 'money' },
          { key: 'late', label: 'Late charge', type: 'money' },
          { key: 'total', label: 'Paid / to pay', type: 'money' },
          { key: 'charge', label: 'Paystack charge', type: 'money' },
          { key: 'status', label: 'Status', type: 'text', width: 1.5 },
          { key: 'paidDate', label: 'Paid on', type: 'date' },
          { key: 'receiptNo', label: 'Payment', type: 'text', width: 1.6 },
        ],
        rows,
        filtersApplied: { from, to },
        summary: [
          { label: 'Billed in the period', value: sum(bills, 'amount'), type: 'money' },
          { label: 'Paid in the period', value: sum(paidIn, 'paidAmount'), type: 'money' },
          { label: 'Paystack charges in the period', value: sum(paidIn, 'paymentCharge'), type: 'money' },
          // Paid by MoMo before Paystack and still waiting for the vendor (none once those are settled).
          ...(s.awaiting.length ? [{ label: 'Waiting for the vendor to confirm', value: sum(s.awaiting, 'paidAmount'), type: 'money' }] : []),
          { label: 'Owing today', value: s.owing, type: 'money' },
          { label: `Prepaid (yearly plan) left on ${displayDate(to)}`, value: t.debit - t.credit, type: 'money' },
          { label: 'Yearly plan covers', value: year ? `${monthName(year.coversFrom)} to ${monthName(year.coversTo)}${year.status === 'CONFIRMING' ? ' (waiting for the vendor)' : ''}` : 'No yearly plan running', type: 'text' },
        ],
      };
    },
  },
};
