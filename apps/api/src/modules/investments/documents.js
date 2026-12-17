/** Investment certificate, receipt for the money received, and payment advice for each payment. */
import { displayDate } from '@mc/shared';
import { BRAND_BLUE, drawTable, letterhead, pdfMoney as money } from '../reports/export.js';

const FREQ = { MATURITY: 'At maturity', MONTHLY: 'Monthly', QUARTERLY: 'Quarterly' };
const INSTRUCTION = { PAYOUT: 'Pay out principal and interest', ROLLOVER_PRINCIPAL: 'Roll over the principal; pay the interest', ROLLOVER_ALL: 'Roll over principal and interest' };
const METHOD = { CASH: 'Cash', BANK_TRANSFER: 'Bank transfer', CHEQUE: 'Cheque', MOBILE_MONEY: 'Mobile money', ROLLOVER: 'Rolled over' };

function kv(doc, pairs, x, y, width, size = 9) {
  let cy = y;
  for (const [k, v] of pairs) {
    doc.font('Helvetica').fontSize(size).fillColor('#555').text(k, x, cy, { width: width * 0.42 });
    doc.font('Helvetica-Bold').fillColor('#111').text(v ?? '—', x + width * 0.42, cy, { width: width * 0.58 });
    cy = Math.max(doc.y, cy + size + 5);
  }
  return cy;
}

function head(doc, settings, title) {
  letterhead(doc, { companyName: settings.companyName, logo: settings.logo });
  if (settings.address || settings.phone) doc.font('Helvetica').fontSize(8).fillColor('#555').text([settings.address, settings.phone].filter(Boolean).join(' · '));
  doc.moveDown(0.5).font('Helvetica-Bold').fontSize(14).fillColor(BRAND_BLUE).text(title);
  doc.moveDown(0.4);
}

const width = (doc) => doc.page.width - doc.page.margins.left - doc.page.margins.right;

export function certificatePdf(doc, inv, settings) {
  head(doc, settings, 'Investment Certificate');
  const left = doc.page.margins.left;
  doc.font('Helvetica').fontSize(10).fillColor('#111').text(
    `This certifies that ${inv.investor.name} (${inv.investor.investorNo}) has placed ${money(inv.amount)} with ${settings.companyName} on the terms below.`,
    left, doc.y, { width: width(doc) },
  );
  doc.moveDown(0.6);
  const end = kv(doc, [
    ['Certificate / investment no.', inv.investmentNo],
    ['Product', inv.product?.name],
    ['Amount invested', money(inv.amount)],
    ['Interest rate', `${Number(inv.ratePct)}% a year (simple, actual days over 365)`],
    ['Term', `${inv.termMonths} months`],
    ['Start date', displayDate(inv.startDate)],
    ['Maturity date', displayDate(inv.maturityDate)],
    ['Interest paid', FREQ[inv.payoutFrequency]],
    ['Expected interest (gross)', money(inv.expectedInterest)],
    ['Withholding tax', Number(inv.whtPct) ? `${Number(inv.whtPct)}% of the interest` : 'Exempt'],
    ['At maturity', INSTRUCTION[inv.maturityInstruction]],
    ['Money received', `${METHOD[inv.fundedBy]}${inv.reference ? ` (${inv.reference})` : ''}, receipt ${inv.receiptNo ?? '—'}`],
    ['Branch', inv.branch?.name],
  ], left, doc.y, width(doc), 10);
  doc.font('Helvetica').fontSize(8.5).fillColor('#555').text(
    `Closing before maturity: interest for the days held is worked out at ${Math.min(Number(inv.earlyRatePct), Number(inv.ratePct))}% a year instead, and interest already paid above that is deducted from the amount returned. This certificate is not transferable.`,
    left, end + 10, { width: width(doc) },
  );
  const y = doc.y + 50;
  doc.moveTo(left, y).lineTo(left + 180, y).strokeColor('#999').stroke();
  doc.moveTo(left + width(doc) - 180, y).lineTo(left + width(doc), y).stroke();
  doc.font('Helvetica').fontSize(8).fillColor('#555').text(`Approved by ${inv.approver?.name ?? ''}`, left, y + 4, { width: 180 });
  doc.text('Investor', left + width(doc) - 180, y + 4, { width: 180 });
  if (inv.payments?.length) {
    doc.moveDown(3).font('Helvetica-Bold').fontSize(10).fillColor(BRAND_BLUE).text('Payment schedule', left, doc.y);
    doc.moveDown(0.3);
    drawTable(doc, [
      { key: 'due', label: 'Due', type: 'day', width: 1.4 },
      { key: 'what', label: 'Payment', type: 'text', width: 1.4 },
      { key: 'interest', label: 'Interest', type: 'money' },
      { key: 'wht', label: 'Tax withheld', type: 'money' },
      { key: 'principal', label: 'Principal', type: 'money' },
      { key: 'net', label: 'You receive', type: 'money' },
    ], inv.payments.filter((p) => p.status !== 'CANCELLED').map((p) => ({ due: p.dueDate, what: p.kind === 'MATURITY' ? 'Maturity' : p.kind === 'EARLY_CLOSE' ? 'Early closing' : `Interest ${p.seq}`, interest: p.interest, wht: p.wht, principal: p.principal, net: p.net })));
  }
}

export function investmentReceiptPdf(doc, inv, settings) {
  head(doc, settings, 'Investment Receipt');
  const end = kv(doc, [
    ['Receipt number', inv.receiptNo],
    ['Date received', displayDate(inv.receivedDate)],
    ['Received from', `${inv.investor.name} (${inv.investor.investorNo})`],
    ['Amount', money(inv.amount)],
    ['Method', `${METHOD[inv.fundedBy]}${inv.bankAccount ? ` — ${inv.bankAccount.bankName} ${inv.bankAccount.accountNumber}` : ''}`],
    ['Reference', inv.reference],
    ['For investment', `${inv.investmentNo} — ${inv.product?.name ?? ''}, ${inv.termMonths} months at ${Number(inv.ratePct)}% a year`],
    ['Received by', inv.capturer?.name],
  ], doc.page.margins.left, doc.y, width(doc));
  doc.font('Helvetica').fontSize(8).fillColor('#555').text(
    inv.status === 'PENDING' ? 'The investment starts once it is approved; the certificate is issued then.' : inv.status === 'REJECTED' ? `This investment was not accepted (${inv.rejectedReason ?? ''}) and the money was returned.` : 'The investment certificate sets out the terms.',
    doc.page.margins.left, end + 8, { width: width(doc) },
  );
}

export function paymentAdvicePdf(doc, inv, p, settings) {
  head(doc, settings, 'Investment Payment Advice');
  const kind = p.kind === 'MATURITY' ? 'Maturity payment' : p.kind === 'EARLY_CLOSE' ? 'Early closing' : `Interest payment ${p.seq}`;
  const end = kv(doc, [
    ['Advice number', p.adviceNo],
    ['Date paid', displayDate(p.paidDate)],
    ['Paid to', `${inv.investor.name} (${inv.investor.investorNo})`],
    ['Investment', `${inv.investmentNo} — ${money(inv.amount)} at ${p.kind === 'EARLY_CLOSE' ? Math.min(Number(inv.earlyRatePct), Number(inv.ratePct)) : Number(inv.ratePct)}% a year`],
    ['Payment', kind],
    ['Period', p.periodFrom ? `${displayDate(p.periodFrom)} – ${displayDate(p.periodTo)} (${p.days} days)` : '—'],
    [p.interest < 0 ? 'Interest overpaid, recovered' : 'Interest (gross)', money(p.interest)],
    [`Withholding tax (${Number(inv.whtPct)}%)`, money(p.wht)],
    ['Principal returned', money(p.principal)],
    ['Amount paid', money(p.net)],
    ['Method', `${METHOD[p.method] ?? p.method}${p.reference ? ` (${p.reference})` : ''}`],
    ['Paid by', p.payer?.name],
  ], doc.page.margins.left, doc.y, width(doc));
  doc.font('Helvetica').fontSize(8).fillColor('#555').text('Withholding tax is paid to the Ghana Revenue Authority on your behalf. Keep this advice for your records.', doc.page.margins.left, end + 8, { width: width(doc) });
}
