import { displayDate, displayDay, displayPaidAt } from '@mc/shared';
import { BRAND_BLUE, drawTable, letterhead, pdfMoney as money } from './export.js';

const name = (c) => [c.firstName, c.otherNames, c.lastName].filter(Boolean).join(' ');

function kv(doc, pairs, x, y, width) {
  let cy = y;
  for (const [k, v] of pairs) {
    doc.font('Helvetica').fontSize(8).fillColor('#555').text(k, x, cy, { width: width * 0.45 });
    doc.font('Helvetica-Bold').fillColor('#111').text(v ?? '—', x + width * 0.45, cy, { width: width * 0.55 });
    // A value that wraps pushes the next row down.
    cy += Math.max(13, doc.heightOfString(String(v ?? '—'), { width: width * 0.55 }) + 3, doc.font('Helvetica').heightOfString(String(k), { width: width * 0.45 }) + 3);
  }
  return cy;
}

/**
 * Printable repayment schedule for one loan, to give the customer. Before the loan is paid out it is a
 * proposed schedule (`plan`, worked out as if paid out today); afterwards the booked instalments with what
 * has been paid. Upfront fees, such as a processing fee, are listed with the cash the customer receives.
 */
export function schedulePdf(doc, loan, rows, settings, { plan, proposed = false, asOf } = {}) {
  letterhead(doc, { companyName: settings?.companyName, logo: settings?.logo });
  doc.font('Helvetica-Bold').fontSize(15).fillColor(BRAND_BLUE).text(proposed ? 'Proposed Repayment Schedule' : 'Loan Repayment Schedule');
  doc.moveDown(0.5);
  const top = doc.y;
  const half = (doc.page.width - 72) / 2;
  const upfront = (plan?.charges?.lines ?? []).filter((l) => l.timing?.startsWith('UPFRONT') && l.total > 0);
  const net = proposed ? plan?.netDisbursement : loan.netDisbursement;
  const leftEnd = kv(doc, [
    ['Customer', `${name(loan.customer)} (${loan.customer.customerNo})`],
    ['Phone', loan.customer.phone],
    ['Loan number', loan.loanNo],
    ['Product', `${loan.product.name} (${loan.product.code})`],
    ['Branch', loan.branch?.name],
    ['Loan officer', loan.officer?.name],
    ...upfront.map((l) => [l.name, `${money(l.total)} (${l.timing === 'UPFRONT_DEDUCTED' ? 'deducted from the payout' : 'paid at disbursement'})`]),
    ...(net != null ? [['Cash to customer', money(net)]] : []),
  ], 36, top, half - 10);
  const totalInterest = proposed ? plan?.totals?.interest : loan.totalInterest;
  const rightEnd = kv(doc, [
    ['Principal', money(loan.principal)],
    [`Interest (${loan.interestMethod === 'FLAT' ? 'flat' : 'reducing balance'})`, `${Number(loan.ratePct)}% ${loan.rateBasis.replace('_', ' ').toLowerCase()} — ${money(totalInterest)}`],
    ['Instalments', `${loan.instalments} × ${loan.frequency.toLowerCase()}`],
    ['Applied (booked)', displayDate(loan.applicationDate)],
    ['Disbursed', loan.disbursementDate ? displayDate(loan.disbursementDate) : 'Not yet disbursed'],
    ['Grace period', loan.graceDays ? `${loan.graceDays} ${String(loan.graceUnit ?? 'DAYS').toLowerCase().replace(/s$/, loan.graceDays === 1 ? '' : 's')}${loan.graceEndDate ? ` (to ${displayDate(loan.graceEndDate)})` : ''}` : 'None'],
    ['First payment due', displayDate(proposed ? plan?.firstDueDate : loan.firstRepaymentDate)],
    ['Last payment due', displayDate(proposed ? plan?.maturityDate : loan.maturityDate)],
    ['Total repayable', money(proposed ? plan?.totals?.repayable : loan.totalRepayable)],
  ], 36 + half + 10, top, half - 10);
  doc.y = Math.max(leftEnd, rightEnd) + 10;
  doc.x = 36;

  const data = rows.map((r) => {
    const x = typeof r.get === 'function' ? r.get({ plain: true }) : r;
    const penaltyDue = x.penaltyDue ?? 0;
    const totalDue = x.principalDue + x.interestDue + x.chargesDue + penaltyDue;
    const paid = (x.principalPaid ?? 0) + (x.interestPaid ?? 0) + (x.chargesPaid ?? 0) + (x.penaltyPaid ?? 0);
    return { ...x, penaltyDue, totalDue, paid, balance: totalDue - paid };
  });
  const sumOf = (k) => data.reduce((t, r) => t + r[k], 0);
  const base = [
    { key: 'instalmentNo', label: '#', type: 'int', width: 0.5 },
    { key: 'dueDate', label: 'Due date', type: 'day', width: 1.7 },
    { key: 'principalDue', label: 'Principal', type: 'money' },
    { key: 'interestDue', label: 'Interest', type: 'money' },
    { key: 'chargesDue', label: 'Charges', type: 'money' },
  ];
  if (proposed) {
    drawTable(doc, [...base, { key: 'totalDue', label: 'Amount to pay', type: 'money' }], data, {
      dueDate: 'Total', principalDue: sumOf('principalDue'), interestDue: sumOf('interestDue'), chargesDue: sumOf('chargesDue'), totalDue: sumOf('totalDue'),
    });
  } else {
    drawTable(doc, [
      ...base,
      { key: 'penaltyDue', label: 'Penalty', type: 'money' },
      { key: 'totalDue', label: 'Total due', type: 'money' },
      { key: 'paid', label: 'Paid', type: 'money' },
      { key: 'balance', label: 'Balance', type: 'money' },
      { key: 'status', label: 'Status', type: 'text', width: 1 },
    ], data, {
      dueDate: 'Total', principalDue: sumOf('principalDue'), interestDue: sumOf('interestDue'), chargesDue: sumOf('chargesDue'), penaltyDue: sumOf('penaltyDue'),
      totalDue: sumOf('totalDue'), paid: sumOf('paid'), balance: sumOf('balance'),
    });
  }
  const notes = [
    proposed
      ? `Proposed schedule, worked out as if the loan were paid out on ${displayDate(asOf)}. The due dates are fixed on the day it is paid out and move with it.`
      : `Payments as at ${displayDate(asOf)}.`,
    'Due dates falling on weekends or public holidays have been moved to the next business day. Late payments attract penalties as stated in the loan agreement.',
  ];
  doc.moveDown(1).font('Helvetica').fontSize(7.5).fillColor('#555').text(notes.join(' '), 36);
  if (doc.y > doc.page.height - 110) doc.addPage();
  const y = doc.y + 30;
  doc.moveTo(36, y).lineTo(230, y).moveTo(300, y).lineTo(450, y).strokeColor('#999').lineWidth(0.5).stroke();
  doc.font('Helvetica').fontSize(8).fillColor('#555').text("Customer's signature", 36, y + 4).text('Date', 300, y + 4);
}

/**
 * Loan statement for one loan, to give the customer: who they are, the loan's terms, every payment received with how
 * it was split and the balance left after it, and where the loan stands now. `payments`: [{ date, receipt, method,
 * paid, principal, interest, other, balance, note }] in date order (`balance` null where it is not known, e.g. payments
 * in a previous system). `position`: { penalties, nextDue: { date, amount } | null }.
 */
export function loanStatementPdf(doc, loan, payments, settings, { asOf, position = {} }) {
  const c = loan.customer;
  const word = (v) => (v ? String(v).charAt(0) + String(v).slice(1).toLowerCase().replaceAll('_', ' ') : '');
  letterhead(doc, { companyName: settings?.companyName, logo: settings?.logo });
  doc.font('Helvetica-Bold').fontSize(15).fillColor(BRAND_BLUE).text('Loan Statement');
  doc.font('Helvetica').fontSize(8.5).fillColor('#555').text(`Loan ${loan.loanNo} · as at ${displayDay(asOf)}`);
  doc.moveDown(0.6);

  const half = (doc.page.width - 72) / 2;
  const heading = (t, x, y) => doc.font('Helvetica-Bold').fontSize(9.5).fillColor(BRAND_BLUE).text(t, x, y, { width: half - 10 });
  const top = doc.y;
  heading('Customer', 36, top);
  heading('Loan', 36 + half + 10, top);
  const y0 = top + 15;
  const leftEnd = kv(doc, [
    ['Name', name(c)],
    ['Customer number', c.customerNo],
    ['Phone', [c.phone, c.altPhone].filter(Boolean).join(' / ')],
    ['Address', [c.address, c.city].filter(Boolean).join(', ') || null],
    ['Business', [c.businessName, c.businessAddress].filter(Boolean).join(', ') || null],
    ['ID', c.idNumber ? `${word(c.idType)} ${c.idNumber}`.trim() : null],
    ['Branch', loan.branch?.name],
    ['Loan officer', loan.officer?.name],
  ], 36, y0, half - 10);
  const rightEnd = kv(doc, [
    ['Product', loan.product ? `${loan.product.name} (${loan.product.code})` : null],
    ['Amount lent', money(loan.principal)],
    [`Interest (${loan.interestMethod === 'FLAT' ? 'flat' : 'reducing balance'})`, `${Number(loan.ratePct)}% ${String(loan.rateBasis).replace('_', ' ').toLowerCase()} — ${money(loan.totalInterest)}`],
    ['Instalments', `${loan.instalments} × ${String(loan.frequency).toLowerCase()}`],
    ['Paid out', loan.disbursementDate ? displayDay(loan.disbursementDate) : 'Not yet paid out'],
    ['First payment due', loan.firstRepaymentDate ? displayDay(loan.firstRepaymentDate) : null],
    ['Last payment due', loan.maturityDate ? displayDay(loan.maturityDate) : null],
    ['Total to repay', money(loan.totalRepayable)],
    ['Status', word(loan.status)],
  ], 36 + half + 10, y0, half - 10);
  doc.y = Math.max(leftEnd, rightEnd) + 8;
  doc.x = 36;

  doc.font('Helvetica-Bold').fontSize(9.5).fillColor(BRAND_BLUE).text('Payments', 36);
  doc.moveDown(0.3);
  const total = (k) => payments.reduce((t, p) => t + (p[k] ?? 0), 0);
  const rows = [
    { _bold: true, entered: '', date: loan.disbursementDate ?? '', receipt: '', method: '', details: 'Total to repay', balance: loan.totalRepayable },
    ...payments.map((p) => ({ ...p, details: p.note ?? '' })),
  ];
  drawTable(doc, [
    { key: 'entered', label: 'Entered', type: 'date', width: 1.1 },
    { key: 'date', label: 'Paid on', type: 'day', width: 1.5 },
    { key: 'receipt', label: 'Receipt', type: 'text', width: 1.1 },
    { key: 'method', label: 'Method', type: 'text', width: 1 },
    { key: 'details', label: 'Details', type: 'text', width: 1.3 },
    { key: 'paid', label: 'Paid', type: 'money' },
    { key: 'principal', label: 'Principal', type: 'money' },
    { key: 'interest', label: 'Interest', type: 'money' },
    { key: 'other', label: 'Charges & penalty', type: 'money' },
    { key: 'balance', label: 'Balance', type: 'money' },
  ], rows, { entered: 'Total paid', paid: total('paid'), principal: total('principal'), interest: total('interest'), other: total('other'), balance: loan.totalOutstanding });
  if (!payments.length) doc.moveDown(0.3).font('Helvetica').fontSize(8).fillColor('#555').text('No payments received yet.', 36);

  const active = loan.status === 'ACTIVE';
  const stands = [
    ['Total paid', money(total('paid'))],
    ...(position.penalties ? [['Late penalties charged', money(position.penalties)]] : []),
    ['Balance owed now', money(loan.totalOutstanding)],
    ...(active ? [['Overdue', loan.arrearsAmount > 0 ? `${money(loan.arrearsAmount)} — ${loan.daysPastDue} day${loan.daysPastDue === 1 ? '' : 's'} late` : 'Nothing overdue']] : []),
    ...(active && position.nextDue ? [['Next payment', `${money(position.nextDue.amount)} due ${displayDay(position.nextDue.date)}`]] : []),
  ];
  doc.moveDown(0.5);
  // Keep the closing block together: a new page only when its heading and rows won't fit.
  if (doc.y + 16 + stands.length * 13 > doc.page.height - doc.page.margins.bottom) doc.addPage();
  const standsTop = doc.y;
  doc.font('Helvetica-Bold').fontSize(9.5).fillColor(BRAND_BLUE).text('Where the loan stands', 36, standsTop);
  const standsEnd = kv(doc, stands, 36, standsTop + 15, half - 10);

  // The note sits beside the closing block, so a short statement stays on one page.
  doc.font('Helvetica').fontSize(7.5).fillColor('#555').text(
    `Statement as at ${displayDate(asOf)}. The balance after each payment is what was still owed on the loan, including any late penalties charged by then. Reversed payments are not shown. Please keep your receipts and contact your branch if anything here does not agree with your records.`,
    36 + half + 10,
    standsTop + 15,
    { width: half - 10 },
  );
  doc.y = Math.max(standsEnd, doc.y);
  doc.x = 36;
}

/**
 * Statement for a whole group loan, for the group: the group and the loan, each member's loan with what they have
 * paid and still owe, every payment (group receipts and anything a member paid alone) with the group's balance after
 * it, and where the loan stands. `members`: [{ name, role, loanNo, principal, totalRepayable, paid, balance, arrears,
 * daysPastDue, status }]. `payments`: [{ date, receipt, method, details, paid, balance }] in date order.
 * `position`: { totals: { principal, totalRepayable, paid, balance, arrears }, membersInArrears, nextDue }.
 */
export function groupStatementPdf(doc, gl, members, payments, settings, { asOf, position }) {
  const word = (v) => (v ? String(v).charAt(0) + String(v).slice(1).toLowerCase().replaceAll('_', ' ') : '');
  letterhead(doc, { companyName: settings?.companyName, logo: settings?.logo });
  doc.font('Helvetica-Bold').fontSize(15).fillColor(BRAND_BLUE).text('Group Loan Statement');
  doc.font('Helvetica').fontSize(8.5).fillColor('#555').text(`Group loan ${gl.groupLoanNo} · as at ${displayDay(asOf)}`);
  doc.moveDown(0.6);

  const half = (doc.page.width - 72) / 2;
  const heading = (t, x, y) => doc.font('Helvetica-Bold').fontSize(9.5).fillColor(BRAND_BLUE).text(t, x, y, { width: half - 10 });
  const top = doc.y;
  heading('Group', 36, top);
  heading('Loan', 36 + half + 10, top);
  const meets = [word(gl.group?.meetingFrequency), gl.group?.meetingDay ? `on ${word(gl.group.meetingDay)}` : null, gl.group?.meetingPlace ? `at ${gl.group.meetingPlace}` : null].filter(Boolean).join(' ');
  const leader = members.find((m) => m.role === 'LEADER');
  const leftEnd = kv(doc, [
    ['Group', gl.group ? `${gl.group.name} (${gl.group.groupNo})` : null],
    ['Members borrowing', String(members.length)],
    ['Leader', leader?.name ?? null],
    ['Meets', meets || null],
    ['Branch', gl.branch?.name],
    ['Loan officer', gl.officer?.name],
  ], 36, top + 15, half - 10);
  const rightEnd = kv(doc, [
    ['Product', gl.product ? `${gl.product.name} (${gl.product.code})` : null],
    ['Amount lent', money(position.totals.principal)],
    [`Interest (${gl.interestMethod === 'FLAT' ? 'flat' : 'reducing balance'})`, gl.ratePct != null ? `${Number(gl.ratePct)}% ${String(gl.rateBasis).replace('_', ' ').toLowerCase()}` : null],
    ['Instalments', gl.instalments ? `${gl.instalments} × ${String(gl.frequency).toLowerCase()}` : null],
    ['Paid out', gl.disbursementDate ? displayDay(gl.disbursementDate) : 'Not yet paid out'],
    ['First payment due', gl.firstRepaymentDate ? displayDay(gl.firstRepaymentDate) : null],
    ['Last payment due', gl.maturityDate ? displayDay(gl.maturityDate) : null],
    ['Total to repay', money(position.totals.totalRepayable)],
    ['Status', word(gl.status)],
  ], 36 + half + 10, top + 15, half - 10);
  doc.y = Math.max(leftEnd, rightEnd) + 8;
  doc.x = 36;

  doc.font('Helvetica-Bold').fontSize(9.5).fillColor(BRAND_BLUE).text('Members', 36);
  doc.moveDown(0.3);
  drawTable(doc, [
    { key: 'name', label: 'Member', type: 'text', width: 2.2 },
    { key: 'role', label: 'Role', type: 'text', width: 0.9 },
    { key: 'loanNo', label: 'Loan', type: 'text', width: 1.1 },
    { key: 'principal', label: 'Lent', type: 'money' },
    { key: 'totalRepayable', label: 'To repay', type: 'money' },
    { key: 'paid', label: 'Paid', type: 'money' },
    { key: 'balance', label: 'Balance', type: 'money' },
    { key: 'arrears', label: 'Overdue', type: 'money' },
    { key: 'daysPastDue', label: 'Days late', type: 'int', width: 0.8 },
    { key: 'status', label: 'Status', type: 'text', width: 0.9 },
  ], members.map((m) => ({ ...m, role: word(m.role), status: word(m.status), arrears: m.arrears || null, daysPastDue: m.daysPastDue || null })), {
    name: 'Group total', principal: position.totals.principal, totalRepayable: position.totals.totalRepayable, paid: position.totals.paid, balance: position.totals.balance, arrears: position.totals.arrears,
  });

  doc.moveDown(0.8);
  if (doc.y + 60 > doc.page.height - doc.page.margins.bottom) doc.addPage();
  doc.font('Helvetica-Bold').fontSize(9.5).fillColor(BRAND_BLUE).text('Payments', 36);
  doc.moveDown(0.3);
  drawTable(doc, [
    { key: 'date', label: 'Date', type: 'day', width: 1.5 },
    { key: 'receipt', label: 'Receipt', type: 'text', width: 1.1 },
    { key: 'method', label: 'Method', type: 'text', width: 1 },
    { key: 'details', label: 'Details', type: 'text', width: 3 },
    { key: 'paid', label: 'Paid', type: 'money' },
    { key: 'balance', label: 'Group balance', type: 'money' },
  ], [
    { _bold: true, date: gl.disbursementDate ?? '', details: 'Total to repay', balance: position.totals.totalRepayable },
    ...payments,
  ], { date: 'Total paid', paid: payments.reduce((t, p) => t + (p.paid ?? 0), 0), balance: position.totals.balance });
  if (!payments.length) doc.moveDown(0.3).font('Helvetica').fontSize(8).fillColor('#555').text('No payments received yet.', 36);

  const active = gl.status === 'ACTIVE';
  const stands = [
    ['Total paid', money(position.totals.paid)],
    ['Balance owed now', money(position.totals.balance)],
    ...(active ? [['Overdue', position.totals.arrears > 0 ? `${money(position.totals.arrears)} — ${position.membersInArrears} member${position.membersInArrears === 1 ? '' : 's'} behind` : 'Nothing overdue']] : []),
    ...(active && position.nextDue ? [['Next payment', `${money(position.nextDue.amount)} due ${displayDay(position.nextDue.date)}`]] : []),
  ];
  doc.moveDown(0.5);
  if (doc.y + 16 + stands.length * 13 > doc.page.height - doc.page.margins.bottom) doc.addPage();
  const standsTop = doc.y;
  doc.font('Helvetica-Bold').fontSize(9.5).fillColor(BRAND_BLUE).text('Where the loan stands', 36, standsTop);
  const standsEnd = kv(doc, stands, 36, standsTop + 15, half - 10);
  doc.font('Helvetica').fontSize(7.5).fillColor('#555').text(
    `Statement as at ${displayDate(asOf)}. Each group payment is shared among the members' loans; the group balance after a payment is what the whole group still owed, including any late penalties charged by then. Payments a member made alone are listed under their name. Reversed payments are not shown. Each member can ask for their own loan statement.`,
    36 + half + 10,
    standsTop + 15,
    { width: half - 10 },
  );
  doc.y = Math.max(standsEnd, doc.y);
  doc.x = 36;
}

/** Repayment receipt. */
export function receiptPdf(doc, r, settings) {
  letterhead(doc, { companyName: settings.companyName, logo: settings.logo });
  if (settings.address || settings.phone) doc.font('Helvetica').fontSize(8).fillColor('#555').text([settings.address, settings.phone].filter(Boolean).join(' · '));
  doc.moveDown(0.4).font('Helvetica-Bold').fontSize(13).fillColor(r.reversed ? '#b00' : BRAND_BLUE).text(r.reversed ? 'REPAYMENT RECEIPT — REVERSED' : 'Repayment Receipt');
  doc.moveDown(0.4);
  const end = kv(doc, [
    ['Receipt number', r.receiptNo],
    ['Payment date', displayPaidAt(r.paymentDate, r.createdAt)],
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
  ], doc.page.margins.left, doc.y, doc.page.width - doc.page.margins.left - doc.page.margins.right);
  if (r.reversed) doc.font('Helvetica-Bold').fillColor('#b00').text(`Reversed: ${r.reversalReason}`, doc.page.margins.left, end + 6);
}

/** Receipt for the registration fee and cash collateral paid before a loan is approved. */
export function upfrontReceiptPdf(doc, loan, receiver, settings) {
  letterhead(doc, { companyName: settings.companyName, logo: settings.logo });
  if (settings.address || settings.phone) doc.font('Helvetica').fontSize(8).fillColor('#555').text([settings.address, settings.phone].filter(Boolean).join(' · '));
  doc.moveDown(0.4).font('Helvetica-Bold').fontSize(13).fillColor(BRAND_BLUE).text('Registration Fee & Collateral Receipt');
  const collateral = loan.collateralAmount - (loan.collateralAdded ?? 0);
  // Collateral the customer already had (not received now): moved from the topped-up loan, or free savings locked.
  const reused = (loan.collateralCarried ?? 0) + (loan.upfrontMethod === 'SAVINGS' ? 0 : loan.collateralFromSavings ?? 0);
  doc.moveDown(0.4);
  const end = kv(doc, [
    ['Receipt number', loan.upfrontReceiptNo],
    ['Payment date', displayPaidAt(loan.upfrontPaidDate, loan.upfrontPaidAt)],
    ['Customer', `${name(loan.customer)} (${loan.customer.customerNo})`],
    ['Loan application', `${loan.loanNo} — ${loan.product?.name ?? ''}`],
    ['Amount applied for', money(loan.principal)],
    ['Method', loan.upfrontMethod.replace('_', ' ')],
    ['Reference', loan.upfrontReference],
    ['Registration fee', money(loan.processingFee)],
    ...(loan.supportFee ? [['Software support fee', money(loan.supportFee)]] : []),
    ['Cash collateral', money(loan.collateralAmount - (loan.collateralAdded ?? 0))],
    ...(reused ? [
      ...(loan.collateralCarried ? [['  Moved from the loan topped up', money(loan.collateralCarried)]] : []),
      ...(loan.collateralFromSavings && loan.upfrontMethod !== 'SAVINGS' ? [['  Already in collateral', money(loan.collateralFromSavings)]] : []),
      ['  Top-up paid now', money(collateral - reused)],
    ] : []),
    ['Total received', money(loan.processingFee + (loan.supportFee ?? 0) + collateral - reused)],
    ['Received by', receiver?.name],
  ], doc.page.margins.left, doc.y, doc.page.width - doc.page.margins.left - doc.page.margins.right);
  doc.font('Helvetica').fontSize(8).fillColor('#555').text(
    'The fees are not refundable. The cash collateral is held in the customer\'s collateral account until the loan is fully repaid (or the application is declined), and may be applied to the loan if repayments fall behind.',
    doc.page.margins.left, end + 8, { width: doc.page.width - doc.page.margins.left - doc.page.margins.right },
  );
}

/** Payslips for a payroll month, one per page. */
export function payslipsPdf(doc, run, slips, settings) {
  slips.forEach((s, i) => {
    if (i > 0) doc.addPage();
    letterhead(doc, { companyName: settings.companyName, logo: settings.logo });
    if (settings.address || settings.phone) doc.font('Helvetica').fontSize(8).fillColor('#555').text([settings.address, settings.phone].filter(Boolean).join(' · '));
    doc.moveDown(0.4).font('Helvetica-Bold').fontSize(13).fillColor(BRAND_BLUE).text(`Payslip — ${run.period}`);
    doc.moveDown(0.4);
    const e = s.employee;
    const end = kv(doc, [
      ['Employee', `${e.firstName} ${e.lastName} (${e.staffNo})`],
      ['Position', e.position],
      ['Branch', s.branch?.name ?? 'Head office'],
      ['Ghana Card / TIN', e.ghanaCard],
      ['SSNIT number', e.ssnitNo],
      ['Paid to', e.bankAccount ? `${e.bankName ?? ''} ${e.bankAccount}` : e.momoNumber ? `Mobile money ${e.momoNumber}` : '—'],
    ], 36, doc.y, 360);
    doc.y = end + 8;
    const earn = [{ item: 'Basic salary', amount: s.basic }, ...(s.allowances ?? []).map((a) => ({ item: `${a.name}${a.taxable === false ? ' (not taxable)' : ''}`, amount: a.amount }))];
    drawTable(doc, [{ key: 'item', label: 'Earnings', type: 'text', width: 4 }, { key: 'amount', label: 'Amount', type: 'money' }], earn, { item: 'Gross pay', amount: s.gross });
    doc.moveDown(0.6);
    const ded = [{ item: 'SSNIT (employee 5.5%)', amount: s.ssnitEmployee }, { item: `Income tax (PAYE) on ${money(s.taxable)}`, amount: s.paye }, ...(s.deductions ?? []).map((d) => ({ item: d.name, amount: d.amount }))];
    drawTable(doc, [{ key: 'item', label: 'Deductions', type: 'text', width: 4 }, { key: 'amount', label: 'Amount', type: 'money' }], ded, { item: 'Total deductions', amount: s.ssnitEmployee + s.paye + s.otherDeductions });
    doc.moveDown(0.8).font('Helvetica-Bold').fontSize(12).fillColor(BRAND_BLUE).text(`Net pay: ${money(s.net)}`, 36);
    doc.moveDown(0.3).font('Helvetica').fontSize(8).fillColor('#555').text(`Employer SSNIT contribution (not deducted from pay): ${money(s.ssnitEmployer)}. Tier 1 to SSNIT ${money(s.tier1)}, tier 2 ${money(s.tier2)}.`, 36);
  });
}

const VOUCHER_TITLE = { PAYMENT: 'Payment Voucher', RECEIPT: 'Receipt Voucher', TRANSFER: 'Transfer Voucher', JOURNAL: 'Journal Voucher' };

/** Payment / receipt / transfer / journal voucher with its ledger lines and sign-off boxes. */
export function voucherPdf(doc, j, settings) {
  letterhead(doc, { companyName: settings.companyName, logo: settings.logo });
  if (settings.address || settings.phone) doc.font('Helvetica').fontSize(8).fillColor('#555').text([settings.address, settings.phone].filter(Boolean).join(' · '));
  const status = j.status === 'POSTED' ? '' : ` — ${j.status}`;
  doc.moveDown(0.4).font('Helvetica-Bold').fontSize(13).fillColor(j.status === 'REJECTED' ? '#b00' : BRAND_BLUE).text(`${VOUCHER_TITLE[j.sourceType] ?? 'Journal Voucher'}${status}`);
  doc.moveDown(0.4);
  const end = kv(doc, [
    ['Voucher number', j.journalNo],
    ['Date', displayDate(j.date)],
    ['Branch', j.branch?.name ?? 'Company'],
    j.payee && [j.sourceType === 'RECEIPT' ? 'Received from' : 'Paid to', j.payee],
    j.paymentMethod && ['Method', j.paymentMethod.replace('_', ' ')],
    j.reference && ['Reference', j.reference],
    ['Details', j.narration],
    ['Amount', money(j.total)],
  ].filter(Boolean), 36, doc.y, 360);
  doc.y = end + 10;
  drawTable(
    doc,
    [
      { key: 'account', label: 'Account', type: 'text', width: 3 },
      { key: 'memo', label: 'Memo', type: 'text', width: 2.4 },
      { key: 'debit', label: 'Debit', type: 'money' },
      { key: 'credit', label: 'Credit', type: 'money' },
    ],
    j.lines.map((l) => ({ account: `${l.account.code} ${l.account.name}`, memo: l.memo ?? '', debit: l.debit || null, credit: l.credit || null })),
    { account: 'Total', debit: j.lines.reduce((a, l) => a + l.debit, 0), credit: j.lines.reduce((a, l) => a + l.credit, 0) },
  );
  const y = doc.y + 36;
  const boxes = [['Prepared by', j.creator?.name], ['Approved by', j.approver?.name], ['Received / paid by', '']];
  boxes.forEach(([label, who], i) => {
    const x = 36 + i * 180;
    doc.moveTo(x, y).lineTo(x + 150, y).strokeColor('#999').stroke();
    doc.font('Helvetica').fontSize(8).fillColor('#555').text(label, x, y + 4);
    if (who) doc.font('Helvetica-Bold').fillColor('#111').text(who, x, y - 12);
  });
}

/** Group repayment receipt: one amount received from the group, with each member's share. */
export function groupReceiptPdf(doc, gr, settings) {
  letterhead(doc, { companyName: settings.companyName, logo: settings.logo });
  if (settings.address || settings.phone) doc.font('Helvetica').fontSize(8).fillColor('#555').text([settings.address, settings.phone].filter(Boolean).join(' · '));
  doc.moveDown(0.4).font('Helvetica-Bold').fontSize(13).fillColor(gr.reversed ? '#b00' : BRAND_BLUE).text(gr.reversed ? 'GROUP REPAYMENT RECEIPT — REVERSED' : 'Group Repayment Receipt');
  doc.moveDown(0.4);
  const gl = gr.groupLoan;
  const end = kv(doc, [
    ['Receipt number', gr.receiptNo],
    ['Payment date', displayPaidAt(gr.paymentDate, gr.createdAt)],
    ['Group', `${gl.group.name} (${gl.group.groupNo})`],
    ['Group loan', `${gl.groupLoanNo} — ${gl.product?.name ?? ''}`],
    ['Method', gr.method.replace('_', ' ')],
    ['Reference', gr.reference],
    ['Amount received', money(gr.amount)],
    ['Received by', gr.receiver?.name],
  ], doc.page.margins.left, doc.y, doc.page.width - doc.page.margins.left - doc.page.margins.right);
  doc.y = end + 10;
  doc.x = doc.page.margins.left;
  doc.font('Helvetica-Bold').fontSize(9).fillColor('#111').text('Shared among members');
  doc.moveDown(0.3);
  const rows = gr.memberRepayments.map((r) => ({
    member: name(r.loan.customer),
    loanNo: r.loan.loanNo,
    receiptNo: r.receiptNo,
    amount: r.amount,
    principal: r.principalPaid,
    interest: r.interestPaid,
    other: r.chargesPaid + r.penaltyPaid,
    balance: r.loan.totalOutstanding,
  }));
  const columns = [
    { key: 'member', label: 'Member', type: 'text', width: 2.2 },
    { key: 'loanNo', label: 'Loan', type: 'text', width: 1.3 },
    { key: 'receiptNo', label: 'Receipt', type: 'text', width: 1.3 },
    { key: 'amount', label: 'Paid', type: 'money' },
    { key: 'principal', label: 'Principal', type: 'money' },
    { key: 'interest', label: 'Interest', type: 'money' },
    { key: 'other', label: 'Chg. + pen.', type: 'money' },
    { key: 'balance', label: 'Balance now', type: 'money' },
  ];
  const sumOf = (k) => rows.reduce((a, r) => a + Number(r[k] ?? 0), 0);
  drawTable(doc, columns, rows, { member: 'Total', amount: sumOf('amount'), principal: sumOf('principal'), interest: sumOf('interest'), other: sumOf('other'), balance: sumOf('balance') });
  if (gr.reversed) doc.moveDown(0.6).font('Helvetica-Bold').fontSize(9).fillColor('#b00').text(`Reversed: ${gr.reversalReason}`, doc.page.margins.left);
}
