import { INTEREST_METHOD_LABELS, displayDate } from '@mc/shared';
import { BRAND_BLUE, drawTable, letterhead, pdfMoney as money } from './export.js';

/*
 * Loan disclosure documents: key facts statement, offer letter and loan agreement.
 * Bank of Ghana consumer-protection rules expect the borrower to see the annual percentage rate and the
 * total cost of credit, in plain language, before signing.
 */

const fullName = (c) => [c.firstName, c.otherNames, c.lastName].filter(Boolean).join(' ');
const pct = (v) => (v == null ? '—' : `${Number(v).toFixed(2)}%`);
const basisText = { PER_ANNUM: 'per year', PER_MONTH: 'per month', PER_PERIOD: 'per instalment period', PER_LOAN: 'for the whole loan' };
const ID_LABEL = { GHANA_CARD: 'Ghana Card', PASSPORT: 'passport', VOTER_ID: 'voter ID', DRIVERS_LICENSE: "driver's licence", SSNIT: 'SSNIT' };
const allocationText = (order = ['PENALTY', 'CHARGES', 'INTEREST', 'PRINCIPAL']) => {
  const w = order.map((c) => ({ PENALTY: 'penalties', CHARGES: 'charges', INTEREST: 'interest', PRINCIPAL: 'principal' })[c]);
  return `${w[0]}, then ${w.slice(1, -1).join(', then ')}, then ${w.at(-1)}`;
};
const freqText = { DAILY: 'daily (business days)', WEEKLY: 'weekly', BIWEEKLY: 'every two weeks', MONTHLY: 'monthly' };

export function penaltyText(p) {
  if (!p || p.mode === 'NONE') return 'No penalty is charged for late payment.';
  const grace = p.graceDays ? ` after ${p.graceDays} day${p.graceDays === 1 ? '' : 's'} of grace` : '';
  const cap = p.capPct ? `, up to ${Number(p.capPct)}% of the instalment` : '';
  switch (p.mode) {
    case 'FIXED_ONCE': return `${money(p.amount)} once on each instalment paid late${grace}.`;
    case 'PERCENT_ONCE': return `${Number(p.ratePct)}% of the overdue amount, once per late instalment${grace}${cap}.`;
    case 'PERCENT_DAILY': return `${Number(p.ratePct)}% of the overdue amount for each day it stays unpaid${grace}${cap}.`;
    case 'PERCENT_MONTHLY': return `${Number(p.ratePct)}% of the overdue amount for each month it stays unpaid${grace}${cap}.`;
    default: return '';
  }
}

function header(doc, settings, title, subtitle) {
  letterhead(doc, { companyName: settings.companyName, logo: settings.logo });
  const contact = [settings.address, settings.phone, settings.email].filter(Boolean).join(' · ');
  if (contact) doc.font('Helvetica').fontSize(8).fillColor('#555').text(contact);
  doc.moveDown(0.4).font('Helvetica-Bold').fontSize(14).fillColor(BRAND_BLUE).text(title);
  if (subtitle) doc.font('Helvetica').fontSize(8.5).fillColor('#555').text(subtitle);
  doc.moveDown(0.5);
}

/** Two-column facts table: label | value, with an optional note under the value. */
function facts(doc, rows) {
  const left = 36;
  const width = doc.page.width - 72;
  const labelW = width * 0.42;
  for (const r of rows) {
    if (!r) continue;
    if (r.section) {
      doc.moveDown(0.3).font('Helvetica-Bold').fontSize(9.5).fillColor(BRAND_BLUE).text(r.section, left);
      doc.moveDown(0.15);
      continue;
    }
    const [label, value, note] = Array.isArray(r) ? r : [r.label, r.value, r.note];
    if (doc.y > doc.page.height - 80) doc.addPage();
    const top = doc.y;
    doc.font('Helvetica').fontSize(8.5).fillColor('#444').text(label, left, top, { width: labelW - 8 });
    const lEnd = doc.y;
    doc.font('Helvetica-Bold').fontSize(r.strong ? 10 : 8.5).fillColor('#111').text(value ?? '—', left + labelW, top, { width: width - labelW });
    if (note) doc.font('Helvetica').fontSize(7.5).fillColor('#666').text(note, left + labelW, doc.y, { width: width - labelW });
    doc.y = Math.max(lEnd, doc.y) + 3;
    doc.moveTo(left, doc.y - 1).lineTo(left + width, doc.y - 1).strokeColor('#e5e7eb').lineWidth(0.5).stroke().lineWidth(1);
  }
}

function para(doc, text, { bold = false, size = 9, gap = 0.45 } = {}) {
  doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(size).fillColor('#111').text(text, 36, doc.y, { width: doc.page.width - 72, align: 'left' });
  doc.moveDown(gap);
}

function signatures(doc, boxes) {
  if (doc.y > doc.page.height - 140) doc.addPage();
  const y = doc.y + 40;
  const w = (doc.page.width - 72 - (boxes.length - 1) * 20) / boxes.length;
  boxes.forEach(([label, name], i) => {
    const x = 36 + i * (w + 20);
    doc.moveTo(x, y).lineTo(x + w, y).strokeColor('#999').stroke();
    doc.font('Helvetica').fontSize(8).fillColor('#555').text(label, x, y + 4, { width: w });
    if (name) doc.font('Helvetica-Bold').fontSize(8).fillColor('#111').text(name, x, y + 15, { width: w });
    doc.font('Helvetica').fontSize(8).fillColor('#555').text('Date: ____________', x, y + 28, { width: w });
  });
  doc.y = y + 50;
}

function charges(d) {
  const lines = d.schedule.charges.lines.filter((l) => l.total > 0).map((l) => {
    const when = { UPFRONT_DEDUCTED: 'taken from the amount paid out', UPFRONT_PAID: 'paid at disbursement', CAPITALISED: 'added to the instalments', PER_INSTALMENT: 'with each instalment' }[l.timing];
    return [l.name, money(l.total), when];
  });
  if (d.supportFee > 0) lines.unshift(['Software support fee', money(d.supportFee), 'paid before approval; not refundable']);
  if (d.registrationFee > 0) lines.unshift(['Registration fee', money(d.registrationFee), 'paid before approval; not refundable']);
  return lines;
}

function keyRows(loan, d) {
  const c = d.cost;
  const first = d.schedule.rows[0];
  const last = d.schedule.rows.at(-1);
  const equal = d.schedule.rows.every((r) => r.totalDue === first.totalDue || r === last);
  return [
    { section: 'The loan' },
    ['Lender', d.settings.companyName],
    ['Borrower', `${fullName(loan.customer)} (${loan.customer.customerNo})`],
    ['Product', loan.product?.name ?? loan.terms?.productName],
    ['Amount borrowed', money(loan.principal), null],
    ['Amount you will receive', money(c.amountReceived), 'After fees taken from the loan or paid at the start'],
    ['Repayment', `${loan.instalments} instalments, ${freqText[loan.frequency]}`],
    [equal ? 'Each instalment' : 'Instalments', equal ? money(first.totalDue) : `${money(first.totalDue)} first, ${money(last.totalDue)} last`, 'Full list in the repayment schedule'],
    ['First / last payment', `${displayDate(first.dueDate)} / ${displayDate(last.dueDate)}`],
    { section: 'What it costs' },
    ['Interest rate', `${Number(loan.ratePct)}% ${basisText[loan.rateBasis]}`, INTEREST_METHOD_LABELS[loan.interestMethod] ?? loan.interestMethod],
    { label: 'Annual percentage rate (APR)', value: pct(c.apr), note: 'The yearly cost of the loan including interest and all fees. Use it to compare loans.', strong: true },
    ['Effective annual rate', pct(c.effectiveAnnualRate), 'The APR with the cost compounded over a year'],
    ['Total interest', money(d.schedule.totals.interest)],
    ...charges(d),
    { label: 'Total cost of credit', value: money(c.totalCostOfCredit), note: 'Everything you pay beyond the amount borrowed', strong: true },
    { label: 'Total amount you will repay', value: money(c.totalRepayable), note: null, strong: true },
    { section: 'If things change' },
    ['Late payment', penaltyText(loan.terms?.penalty)],
    ['Default', `The loan is in default when a payment is ${loan.terms?.defaultDpdThreshold ?? 30} days late. The lender may then demand the full balance, apply the cash collateral and pursue the guarantor.`],
    ['Paying early', d.rebatePct > 0 ? `Allowed at any time. Interest and charges not yet due are reduced by ${d.rebatePct}%.` : 'Allowed at any time; interest not yet due is still payable.'],
    ['Cash collateral', d.collateral > 0 ? `${money(d.collateral)} held in your collateral account until the loan is repaid; it may be used to cover missed payments.` : 'None'],
    ['Guarantor', loan.guarantor ? `${loan.guarantor.name} (${loan.guarantor.phone})` : loan.groupLoanId ? 'Group members guarantee each other' : 'None'],
    ['Credit reporting', 'Your repayment record will be reported to licensed credit bureaus, as the law requires.'],
    ['Complaints', `Contact ${d.settings.companyName}${d.settings.phone ? ` on ${d.settings.phone}` : ''}. If not resolved within 30 days you may complain to the Bank of Ghana Office of Complaints.`],
  ];
}

const estimatedNote = (d) => (d.estimated ? `Figures assume the loan is paid out on ${displayDate(d.disbursementDate)}; dates and amounts may move slightly with the actual payout date.` : `Loan paid out on ${displayDate(d.disbursementDate)}.`);

export function keyFactsPdf(doc, loan, d) {
  header(doc, d.settings, 'Key Facts Statement', `Loan ${loan.loanNo} · ${estimatedNote(d)}`);
  para(doc, 'Read this before you sign. It sets out what the loan costs and what happens if you pay late. Ask us to explain anything you do not understand. You may take it away to compare with other lenders.', { size: 8.5 });
  facts(doc, keyRows(loan, d));
  doc.moveDown(0.6);
  para(doc, 'I confirm that I received and understood this key facts statement before signing the loan agreement.', { size: 8.5 });
  signatures(doc, [['Borrower', fullName(loan.customer)], ['For the lender', loan.officer?.name]]);
}

export function offerLetterPdf(doc, loan, d) {
  header(doc, d.settings, 'Loan Offer Letter', `Ref: ${loan.loanNo} · ${displayDate(new Date())}`);
  const c = loan.customer;
  para(doc, `${fullName(c)}\n${[c.address, c.city].filter(Boolean).join(', ') || ''}\n${c.phone}`, { size: 9 });
  para(doc, `Dear ${c.firstName},`, { size: 9 });
  para(doc, `We are pleased to offer you a loan of ${money(loan.principal)} under our ${loan.product?.name ?? ''} product, on the terms below and in the attached key facts statement.`);
  facts(doc, [
    ['Amount', money(loan.principal)],
    ['Interest', `${Number(loan.ratePct)}% ${basisText[loan.rateBasis]} (${(INTEREST_METHOD_LABELS[loan.interestMethod] ?? '').toLowerCase()})`],
    { label: 'Annual percentage rate (APR)', value: pct(d.cost.apr), note: null, strong: true },
    ['Repayment', `${loan.instalments} instalments, ${freqText[loan.frequency]}, from ${displayDate(d.schedule.firstDueDate)}`],
    ['Total cost of credit', money(d.cost.totalCostOfCredit)],
    ['Total to repay', money(d.cost.totalRepayable)],
    ['Purpose', loan.purpose],
  ]);
  doc.moveDown(0.5);
  para(doc, 'Conditions before the loan is paid out:', { bold: true });
  const conds = [
    d.processingFee > 0 && `Payment of the registration fee${d.supportFee ? ' and software support fee' : ''} of ${money(d.processingFee)} (not refundable).`,
    d.collateral > 0 && `Payment of cash collateral of ${money(d.collateral)}, held in your collateral account until the loan is repaid.`,
    loan.guarantor && `A signed guarantee from ${loan.guarantor.name}.`,
    'Signing the loan agreement and the key facts statement.',
    'Approval by the lender in line with its credit policy.',
  ].filter(Boolean);
  conds.forEach((t, i) => para(doc, `${i + 1}. ${t}`, { gap: 0.2 }));
  doc.moveDown(0.4);
  para(doc, 'This offer is valid for 14 days from the date above. To accept, sign below and return this letter to your loan officer.');
  para(doc, `Yours faithfully,\nFor ${d.settings.companyName}`);
  signatures(doc, [['Authorised signatory', loan.officer?.name], ['Accepted by the borrower', fullName(c)]]);
}

export function agreementPdf(doc, loan, d) {
  header(doc, d.settings, 'Loan Agreement', `Loan ${loan.loanNo} · ${estimatedNote(d)}`);
  const c = loan.customer;
  para(doc, `This agreement is between ${d.settings.companyName} ("the Lender") and ${fullName(c)}, ${c.idNumber ? `${ID_LABEL[c.idType] ?? 'ID'} no. ${c.idNumber}, ` : ''}of ${[c.address, c.city].filter(Boolean).join(', ') || '—'} ("the Borrower").`);
  const clauses = [
    ['Loan', `The Lender lends the Borrower ${money(loan.principal)}. The Borrower will receive ${money(d.cost.amountReceived)} after the fees in clause 3.`],
    ['Interest', `Interest is charged at ${Number(loan.ratePct)}% ${basisText[loan.rateBasis]}, ${loan.interestMethod === 'FLAT' ? 'on the full amount borrowed for the whole term (flat rate)' : 'on the balance still owed (reducing balance)'}. Total interest is ${money(d.schedule.totals.interest)}. The annual percentage rate, including all fees, is ${pct(d.cost.apr)}.`],
    ['Fees', charges(d).length ? charges(d).map(([n, a, w]) => `${n}: ${a} (${w})`).join('; ') + '.' : 'No fees are charged.'],
    ['Repayment', `The Borrower will repay ${money(d.cost.totalRepayable)} in ${loan.instalments} ${freqText[loan.frequency]} instalments on the dates in the attached schedule, starting ${displayDate(d.schedule.firstDueDate)} and ending ${displayDate(d.schedule.maturityDate)}. Payments are applied first to ${allocationText(loan.terms?.allocationOrder)}.`],
    ['Late payment', penaltyText(loan.terms?.penalty)],
    ['Default', `If any instalment is ${loan.terms?.defaultDpdThreshold ?? 30} days late, or the Borrower gave false information, the Lender may demand the whole balance at once, apply the cash collateral, call on the guarantor and take lawful recovery action. Reasonable recovery costs may be charged.`],
    ['Collateral', d.collateral > 0 ? `The Borrower's cash collateral of ${money(d.collateral)} is held in their collateral account and may not be refunded until the loan is repaid. The Lender may apply it to overdue amounts.` : 'No cash collateral is required.'],
    ['Early repayment', d.rebatePct > 0 ? `The Borrower may repay early at any time; interest and charges not yet due will be reduced by ${d.rebatePct}%.` : 'The Borrower may repay early at any time.'],
    ['Credit information', 'The Borrower agrees that the Lender may check their credit history with licensed credit bureaus and will report this loan and its repayment to them, as required by the Credit Reporting Act, 2007 (Act 726).'],
    ['Data protection', 'The Lender will use the Borrower\'s personal information only to manage this loan and meet legal duties, in line with the Data Protection Act, 2012 (Act 843).'],
    ['Communication', 'The Lender may send reminders and receipts by text message to the phone number on record.'],
    ['Complaints', `Complaints go first to ${d.settings.companyName}${d.settings.phone ? ` (${d.settings.phone})` : ''}. If not resolved within 30 days, the Borrower may refer them to the Bank of Ghana.`],
    ['Law', 'This agreement is governed by the laws of Ghana.'],
  ];
  clauses.forEach(([t, body], i) => {
    if (doc.y > doc.page.height - 90) doc.addPage();
    para(doc, `${i + 1}. ${t}`, { bold: true, gap: 0.1 });
    para(doc, body, { size: 8.5, gap: 0.4 });
  });
  const boxes = [['Borrower', fullName(c)], ['For the Lender', loan.officer?.name]];
  if (loan.guarantor) boxes.push(['Guarantor', loan.guarantor.name]);
  boxes.push(['Witness', '']);
  signatures(doc, boxes);

  doc.addPage();
  header(doc, d.settings, 'Repayment schedule', `Loan ${loan.loanNo} · forms part of the loan agreement`);
  const rows = d.schedule.rows;
  drawTable(doc, [
    { key: 'instalmentNo', label: '#', type: 'int', width: 0.5 },
    { key: 'dueDate', label: 'Due date', type: 'day', width: 1.7 },
    { key: 'principalDue', label: 'Principal', type: 'money' },
    { key: 'interestDue', label: 'Interest', type: 'money' },
    { key: 'chargesDue', label: 'Charges', type: 'money' },
    { key: 'totalDue', label: 'Instalment', type: 'money' },
    { key: 'principalBalance', label: 'Balance after', type: 'money' },
  ], rows, {
    dueDate: 'Total',
    principalDue: rows.reduce((a, r) => a + r.principalDue, 0),
    interestDue: rows.reduce((a, r) => a + r.interestDue, 0),
    chargesDue: rows.reduce((a, r) => a + r.chargesDue, 0),
    totalDue: rows.reduce((a, r) => a + r.totalDue, 0),
  });
}
