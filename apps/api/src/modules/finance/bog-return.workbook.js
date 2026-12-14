/**
 * The Bank of Ghana return as a workbook, sheet for sheet and cell for cell as the MCAG file: the same names, order,
 * headings and item codes, and live formulas, so a figure typed in afterwards carries through. It opens in Excel and
 * in Google Sheets. Formulas carry their calculated value too, for viewers that don't calculate.
 *
 * Lists longer than the original's numbered lines push the rows below them down; the formulas follow.
 */
import ExcelJS from 'exceljs';
import { REGIONS, sum } from '@mc/shared';
import { neutralise } from '../reports/export.js';
import { ANNEXURES } from './bog-return.service.js';

const MONEY = '_(* #,##0.00_);_(* (#,##0.00);_(* "-"??_);_(@_)';
const DATE = 'd-mmm-yy';
const TITLE = 'FFB4FEFE';
const HEAD = 'FFD4FEB4';
const CALC = 'FFF2F2F2';
const thin = { style: 'thin', color: { argb: 'FF808080' } };
const BORDER = { top: thin, left: thin, bottom: thin, right: thin };

const PROFILE = "'Institutional Profile Data'";
const IS = "'SUMMARY INCOME STATEMENT'";
const BS = "'SUMMARY BALANCE SHEET'";
const LC = "'LOAN CLASSIFICATION'";

const WIDE = new Set(['INVESTMENT ASSETS', 'ratio', 'FIXED ASSET REGISTER', 'BORROWINGS', 'LOAN DISBURSED', 'LOANS OUSTANDING', 'MANAGEMENT STAFF PROFILE', 'ADVISORY COMMITTEE PROFILE']); // printed landscape

const cedis = (minor) => (minor == null ? null : minor / 100);
const day = (iso) => (iso ? new Date(`${iso}T00:00:00Z`) : null);
const longDate = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' }).toUpperCase() + `, ${iso.slice(0, 4)}`;
const formula = (f, result) => ({ formula: f, result });
const money = (f, minor) => formula(f, minor / 100);
const total = (rows, key = 'amount') => sum(rows.map((r) => r[key] ?? 0));

/** Writes a cell in the return's style. Options: bold, fill, size, fmt, align, border (default true), color. */
function put(ws, ref, value, { bold = false, fill, size = 12, fmt, align, border = true, color } = {}) {
  const c = ws.getCell(ref);
  c.value = typeof value === 'string' ? neutralise(value) : (value ?? null);
  c.font = { name: 'Times New Roman', size, bold, ...(color && { color: { argb: color } }) };
  if (fill) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fill } };
  if (fmt) c.numFmt = fmt;
  if (align || fill === HEAD) c.alignment = { horizontal: align, vertical: 'middle', wrapText: fill === HEAD };
  if (border) c.border = BORDER;
  return c;
}
const title = (ws, range, value, size = 14) => { ws.mergeCells(range); put(ws, range.split(':')[0], value, { bold: true, fill: TITLE, size, align: 'center' }); };
const heads = (ws, row, labels, from = 1) => labels.forEach((l, i) => put(ws, ws.getCell(row, from + i).address, l, { bold: true, fill: HEAD, size: 11 }));
const widths = (ws, list) => list.forEach((w, i) => (ws.getColumn(i + 1).width = w));
/** A numbered list with at least `min` lines; `cells(row, r)` fills columns B on. Returns the last row. */
function list(ws, start, min, rows, columns, cells) {
  const last = start + Math.max(min, rows.length) - 1;
  for (let r = start; r <= last; r += 1) {
    const values = cells(rows[r - start] ?? null, r);
    put(ws, `A${r}`, r - start + 1, { align: 'center' });
    columns.forEach((fmt, i) => put(ws, ws.getCell(r, i + 2).address, values[i], { fmt }));
  }
  return last;
}
/** The return's own checks: red "Error!" beside a figure that is missing or wrong, and how many there are at the top. */
const flag = (ws, ref, f, bad, message = 'Error!') => put(ws, ref, formula(f, bad ? message : ''), { border: false, color: 'FFFF0000' });
const countErrors = (ws, ref, f, checks) => put(ws, ref, formula(f, checks.filter(Boolean).length), { border: false, color: 'FFFF0000' });

export function bogWorkbook(d) {
  const wb = new ExcelJS.Workbook();
  wb.creator = d.profile.name;
  wb.calcProperties.fullCalcOnLoad = true;
  const add = (name, opts) => wb.addWorksheet(name, { pageSetup: { paperSize: 9, orientation: WIDE.has(name) ? 'landscape' : 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0 }, ...opts });
  const { income: i, sheet: b } = d;
  const p = d.profile;
  const period = formula(`"FOR THE PERIOD FROM "&UPPER(TEXT(${PROFILE}!E10,"D MMMM, YYYY"))&" TO "&UPPER(TEXT(${PROFILE}!E12,"D MMMM, YYYY"))`, `FOR THE PERIOD FROM ${longDate(d.from)} TO ${longDate(d.to)}`);
  const asAt = formula(`"AS AT "&UPPER(TEXT(${PROFILE}!E12,"D MMMM, YYYY"))`, `AS AT ${longDate(d.to)}`);

  // Sheets are created first, in the return's order, as their formulas refer to one another.
  const sheets = Object.fromEntries([
    ['profile', 'Institutional Profile Data'], ['income', 'SUMMARY INCOME STATEMENT'], ['balance', 'SUMMARY BALANCE SHEET'], ['cash', 'CASH AND BANK'], ['investments', 'INVESTMENT ASSETS'],
    ['ratio', 'ratio', { state: 'hidden' }], ['receivables', 'ACC RECEIVABLES & OTHER ASSETS'], ['assets', 'FIXED ASSET REGISTER'], ['borrowings', 'BORROWINGS'], ['payables', 'ACC PAYABLES & OTHER LIABILITIE'],
    ['disbursed', 'LOAN DISBURSED'], ['owed', 'LOANS OUSTANDING'], ['classes', 'LOAN CLASSIFICATION'], ['staff', 'MANAGEMENT STAFF PROFILE'], ['committee', 'ADVISORY COMMITTEE PROFILE'],
  ].map(([key, name, opts]) => [key, add(name, opts)]));

  // --- Institutional profile ---------------------------------------------------------------------------
  let ws = sheets.profile;
  widths(ws, [27, 48, 4, 22, 26]);
  ws.mergeCells('B2:E2');
  const field = (label, ref, text, at, fmt) => { put(ws, label, text, { bold: true, size: 11, border: false }); put(ws, ref, at, { size: 11, fmt, align: 'left' }); };
  field('A2', 'B2', 'NAME OF ENTERPRISE', p.name);
  field('A4', 'B4', 'OFFICE LOCATION', p.location);
  field('D4', 'E4', 'REGION', p.region);
  field('A6', 'B6', 'TOWN', p.town);
  field('D6', 'E6', 'DIGITAL ADDRESS', p.digitalAddress);
  field('A8', 'B8', 'MEMBERSHIP NUMBER', p.membershipNo);
  field('D8', 'E8', 'CONTACT NUMBER', p.phone);
  field('A10', 'B10', 'NAME OF PROPRIETOR', p.proprietor);
  field('D10', 'E10', 'PERIOD FROM', day(d.from), 'd mmmm yyyy');
  field('A12', 'B12', 'EMAIL ADDRESS', p.email);
  field('D12', 'E12', 'PERIOD TO', day(d.to), 'd mmmm yyyy');
  ws.getCell('E4').dataValidation = { type: 'list', allowBlank: true, formulae: [`"${REGIONS.join(',')}"`] };

  // --- Income statement, with its annexures ------------------------------------------------------------
  ws = sheets.income;
  widths(ws, [11, 66, 24, 10]);
  title(ws, 'A1:C1', 'SUMMARY INCOME STATEMENT');
  title(ws, 'A2:C2', period);
  heads(ws, 4, ['Item Code', 'Item Description', 'Management Account (GH¢)']);
  // Left blank when nothing was booked, so the return's checks ask for a figure (0 if there really is none).
  const provision = d.lines.provision ? i.provision : null;
  const depreciation = d.lines.depreciation ? i.depreciation : null;
  // Recoveries and non-operating expense are entered as negatives: the return's own formulas subtract the one and add the other.
  const items = [
    ['1.1', 'Interest on Loan Portfolio', money('C31', i.interest)],
    ['1.3.0', 'Interest from Investments', money('C39', i.investments)],
    ['1.5.0', 'Other operating Revenue', money('C55', i.other)],
    ['1.6.0', 'Total Operating Revenue', money('SUM(C5:C7)', i.revenue), true],
    [null, 'Financial Expense', null, true],
    ['1.12.0', 'Total Financial Expense', money('C46', i.financial)],
    ['1.13.0', 'Net Interest Income', money('(C5+C6)-(C10)', i.interest + i.investments - i.financial), true],
    ['1.14.0', 'Provision for Loan Impairment', cedis(provision)],
    ['1.15.0', 'Value of Loans Recovered', cedis(-i.recovered || 0)],
    [null, 'Operating Expense', null, true],
    ['1.16.0', 'Personnel Expense', money('C94', i.personnel)],
    ['1.17.0', 'Depreciation and Amortization Expense', cedis(depreciation)],
    ['1.18.0', 'Other Administrative Expense', money('C84', i.administrative)],
    ['1.19.0', 'Total Operating Expense', money('SUM(C15:C17)', i.operatingExpense), true],
    ['1.20.0', 'Net Operating Income', money('C8-C10-C12-C13-C18', i.operating), true],
    ['1.21.0', 'Non-Operating Revenue', cedis(i.nonOperatingIncome)],
    ['1.22.0', 'Non- operating Expense', cedis(-i.nonOperatingExpense || 0)],
    ['1.23.0', 'Net Income Before Tax', money('C19+C20+C21', i.beforeTax), true],
    ['1.24.0', 'Tax', cedis(i.tax)],
    ['1.25.0', 'Net Income After Tax', money('C22-C23', i.profit), true],
  ];
  const statement = (first, rows) => rows.forEach(([code, text, value, bold], n) => {
    const r = first + n;
    put(ws, `A${r}`, code, { bold });
    put(ws, `B${r}`, text, { bold });
    put(ws, `C${r}`, value, { bold, fmt: MONEY, fill: value?.formula ? CALC : undefined });
  });
  statement(5, items);
  const incomeChecks = [provision == null, depreciation == null, i.depreciation < 0];
  countErrors(ws, 'D1', 'IF(C12="",1,0)+IF(C16="",1,0)+IF(C16<0,1,0)', incomeChecks);
  flag(ws, 'E1', 'IF(D1>0,"Error!","")', incomeChecks.some(Boolean)); // the MCAG file also flags any income here, which is a slip
  flag(ws, 'D12', 'IF(C12="","Error!","")', incomeChecks[0]);
  flag(ws, 'D16', 'IF(C16="","Error!",IF(C16<0,"Error!",""))', incomeChecks[1] || incomeChecks[2]);
  const ANNEX = {
    A: [26, 'ANNEXURE A - INTEREST INCOME ON LOANS, ADVANCES AND OVERDRAFTS'], B: [34, 'ANNEXURE B - INTEREST REVENUE ON INVESTMENTS (DEPOSIT/PLACEMENTS)'], C: [42, 'ANNEXURE C - INTEREST EXPENSE'],
    D: [49, 'ANNEXURE D - OTHER OPERATING INCOME'], E: [58, 'ANNEXURE E - ADMINISTRATIVE EXPENSES'], F: [87, 'ANNEXURE F - PERSONNEL EXPENSE'],
  };
  for (const [k, [row, name]] of Object.entries(ANNEX)) {
    put(ws, `B${row}`, name, { bold: true, fill: HEAD, size: 11 });
    put(ws, `C${row}`, '(CURRENT PERIOD - GHS)', { bold: true, fill: HEAD, size: 11 });
    ANNEXURES[k].forEach((label, n) => {
      put(ws, `A${row + 1 + n}`, n + 1);
      put(ws, `B${row + 1 + n}`, label);
      put(ws, `C${row + 1 + n}`, cedis(d.annex[k][n]) || null, { fmt: MONEY });
    });
    const end = row + ANNEXURES[k].length;
    put(ws, `B${end + 1}`, 'TOTAL', { bold: true });
    put(ws, `C${end + 1}`, money(`SUM(C${row + 1}:C${end})`, sum(d.annex[k])), { bold: true, fmt: MONEY, fill: CALC });
  }

  // --- Cash and bank -----------------------------------------------------------------------------------
  ws = sheets.cash;
  widths(ws, [9, 46, 22, 20]);
  title(ws, 'A2:D2', 'DETAILS CASH ON HAND AND DUE FROM BANK', 12);
  const hand = b.vault + b.petty + b.cashOther;
  const electronic = b.mtn + b.telecel + b.electronicOther;
  const block = (row, letter, name, rows, totalMinor) => {
    heads(ws, row, [letter, name, 'Amount (Gh¢)']);
    rows.forEach(([label, v], n) => { put(ws, `A${row + 1 + n}`, n + 1); put(ws, `B${row + 1 + n}`, label); put(ws, `C${row + 1 + n}`, cedis(v) || null, { fmt: MONEY }); });
    put(ws, `B${row + 4}`, 'Total', { bold: true });
    put(ws, `C${row + 4}`, money(`SUM(C${row + 1}:C${row + 3})`, totalMinor), { bold: true, fmt: MONEY, fill: CALC });
  };
  block(8, 'A', 'Cash', [['Vault', b.vault], ['Petty Cash', b.petty], ['Others', b.cashOther]], hand);
  block(14, 'B', 'Electronic Cash', [['MTN MoMo', b.mtn], ['Vodafone/Telecel Cash', b.telecel], ['Others', b.electronicOther]], electronic);
  heads(ws, 20, ['C', 'BANK']);
  heads(ws, 21, ['No.', 'Name of Bank/Financial Institution', 'Account Type', 'Gh¢']);
  const bankEnd = list(ws, 22, 11, b.banks, [undefined, undefined, MONEY], (x) => [x?.name, x?.type, cedis(x?.amount)]);
  put(ws, `B${bankEnd + 1}`, 'Total', { bold: true });
  put(ws, `D${bankEnd + 1}`, money(`SUM(D22:D${bankEnd})`, total(b.banks)), { bold: true, fmt: MONEY, fill: CALC });
  [['Cash on Hand', 'C12', hand], ['Electronic Cash', 'C18', electronic], ['Balances with Banks/Financial Institutions', `D${bankEnd + 1}`, total(b.banks)], ['Grand Total', 'SUM(C3:C5)', b.cash]].forEach(([label, f, v], n) => {
    put(ws, `B${3 + n}`, label, { bold: n === 3 });
    put(ws, `C${3 + n}`, money(f, v), { bold: n === 3, fmt: MONEY, fill: CALC });
  });

  countErrors(ws, 'E1', 'IF(C6=0,1,0)', [!b.cash]);
  flag(ws, 'F1', 'IF(C6=0,"Error!","")', !b.cash);

  // --- Investments -------------------------------------------------------------------------------------
  ws = sheets.investments;
  widths(ws, [14, 38, 18, 19, 17, 17, 18]);
  const investments = (row, name, rows) => {
    put(ws, `A${row}`, 'Item No.', { bold: true, fill: TITLE });
    title(ws, `B${row}:G${row}`, name, 12);
    heads(ws, row + 1, ['A', 'Name of Institution', 'Investment Type', 'Amount (GHS)', 'Placement Date', 'Maturity Date', 'Interest Rate (p. a.)']);
    const end = list(ws, row + 3, 11, rows, [undefined, undefined, MONEY, DATE, DATE, '0.00%'], (x) => [x?.name, null, cedis(x?.amount)]);
    put(ws, `A${row + 2}`, 'Sub-Total A', { bold: true });
    put(ws, `D${row + 2}`, money(`SUM(D${row + 3}:D${end})`, total(rows)), { bold: true, fmt: MONEY, fill: CALC });
    return end;
  };
  const longRow = investments(1, 'Short Term Investment', b.shortInvestments) + 2;
  investments(longRow, 'Long Term Investment', b.longInvestments);

  // --- Receivables and payables ------------------------------------------------------------------------
  const breakdown = (sheet, name, heading, rows, columnWidths) => {
    ws = sheet;
    widths(ws, columnWidths);
    title(ws, 'A1:D1', name, 12);
    heads(ws, 2, ['No.', heading, '% To Total', 'Amount (GHS)']);
    const all = total(rows);
    const end = list(ws, 4, 12, rows, [undefined, '0.00%', MONEY], (x, r) => [x?.name, formula(`IFERROR(D${r}/D$3,0)`, all ? (x?.amount ?? 0) / all : 0), cedis(x?.amount)]);
    put(ws, 'A3', 'Total', { bold: true, fill: HEAD, size: 11 });
    put(ws, 'B3', null, { fill: HEAD });
    put(ws, 'C3', formula(`SUM(C4:C${end})`, all ? 1 : 0), { bold: true, fill: HEAD, size: 11, fmt: '0.00%' });
    put(ws, 'D3', money(`SUM(D4:D${end})`, all), { bold: true, fill: HEAD, size: 11, fmt: MONEY });
  };
  breakdown(sheets.receivables, 'Account Receivables & Other Assets', 'Breakdown', b.receivables, [8, 44, 18, 22]);
  breakdown(sheets.payables, 'Account Payables and Other Liabilities', 'Detail', b.payables, [11, 44, 18, 22]);

  // --- Fixed asset register ----------------------------------------------------------------------------
  ws = sheets.assets;
  widths(ws, [4, 46, 11, 26, 16, 18, 11, 17, 18, 18]);
  title(ws, 'B1:J1', formula(`IF(${PROFILE}!B2="","",${PROFILE}!B2)`, p.name), 12);
  title(ws, 'B2:J3', 'FIXED ASSET REGISTER', 12);
  heads(ws, 4, ['Asset Description', 'Quantity', 'Category (eg. Plants & Equipment, Furniture & Fittings, Computer & Accessories)', 'Date of Acquisition', 'Cost (GH¢)', 'Depn Rate (%)', 'Depreciation Charge for the Year', 'Accumulated Depreciation', 'NBV'], 2);
  const assetEnd = 4 + Math.max(25, d.assets.length + 5);
  for (let r = 5; r <= assetEnd; r += 1) {
    const a = d.assets[r - 5];
    [a?.name, a?.quantity, a?.category, day(a?.acquired), cedis(a?.cost), a?.rate, formula(`F${r}*G${r}`, ((a?.cost ?? 0) / 100) * (a?.rate ?? 0)), cedis(a?.depreciation), money(`F${r}-I${r}`, (a?.cost ?? 0) - (a?.depreciation ?? 0))]
      .forEach((v, n) => put(ws, ws.getCell(r, n + 2).address, v, { size: 11, fmt: [undefined, undefined, undefined, DATE, MONEY, '0.00%', MONEY, MONEY, MONEY][n] }));
  }
  const assetTotal = assetEnd + 1;
  put(ws, `B${assetTotal}`, 'TOTAL', { bold: true });
  const charge = d.assets.reduce((a, x) => a + (x.cost / 100) * (x.rate ?? 0), 0);
  [['F', b.assetCost / 100], ['H', charge], ['I', total(d.assets, 'depreciation') / 100], ['J', (b.assetCost - total(d.assets, 'depreciation')) / 100]].forEach(([c, v]) => put(ws, `${c}${assetTotal}`, formula(`SUM(${c}5:${c}${assetEnd})`, v), { bold: true, fmt: MONEY, fill: CALC }));
  ws.views = [{ state: 'frozen', ySplit: 4 }];

  // --- Borrowings --------------------------------------------------------------------------------------
  ws = sheets.borrowings;
  widths(ws, [24, 38, 22, 24, 17, 17, 20]);
  title(ws, 'A1:G1', 'DETAIL OF BORROWING', 12);
  const lenders = (row, letter, name, heading, rows, min) => {
    put(ws, `A${row}`, letter === 'A' ? 'Item No.' : null, { bold: true, fill: TITLE });
    title(ws, `B${row}:G${row}`, name, 12);
    heads(ws, row + 1, [letter, heading, 'Borrowed Amount (GHS)', 'Principal Balance Outstanding (GHS)', 'Agreement Date', 'Expiry Date', 'Interest Rate (p. a.)']);
    const end = list(ws, row + 3, min, rows, [undefined, MONEY, MONEY, DATE, DATE, '0.00%'], (x) => [x?.name, cedis(x?.borrowed), cedis(x?.balance), day(x?.agreed), day(x?.expires), x?.rate]);
    put(ws, `A${row + 2}`, `Sub-Total ${letter}`, { bold: true });
    put(ws, `C${row + 2}`, money(`SUM(C${row + 3}:C${end})`, total(rows, 'borrowed')), { bold: true, fmt: MONEY, fill: CALC });
    put(ws, `D${row + 2}`, money(`SUM(D${row + 3}:D${end})`, total(rows, 'balance')), { bold: true, fmt: MONEY, fill: CALC });
    return end;
  };
  const longLenders = lenders(3, 'A', 'Short Term Borrowings', 'Name of Institution/Person', d.borrowings.filter((x) => !x.long), 40) + 4;
  lenders(longLenders, 'B', 'Long Term Borrowings', 'Name of Institution', d.borrowings.filter((x) => x.long), 30);
  ws.mergeCells('A2:B2');
  put(ws, 'A2', 'GRAND TOTAL (A + B)', { bold: true });
  put(ws, 'D2', money(`SUM(D5,D${longLenders + 2})`, b.shortBorrowings + b.longBorrowings), { bold: true, fmt: MONEY, fill: CALC });

  // --- Loans paid out, and loans still owed ------------------------------------------------------------
  const SPARE = 20; // blank numbered lines that the totals already include
  ws = sheets.disbursed;
  widths(ws, [7, 38, 18, 20, 20, 17, 19, 22]);
  title(ws, 'A1:H1', period, 12);
  heads(ws, 2, [null, 'NAME OF CLIENT', 'ORIGINAL LOAN AMOUNT', 'LOAN DISBURSEMENT DATE', 'LOAN MATURITY/ EXPIRY DATE', 'NO. OF PAYMENTS AGREED', 'INTEREST RATE (%)\nPER MONTH', 'INTEREST CHARGE TYPE (flat / reducing bal.)']);
  list(ws, 3, d.disbursed.length + SPARE, d.disbursed, [undefined, MONEY, DATE, DATE, undefined, '0.00%', undefined], (l) => [l?.client, cedis(l?.principal), day(l?.disbursed), day(l?.maturity), l?.instalments, l?.rate, l?.charge]);
  ws.views = [{ state: 'frozen', ySplit: 2 }];

  ws = sheets.owed;
  widths(ws, [8, 38, 18, 20, 20, 17, 22, 19, 18, 8]);
  title(ws, 'A1:H1', asAt, 12);
  heads(ws, 2, [null, 'NAME OF CLIENT', 'ORIGINAL LOAN AMOUNT  GHC', 'LOAN DISBURSEMENT DATE', 'LOAN MATURITY/ EXPIRY DATE', 'NO. OF PAYMENTS AGREED', 'LOAN PRINCIPAL BALANCE \n(WITHOUT INTEREST)  GHC', 'INTEREST RATE (%) PER MONTH']);
  const owedEnd = list(ws, 3, d.owed.length + SPARE, d.owed, [undefined, MONEY, DATE, DATE, undefined, MONEY, '0.00%'], (l) => [l?.client, cedis(l?.principal), day(l?.disbursed), day(l?.maturity), l?.instalments, cedis(l?.balance), l?.rate]);
  put(ws, 'I2', money(`SUM(G3:G${owedEnd})`, d.gross), { bold: true, fmt: MONEY, border: false });
  put(ws, 'J2', formula(`COUNT(G3:G${owedEnd})`, d.owed.length), { bold: true, border: false });
  ws.views = [{ state: 'frozen', ySplit: 2 }];

  // --- Loan classification -----------------------------------------------------------------------------
  ws = sheets.classes;
  widths(ws, [20, 28, 28, 28, 10]);
  title(ws, 'A1:D1', 'A. LOAN CLASSIFICATION');
  ws.mergeCells('A2:B4');
  put(ws, 'A2', 'Loan Classification', { bold: true, fill: HEAD });
  ws.mergeCells('C2:D2');
  put(ws, 'C2', 'Management Account (GH¢)', { bold: true, fill: HEAD });
  put(ws, 'C3', 'Gross Loans', { bold: true, fill: HEAD });
  put(ws, 'D3', 'Minimum Required Provision', { bold: true, fill: HEAD });
  ws.mergeCells('C4:D4');
  put(ws, 'C4', asAt, { bold: true, fill: HEAD });
  d.classes.forEach((c, n) => {
    const r = 5 + n;
    put(ws, `A${r}`, c.label);
    put(ws, `B${r}`, c.rate, { bold: true, fmt: '0%' });
    put(ws, `C${r}`, cedis(c.amount) || null, { fmt: MONEY });
    put(ws, `D${r}`, formula(`C${r}*B${r}`, (c.amount / 100) * c.rate), { fmt: MONEY, fill: CALC });
  });
  const required = d.classes.reduce((a, c) => a + (c.amount / 100) * c.rate, 0);
  const booked = b.allowance / 100;
  const grossLoans = d.gross / 100;
  const npl = total(d.classes.slice(2)) / 100;
  const under = Math.max(0, required - booked);
  [
    [12, 'Total', formula('SUM(C5:C11)', grossLoans)], [13, 'Less: Provision Booked', booked], [14, 'Under Provision', formula('IF(C13<D12,D12-C13,0)', under)],
    [15, 'Over Provision', formula('IF(C13>D12,C13-D12,0)', Math.max(0, booked - required))], [16, 'Total Advances (Net)', formula('C12-C13-C14', grossLoans - booked - under)],
  ].forEach(([r, label, v]) => { put(ws, `B${r}`, label, { bold: true }); put(ws, `C${r}`, v, { bold: true, fmt: MONEY, fill: v?.formula ? CALC : undefined }); });
  put(ws, 'D12', formula('SUM(D5:D11)', required), { bold: true, fmt: MONEY, fill: CALC });
  flag(ws, 'E12', `IF(ROUND(C12-${BS}!C7,2)=0,"","Error!")`, false);
  heads(ws, 20, ['Asset Quality Indicators', 'Management Account'], 2);
  const ratioOf = (x, y) => (y ? x / y : 0);
  [[21, 'Gross NPL', 'SUM(C7:C11)', npl, MONEY], [22, 'Gross NPL Ratio', 'IFERROR(C21/C12,0)', ratioOf(npl, grossLoans), '0.00%'], [23, 'Loan Loss Provision', 'C13', booked, MONEY], [24, 'Loan Loss Ratio', 'IFERROR(C23/C12,0)', ratioOf(booked, grossLoans), '0.00%']]
    .forEach(([r, label, f, v, fmt]) => { put(ws, `B${r}`, label); put(ws, `C${r}`, formula(f, v), { fmt, fill: CALC }); });

  // --- Balance sheet -----------------------------------------------------------------------------------
  ws = sheets.balance;
  widths(ws, [11, 60, 24, 10]);
  title(ws, 'A1:C1', 'SUMMARY BALANCE SHEET AS AT');
  title(ws, 'A2:C2', formula(`UPPER(TEXT(${PROFILE}!E12,"D MMMM, YYYY"))`, longDate(d.to)));
  heads(ws, 3, ['Item Code', 'ASSETS', 'GH¢']);
  heads(ws, 4, ['A', 'ASSETS', null]);
  const netAssets = b.assetCost - b.accumulatedDepreciation;
  statement(5, [
    ['1.1.0', 'Cash on hand and Due from Bank', money("'CASH AND BANK'!C6", b.cash)],
    ['1.2.0', 'Short Term Investments', money("'INVESTMENT ASSETS'!D3", total(b.shortInvestments))],
    ['1.5.1', 'Gross Loan Portfolio', money(`ROUND(SUM('LOANS OUSTANDING'!G3:G${owedEnd}),2)`, d.gross)],
    ['1.5.2', 'Impairment Loss Allowance', money(`-${LC}!C13`, -b.allowance || 0)],
    ['1.5.3', 'Net Loan Portfolio', money('C7+C8', d.gross - b.allowance), true],
    ['1.6.0', 'Accounts Receivable and other Assets', money("'ACC RECEIVABLES & OTHER ASSETS'!D3", total(b.receivables))],
    ['1.4.0', 'Long term Investments', money(`'INVESTMENT ASSETS'!D${longRow + 2}`, total(b.longInvestments))],
    ['1.7.2', 'Fixed Assets', money(`'FIXED ASSET REGISTER'!F${assetTotal}`, b.assetCost)],
    ['1.7.3', 'Less: Accumulated Depreciation', cedis(-b.accumulatedDepreciation || 0)],
    ['1.8.0', 'Net Fixed Assets', money('C12+C13', netAssets), true],
    [null, 'Total Assets', money('ROUND((C5+C6+C9+C10+C11+C14),2)', b.totalAssets), true],
  ]);
  heads(ws, 17, ['B', 'LIABILITIES AND SHAREHOLDERS FUND', null]);
  statement(18, [
    ['2.1.0', 'Security Deposit', cedis(b.securityDeposit)],
    ['2.2.0', 'Short term Borrowing', money('BORROWINGS!D5', b.shortBorrowings)],
    ['2.3.0', 'Long term borrowing', money(`BORROWINGS!D${longLenders + 2}`, b.longBorrowings)],
    [null, 'Total Borrowing', money('C19+C20', b.shortBorrowings + b.longBorrowings), true],
    ['2.4.0', 'Interest payable on funding liabilities', cedis(b.interestPayable)],
    ['2.5.0', 'Accounts Payable & Other Liabilities', money("'ACC PAYABLES & OTHER LIABILITIE'!D3", total(b.payables))],
    ['2.7.0', 'Total liabilities', money('C18+C21+C22+C23', b.liabilities), true],
  ]);
  heads(ws, 26, [null, "Shareholders' Funds", null]);
  statement(27, [
    ['2.8.0', 'Paid-up Capital / Contributed Capital', cedis(b.capital)],
    ['2.8.1', 'Drawings', cedis(b.drawings)],
    ['2.11.1', 'Income Surplus', cedis(b.surplus)],
    ['2.11.2', 'Current Period P& L', money(`${IS}!C24`, i.profit)],
    ['2.12.0', 'Other Reserves', cedis(b.reserves)],
    ['2.13.0', 'Total Equity', money('SUM(C27:C31)', b.equity), true],
    ['2.14.0', 'Total Liabilities & Equity', money('ROUND((C24+C32),2)', b.liabilities + b.equity), true],
  ]);
  flag(ws, 'D7', `IF(ROUND(C7-${LC}!C12,2)=0,"","Error!")`, false);
  flag(ws, 'E7', `IF(ROUND(C7-${LC}!C12,2)=0,"","Gross Loan Portfolio MUST be equal to the Loan Classification (Gross Loan)!")`, false);
  const unbalanced = b.totalAssets !== b.liabilities + b.equity;
  flag(ws, 'D33', 'IF(C15=C33,"","Error!")', unbalanced);
  for (const [ref, v] of [['5', b.cash], ['8', b.allowance], ['12', b.assetCost], ['13', b.accumulatedDepreciation], ['27', b.capital]]) flag(ws, `D${ref}`, `IF(C${ref}=0,"Error!","")`, !v);
  countErrors(ws, 'D1', 'IF(C33=C15,0,1)+IF(C5=0,1,0)+IF(C7=0,1,0)+IF(C8=0,1,0)+IF(C12=0,1,0)+IF(C13=0,1,0)+IF(C27=0,1,0)+IF(C33=0,1,0)', [unbalanced, !b.cash, !d.gross, !b.allowance, !b.assetCost, !b.accumulatedDepreciation, !b.capital, !(b.liabilities + b.equity)]);
  put(ws, 'E1', 'Errors', { border: false, color: 'FFFF0000' });

  // --- Ratios (hidden in the original too) -------------------------------------------------------------
  ws = sheets.ratio;
  widths(ws, [6, 46, 60, 20, 18]);
  [['NAME OF ENTERPRISE', 'B2', p.name], ['HEAD OFFICE LOCATION', 'B4', p.location], ['DIGITAL ADDRESS', 'E6', p.digitalAddress], ['NAME OF PROPRIETOR', 'B10', p.proprietor], ['CONTACT NUMBER', 'E8', p.phone], ['REGION', 'E4', p.region], ['LICENSE NUMBER', 'B8', p.membershipNo], ['EMAIL ADDRESS', 'B12', p.email]]
    .forEach(([label, ref, v], n) => {
      ws.mergeCells(`A${n + 1}:B${n + 1}`);
      ws.mergeCells(`C${n + 1}:E${n + 1}`);
      put(ws, `A${n + 1}`, label, { bold: true });
      put(ws, `C${n + 1}`, formula(`${PROFILE}!${ref}&""`, v ?? ''));
    });
  heads(ws, 9, ['NO.', 'PARAMETER/ INDICATOR', 'Definition/ formula for the ratio', 'Calculated Ratios', null]);
  const A = b.totalAssets, E = b.equity, L = b.liabilities, G = d.gross, N = i.profit, R = i.revenue, F = i.financial; // eslint-disable-line one-var
  const inv = total(b.shortInvestments) + total(b.longInvestments);
  const debt = b.shortBorrowings + b.longBorrowings;
  const liquid = b.cash + inv;
  const par30 = total(d.classes.slice(2));
  const largest = sum(d.owed.map((l) => l.balance).sort((x, y) => y - x).slice(0, 20));
  const is = (r) => `${IS}!C${r}`;
  const bs = (r) => `${BS}!C${r}`;
  const nplSum = `SUM(${LC}!C7:C11)`;
  // [code, name, definition, numerator, denominator, values, '>' or '<', threshold]; a lone name is a section heading.
  const ratios = [
    ['PROFITABILITY & SUSTAINABILITY'],
    ['PS1', 'Return on Assets', 'Net operating income after taxes / Total assets', is(24), bs(15), N, A, '>', 0.2],
    ['PS2', 'Return on Equity', 'Net operating income after taxes / Total equity', is(24), bs(32), N, E, '>', 0.2],
    [null, 'Return on Earning Assets', 'Net operating income after taxes / (Investments + Loan portfolio)', is(24), `(${bs(6)}+${bs(11)}+${bs(7)})`, N, inv + G, '>', 0.2],
    ['PS3', 'Operational Sustainability (OSS) expressed as percentage', 'Operating income / (Financing costs + Loan loss provisions + Operating costs)', is(8), `(${is(10)}+${is(18)}+${is(12)})`, R, F + i.operatingExpense + i.provision, '>', 1],
    ['PS5', 'Net Profit Margin', 'Net income after tax / Total revenue', is(24), is(8), N, R, '>', 0.2],
    ['PS7', 'Financial Expense Ratio', 'Interest and fees on funding liabilities / Gross loan portfolio', is(10), bs(7), F, G, '<', 0.05],
    ['LIQUIDITY'],
    [null, 'Gearing', 'Total liabilities / Total equity', bs(24), bs(32), L, E, '<', 8],
    [null, 'Liquid Assets to Total Assets', '(Cash and due from bank + Investments) / Total assets', `(${bs(5)}+${bs(6)}+${bs(11)})`, bs(15), liquid, A, '>', 0.25],
    [null, 'Cash Collateral to Liquid Assets', 'Cash collateral / (Cash and due from bank + Investments)', bs(18), `(${bs(5)}+${bs(6)}+${bs(11)})`, b.securityDeposit, liquid, '<', 0.8],
    [null, 'Net Loans to Total Assets', 'Net loan portfolio / Total assets', bs(9), bs(15), G - b.allowance, A, '>', 0.5],
    [null, 'PPE to Total Assets', 'Net fixed assets / Total assets', bs(14), bs(15), netAssets, A, '<', 0.25],
    [null, 'Borrowings to Total Assets', 'Total borrowings / Total assets', bs(21), bs(15), debt, A, '<', 0.8],
    [null, 'Gross Loans to Borrowings', 'Gross loan portfolio / Total borrowings', bs(7), bs(21), G, debt, '>', 0.7],
    ['ASSETS/ LIABILITY MANAGEMENT & FINANCIAL STRUCTURE'],
    ['FS1', 'Total Asset', null, bs(15), null, A],
    ['FS2', 'Capital to Assets Ratio', 'Total equity / Total assets', bs(32), bs(15), E, A, '>', 0.2],
    ['FS3', 'Gross Loan Portfolio to Total Assets Ratio', 'Gross loan portfolio / Total assets', bs(7), bs(15), G, A, '>', 0.5],
    [null, '20 Largest Loans to Gross Loans Ratio', '20 largest loans / Gross loan portfolio', String(largest / 100), bs(7), largest, G, '<', 0.2],
    ['FS4', 'Debt to Equity Ratio', 'Total liabilities / Total equity', bs(24), bs(32), L, E, '<', 0.7],
    ['FS6', 'Yield on Gross Portfolio', 'Interest, fees and commissions on the loan portfolio / Gross loan portfolio', `(${is(5)}+${is(7)})`, bs(7), i.interest + i.other, G, '>', 0.2],
    ['FS8', 'Yield on Investments', 'Interest, fees and commissions on investments / Investments', is(6), `(${bs(6)}+${bs(11)})`, i.investments, inv, '>', 0.2],
    ['FS10', 'Cost of Funds Ratio*', 'Financial expenses on funding liabilities / Borrowings', is(10), bs(21), F, debt, '<', 0.02],
    ['FS11', 'Liquid Ratio', '(Cash + Trade investments) / (Security deposit + Short-term borrowings + Interest payable + Accounts payable)', `(${bs(5)}+${bs(6)})`, `(${bs(18)}+${bs(19)}+${bs(22)}+${bs(23)})`, b.cash + total(b.shortInvestments), b.securityDeposit + b.shortBorrowings + b.interestPayable + total(b.payables), '>', 1.5],
    ['EFFICIENCY'],
    ['E1', 'Operating Expenses Ratio', 'Operating expense / Gross loan portfolio', is(18), bs(7), i.operatingExpense, G, '<', 0.2],
    ['E2', 'Personnel Expense Ratio', 'Personnel expense / Gross loan portfolio', is(15), bs(7), i.personnel, G, '<', 0.2],
    ['E3', 'Administrative Expense Ratio', 'Administrative expense / Gross loan portfolio', is(17), bs(7), i.administrative, G, '<', 0.2],
    ['E4', 'Cost Income Ratio', 'Operating expense / Total revenue', is(18), is(8), i.operatingExpense, R, '<', 0.7],
    ['PORTFOLIO QUALITY'],
    ['PQ2', 'Portfolio at Risk > 30 days.', 'Loans with payments past due > 30 days / Gross loan portfolio', nplSum, `${LC}!C12`, par30, G, '<', 0.05],
    ['PQ3', 'PAR> 30 days to Equity', 'Portfolio at risk > 30 days / Equity', nplSum, bs(32), par30, E, '<', 0.05],
    ['DETAILS ABOUT STAFF & MANAGEMENT'],
  ];
  const verdict = (r, op, limit, v) => formula(`IF(D${r}${op}${limit},"Satisfactory","Not Satisfactory")`, (op === '>' ? v > limit : v < limit) ? 'Satisfactory' : 'Not Satisfactory');
  ratios.forEach(([code, name, definition, top, bottom, x, y, op, limit], n) => {
    const r = 10 + n;
    if (name === undefined) { heads(ws, r, [null, code, null, null, null]); return; }
    put(ws, `A${r}`, code);
    put(ws, `B${r}`, name);
    put(ws, `C${r}`, definition);
    put(ws, `D${r}`, bottom ? formula(`IFERROR(${top}/${bottom},0)`, ratioOf(x, y)) : money(top, x), { fmt: bottom ? '0.00%' : MONEY, fill: CALC });
    put(ws, `E${r}`, op ? verdict(r, op, limit, ratioOf(x, y)) : null);
  });
  const members = p.committee ?? [];
  [['G4', 'Number of Board Members', members.length, 3], ['G5', 'Number of Board Meetings held during the period', p.boardMeetings ?? 0, 2]].forEach(([code, name, v, limit], n) => {
    const r = 10 + ratios.length + n;
    [code, name, null, v, verdict(r, '>', limit, v)].forEach((x, c) => put(ws, ws.getCell(r, c + 1).address, x));
  });

  // --- People ------------------------------------------------------------------------------------------
  const people = [undefined, undefined, undefined, 'dd/mm/yyyy', undefined, undefined];
  const person = (x) => [x?.name, x?.designation, x?.qualification, day(x?.appointed), x?.phone, x?.card];
  ws = sheets.staff;
  widths(ws, [8, 36, 30, 28, 20, 20, 24]);
  title(ws, 'A1:G1', 'LIST OF KEY MANAGEMENT STAFF', 12);
  heads(ws, 2, ['S/N', 'NAME OF STAFF', 'DESIGNATION', 'QUALIFICATION', 'APPOINTMENT DATE', 'TEL NO.', 'GHANA CARD NO.']);
  const staffRow = list(ws, 3, 8, d.staff.filter((s) => s.management), people, person) + 2;
  title(ws, `A${staffRow}:G${staffRow}`, 'LIST OF  STAFF', 12);
  heads(ws, staffRow + 1, ['S/N', 'NAME OF STAFF', 'DESIGNATION', 'EDUCATIONAL QUALIFICATION', 'APPOINTMENT DATE', 'TEL NO.', 'GHANA CARD NO.']);
  list(ws, staffRow + 2, 20, d.staff.filter((s) => !s.management), people, person);

  ws = sheets.committee;
  widths(ws, [9, 36, 22, 30, 20, 20, 24, 30]);
  title(ws, 'A1:H1', 'LIST OF  ADVISORY COMMITTEE MEMBERS', 12);
  heads(ws, 2, ['S/N', 'NAME OF STAFF', 'DESIGNATION', 'EDUCATIONAL QUALIFICATION', 'APPOINTMENT DATE', 'TEL NO.', 'GHANA CARD NO.', 'NUMBER OF MEETINGS ATTENDED WITHIN THE YEAR']);
  list(ws, 3, 6, members, [...people, undefined], (x) => [...person(x), x?.meetings]);
  return wb;
}
