import { displayDate } from '@mc/shared';
import { BRAND_BLUE, drawTable, letterhead, pdfMoney as money } from './export.js';

const name = (c) => [c.firstName, c.otherNames, c.lastName].filter(Boolean).join(' ');

function kv(doc, pairs, x, y, width) {
  let cy = y;
  for (const [k, v] of pairs) {
    doc.font('Helvetica').fontSize(8).fillColor('#555').text(k, x, cy, { width: width * 0.45 });
    doc.font('Helvetica-Bold').fillColor('#111').text(v ?? '—', x + width * 0.45, cy, { width: width * 0.55 });
    cy += 13;
  }
  return cy;
}

/** Printable repayment schedule for one loan. */
export function schedulePdf(doc, loan, rows, settings) {
  letterhead(doc, { companyName: settings?.companyName, logo: settings?.logo });
  doc.font('Helvetica-Bold').fontSize(15).fillColor(BRAND_BLUE).text('Loan Repayment Schedule');
  doc.moveDown(0.5);
  const top = doc.y;
  const half = (doc.page.width - 72) / 2;
  const leftEnd = kv(doc, [
    ['Customer', `${name(loan.customer)} (${loan.customer.customerNo})`],
    ['Phone', loan.customer.phone],
    ['Loan number', loan.loanNo],
    ['Product', `${loan.product.name} (${loan.product.code})`],
    ['Branch', loan.branch?.name],
    ['Loan officer', loan.officer?.name],
  ], 36, top, half - 10);
  const rightEnd = kv(doc, [
    ['Principal', money(loan.principal)],
    ['Interest (flat)', `${Number(loan.ratePct)}% ${loan.rateBasis.replace('_', ' ').toLowerCase()} — ${money(loan.totalInterest)}`],
    ['Instalments', `${loan.instalments} × ${loan.frequency.toLowerCase()}`],
    ['Disbursed', loan.disbursementDate ? `${displayDate(loan.disbursementDate)} (net ${money(loan.netDisbursement)})` : 'Not yet disbursed'],
    ['Grace period', loan.graceDays ? `${loan.graceDays} ${String(loan.graceUnit ?? 'DAYS').toLowerCase().replace(/s$/, loan.graceDays === 1 ? '' : 's')}${loan.graceEndDate ? ` (to ${displayDate(loan.graceEndDate)})` : ''}` : 'None'],
    ['First payment', displayDate(loan.firstRepaymentDate)],
    ['Maturity date', displayDate(loan.maturityDate)],
    ['Total repayable', money(loan.totalRepayable)],
  ], 36 + half + 10, top, half - 10);
  doc.y = Math.max(leftEnd, rightEnd) + 10;
  doc.x = 36;

  const columns = [
    { key: 'instalmentNo', label: '#', type: 'int', width: 0.5 },
    { key: 'dueDate', label: 'Due date', type: 'date', width: 1.3 },
    { key: 'principalDue', label: 'Principal', type: 'money' },
    { key: 'interestDue', label: 'Interest', type: 'money' },
    { key: 'chargesDue', label: 'Charges', type: 'money' },
    { key: 'penaltyDue', label: 'Penalty', type: 'money' },
    { key: 'totalDue', label: 'Total due', type: 'money' },
    { key: 'paid', label: 'Paid', type: 'money' },
    { key: 'balance', label: 'Balance', type: 'money' },
    { key: 'status', label: 'Status', type: 'text', width: 1 },
  ];
  const data = rows.map((r) => {
    const totalDue = r.principalDue + r.interestDue + r.chargesDue + r.penaltyDue;
    const paid = r.principalPaid + r.interestPaid + r.chargesPaid + r.penaltyPaid;
    return { ...r.get({ plain: true }), totalDue, paid, balance: totalDue - paid };
  });
  const sumOf = (k) => data.reduce((t, r) => t + r[k], 0);
  drawTable(doc, columns, data, {
    dueDate: 'Total',
    principalDue: sumOf('principalDue'),
    interestDue: sumOf('interestDue'),
    chargesDue: sumOf('chargesDue'),
    penaltyDue: sumOf('penaltyDue'),
    totalDue: sumOf('totalDue'),
    paid: sumOf('paid'),
    balance: sumOf('balance'),
  });
  doc.moveDown(1).font('Helvetica').fontSize(7.5).fillColor('#555').text(
    'Due dates falling on weekends or public holidays have been moved to the next business day. Late payments attract penalties as stated in the loan agreement.',
    36,
  );
}

/** Repayment receipt. */
export function receiptPdf(doc, r, settings) {
  letterhead(doc, { companyName: settings.companyName, logo: settings.logo });
  if (settings.address || settings.phone) doc.font('Helvetica').fontSize(8).fillColor('#555').text([settings.address, settings.phone].filter(Boolean).join(' · '));
  doc.moveDown(0.4).font('Helvetica-Bold').fontSize(13).fillColor(r.reversed ? '#b00' : BRAND_BLUE).text(r.reversed ? 'REPAYMENT RECEIPT — REVERSED' : 'Repayment Receipt');
  doc.moveDown(0.4);
  const end = kv(doc, [
    ['Receipt number', r.receiptNo],
    ['Payment date', displayDate(r.paymentDate)],
    ['Customer', `${name(r.loan.customer)} (${r.loan.customer.customerNo})`],
    ['Loan', `${r.loan.loanNo} — ${r.loan.product?.name ?? ''}`],
    ['Method', r.method.replace('_', ' ')],
    ['Reference', r.reference],
    ['Amount received', money(r.amount)],
    ['  Principal', money(r.principalPaid)],
    ['  Interest', money(r.interestPaid)],
    ['  Charges', money(r.chargesPaid)],
    ['  Penalty', money(r.penaltyPaid)],
    ['Current loan balance', money(r.loan.totalOutstanding)],
    ['Received by', r.receiver?.name],
  ], 36, doc.y, 320);
  if (r.reversed) doc.font('Helvetica-Bold').fillColor('#b00').text(`Reversed: ${r.reversalReason}`, 36, end + 6);
}
