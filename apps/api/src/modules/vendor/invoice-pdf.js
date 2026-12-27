/**
 * The monthly software support invoice from the vendor (Variable-X Solutions) to the company:
 * the SikaDesk plan for the month (price band by active loans; old bills: N loans × the support fee), any texts above
 * the month's allowance, the due date and how to pay, what is late or paid, and the loans it covers. A yearly plan
 * invoice: 12 months of the plan, 2 of them free, and the months it covers once paid.
 */
import { VENDOR_YEAR_MONTHS, VENDOR_YEAR_MONTHS_CHARGED, displayDate } from '@mc/shared';
import { drawTable, pdfMoney as money } from '../reports/export.js';
import { withCharge } from './paystack.js';

const monthName = (p) => new Date(`${p}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const INK = '#111';
const SOFT = '#555';
const BLUE = '#1f3fa6';

export function vendorInvoicePdf(doc, d, company) {
  const { bill: b, lines, loans, vendor: v } = d;
  const year = b.kind === 'YEAR';
  const span = year && b.coversFrom ? `${monthName(b.coversFrom)} to ${monthName(b.coversTo)}` : null;
  const left = doc.page.margins.left;
  const width = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const right = left + width;

  // From (the vendor) and the title.
  doc.font('Helvetica-Bold').fontSize(16).fillColor(BLUE).text(v.name, left, doc.page.margins.top);
  doc.font('Helvetica').fontSize(9).fillColor(SOFT).text(v.address).text(`Mobile money: ${v.momoNumber}`);
  doc.font('Helvetica-Bold').fontSize(22).fillColor(INK).text('INVOICE', left, doc.page.margins.top, { width, align: 'right' });
  doc.font('Helvetica').fontSize(9).fillColor(SOFT).text(`No. ${d.invoiceNo}`, { width, align: 'right' });
  doc.moveTo(left, doc.page.margins.top + 62).lineTo(right, doc.page.margins.top + 62).strokeColor('#ccd3e0').stroke();

  // Bill to, and the invoice's key facts.
  let y = doc.page.margins.top + 74;
  doc.font('Helvetica-Bold').fontSize(9).fillColor(SOFT).text('BILL TO', left, y);
  doc.font('Helvetica-Bold').fontSize(11).fillColor(INK).text(company.companyName, left, y + 13, { width: width / 2 });
  doc.font('Helvetica').fontSize(9).fillColor(SOFT).text([company.address, company.phone, company.email].filter(Boolean).join('\n'), { width: width / 2 });
  const facts = [
    ['Invoice date', displayDate(b.createdAt ? new Date(b.createdAt).toISOString().slice(0, 10) : `${b.period}-01`)],
    ['For', year ? `SikaDesk plan, 12 months${span ? `: ${span}` : ' from the month it is paid'}` : `${b.band ? 'SikaDesk plan' : 'Software support'}, ${monthName(b.period)}`],
    ['Due by', displayDate(b.dueDate)],
    ['Status', b.status === 'CANCELLED' ? 'Withdrawn (not paid in time)' : b.status === 'PAID' ? `Paid ${displayDate(b.paidDate)}` : b.status === 'CONFIRMING' ? `Paid ${displayDate(b.paidDate)}, awaiting confirmation` : b.status === 'NIL' ? 'Nothing to pay' : b.overdue ? `Overdue (${b.daysLate} day${b.daysLate === 1 ? '' : 's'})` : 'Due'],
  ];
  let fy = y;
  for (const [k, val] of facts) {
    doc.font('Helvetica').fontSize(9).fillColor(SOFT).text(k, left + width / 2 + 20, fy, { width: 90 });
    doc.font('Helvetica-Bold').fillColor(b.overdue && k === 'Status' ? '#b00020' : INK).text(val, left + width / 2 + 110, fy, { width: width / 2 - 110 });
    fy += 14;
  }
  doc.y = Math.max(doc.y, fy) + 18;

  // The lines: N loans × fee.
  drawTable(doc, [
    { key: 'description', label: 'Description', type: 'text', width: 3.2 },
    { key: 'count', label: 'Quantity', type: 'int', width: 0.8 },
    { key: 'fee', label: 'Price each', type: 'money' },
    { key: 'amount', label: 'Amount', type: 'money' },
  ], lines.length
    ? lines.map((l) => (l.year
      ? { description: `SikaDesk plan, 12 months${span ? ` (${span})` : ''}: ${l.band?.label ?? b.band}, at the monthly fee when asked for`, count: l.count, fee: l.fee, amount: l.amount }
      : l.free
        ? { description: `${l.count} months free for paying the year at once`, count: l.count, fee: l.fee, amount: l.amount }
        : l.covered
          ? { description: `Plan paid in the yearly plan ${l.invoiceNo ?? ''}`.trim(), count: 1, fee: l.fee, amount: l.amount }
          : l.plan
      ? { description: `SikaDesk plan, ${monthName(b.period)}: ${l.band?.label ?? b.band} (${(l.activeLoans ?? 0).toLocaleString('en-GB')} active loans at the month's end)`, count: 1, fee: l.fee, amount: l.amount }
      : l.discount
        ? { description: 'Discount agreed', count: 1, fee: l.fee, amount: l.amount }
        : l.texts
      ? { description: `Extra texts: ${l.sent.toLocaleString('en-GB')} sent in ${monthName(b.period)}, ${l.included.toLocaleString('en-GB')} included`, count: l.count, fee: l.fee, amount: l.amount }
      : { description: `Software support fee: loans whose fees were paid in ${monthName(b.period)}`, count: l.count, fee: l.fee, amount: l.amount }))
    : [{ description: `Nothing billed for ${monthName(b.period)}`, count: 0, fee: 0, amount: 0 }]);

  // Totals.
  doc.moveDown(0.6);
  const paid = b.status === 'PAID' || b.status === 'CONFIRMING';
  const late = paid ? b.penaltyPaid ?? 0 : b.penalty ?? 0;
  const totals = [
    year
      ? [`12 months for the price of ${VENDOR_YEAR_MONTHS_CHARGED}`, money(b.planFee)]
      : b.band
      ? [`Plan${b.coveredById ? ' (paid in the yearly plan)' : b.planDiscount ? ' (after discount)' : ''}`, money(b.planFee)]
      : [`${b.loans} loan${b.loans === 1 ? '' : 's'}${b.feeEach != null && b.loans ? ` × ${money(b.feeEach)}` : ''}`, money(b.fees)],
    ...(b.textsAmount ? [[`${b.extraTexts.toLocaleString('en-GB')} extra text${b.extraTexts === 1 ? '' : 's'} × ${money(b.textRate)}`, money(b.textsAmount)]] : []),
    ...(late ? [[paid ? 'Late charge paid' : `Late charge to date (5% a day, ${b.daysLate} day${b.daysLate === 1 ? '' : 's'})`, money(late)]] : []),
    ...(paid && b.paymentCharge ? [['Paystack charge', money(b.paymentCharge)]] : []),
  ];
  // Unpaid: what paying through Paystack costs today, its charge added so the vendor receives the whole bill.
  const toPay = !paid && b.status === 'DUE' && v.paystack && v.chargePct ? withCharge(b.totalDue, v.chargePct) : null;
  if (toPay) totals.push(['Bill total', money(b.totalDue)], [`Paystack charge (${v.chargePct}%)`, money(toPay.charge)], ['Total to pay through Paystack', money(toPay.amount)]);
  else totals.push([paid ? 'Total paid' : 'Total to pay', money(paid ? b.paidAmount + (b.paymentCharge ?? 0) : b.status === 'NIL' ? 0 : b.totalDue)]);
  for (const [i, [k, val]] of totals.entries()) {
    const last = i === totals.length - 1;
    const ty = doc.y;
    doc.font(last ? 'Helvetica-Bold' : 'Helvetica').fontSize(last ? 11 : 9).fillColor(INK).text(k, left + width * 0.4, ty, { width: width * 0.4, align: 'right' });
    doc.text(val, left + width * 0.8, ty, { width: width * 0.2, align: 'right' });
    doc.moveDown(0.3);
  }

  // How to pay, or the payment.
  doc.moveDown(0.8);
  const box = doc.y;
  const msg = b.status === 'PAID'
    ? b.momoReference?.startsWith('VXP-')
      ? `Paid through Paystack on ${displayDate(b.paidDate)}, reference ${b.momoReference}${b.receiptNo ? `, receipt ${b.receiptNo}` : ''}. Thank you.`
      : `Paid by mobile money on ${displayDate(b.paidDate)}, transaction ${b.momoReference}, receipt ${b.receiptNo ?? '-'}. Thank you.`
    : b.status === 'CONFIRMING'
      ? `Paid by mobile money on ${displayDate(b.paidDate)}, transaction ${b.momoReference}, receipt ${b.receiptNo}: waiting for ${v.name} to confirm the receipt.`
    : b.status === 'NIL'
      ? 'Nothing was billed this month: nothing to pay.'
      : b.status === 'CANCELLED'
        ? 'This yearly invoice was not paid by its date and has been withdrawn. Ask for a new one in SikaDesk at the plan then.'
      : year
        ? `Please pay ${money(toPay ? toPay.amount : b.totalDue)} by ${displayDate(b.dueDate)} in SikaDesk under Administration > Software vendor > Pay with Paystack (mobile money or card). ${toPay ? `That includes Paystack's charge of ${money(toPay.charge)}, added so that ${v.name} receives the whole bill` : "Paystack's charge is added to the payment"}. The 12 months start from the month it is paid. Not paid by ${displayDate(b.dueDate)}, the offer lapses and the plan is billed monthly.`
      : `Please pay ${money(toPay ? toPay.amount : b.totalDue)} by ${displayDate(b.dueDate)} in SikaDesk under Administration > Software vendor > Pay with Paystack (mobile money or card). ${toPay ? `That includes Paystack's charge of ${money(toPay.charge)}, added so that ${v.name} receives the whole bill` : "Paystack's charge is added to the payment"}; the bill is marked paid as soon as Paystack confirms it. From the day after the due date, 5% of the bill is added for every day it stays unpaid.`;
  doc.font('Helvetica').fontSize(9).fillColor(INK).text(msg, left + 10, box + 8, { width: width - 20 });
  doc.rect(left, box, width, doc.y - box + 8).strokeColor('#ccd3e0').stroke();
  doc.y += 18;

  // The yearly offer: a whole year paid at once costs 10 months of the plan.
  if (b.band && !year && !b.coveredById) {
    const free = VENDOR_YEAR_MONTHS - VENDOR_YEAR_MONTHS_CHARGED;
    const fee = b.planFee ?? 0;
    doc.font('Helvetica-Bold').fontSize(9).fillColor(BLUE).text(`Pay for the whole year and pay for only ${VENDOR_YEAR_MONTHS_CHARGED} months (${free} months free).`, left, doc.y, { width });
    doc.font('Helvetica').fontSize(9).fillColor(INK).text(`${fee ? `At this plan: ${money(fee * VENDOR_YEAR_MONTHS_CHARGED)} for 12 months instead of ${money(fee * VENDOR_YEAR_MONTHS)}. ` : ''}Ask ${v.name} for a yearly invoice; extra texts are still billed monthly.`, left, doc.y, { width });
    doc.y += 14;
  }

  // The loans this invoice covers.
  if (!b.band && loans.length) {
    doc.font('Helvetica-Bold').fontSize(11).fillColor(BLUE).text(`Loans covered (${loans.length})`, left, doc.y);
    doc.moveDown(0.3);
    drawTable(doc, [
      { key: 'loanNo', label: 'Loan', type: 'text', width: 1.2 },
      { key: 'customer', label: 'Customer', type: 'text', width: 2.2 },
      { key: 'branch', label: 'Branch', type: 'text', width: 1.3 },
      { key: 'paid', label: 'Fees paid', type: 'date' },
      { key: 'fee', label: 'Support fee', type: 'money' },
    ], loans.map((l) => ({ loanNo: l.loanNo, customer: `${l.customer?.firstName ?? ''} ${l.customer?.lastName ?? ''} (${l.customer?.customerNo ?? ''})`, branch: l.branch?.name ?? '', paid: l.upfrontPaidDate, fee: l.supportFee })),
    { loanNo: 'Total', fee: loans.reduce((t, l) => t + l.supportFee, 0) });
  }
}
