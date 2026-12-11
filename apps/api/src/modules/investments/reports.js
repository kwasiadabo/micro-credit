/**
 * Investment reports (category "Investments", needs investments.view). Same shape as every report:
 * { columns, rows, totals?, summary? } for the screen, PDF and Excel.
 */
import { Op } from 'sequelize';
import { addDays, sum } from '@mc/shared';
import { badRequest } from '../../lib/errors.js';
import { today } from '../../lib/time.js';
import { wordsWhere } from '../../lib/search.js';
import { Branch, Investment, InvestmentPayment, InvestmentProduct, Investor } from '../../models/index.js';
import { assertInvestmentScope, earlyRateOf, earnedTo, interestFor, investmentScope } from './investments.service.js';

const range = (from, to) => ({ ...(from && { [Op.gte]: from }), ...(to && { [Op.lte]: to }) });
const totalsFor = (rows, columns, label = 'Total') => {
  const t = { [columns[0].key]: label };
  for (const c of columns) if (c.type === 'money' || c.sum) t[c.key] = sum(rows.map((r) => Number(r[c.key] ?? 0)));
  return t;
};
const FREQ = { MATURITY: 'At maturity', MONTHLY: 'Monthly', QUARTERLY: 'Quarterly' };
const INSTRUCTION = { PAYOUT: 'Pay out', ROLLOVER_PRINCIPAL: 'Roll over principal', ROLLOVER_ALL: 'Roll over all' };
const STATUS = { PENDING: 'Awaiting approval', ACTIVE: 'Running', PAYOUT_DUE: 'Awaiting payout', CLOSED: 'Closed', REJECTED: 'Rejected' };
const KIND = { INTEREST: 'Interest', MATURITY: 'Maturity', EARLY_CLOSE: 'Early closing' };
const PAY_STATUS = { SCHEDULED: 'Scheduled', DUE: 'Due', PAID: 'Paid', ROLLED: 'Rolled over', CANCELLED: 'Cancelled' };

const include = [
  { model: Investor, as: 'investor', attributes: ['id', 'investorNo', 'name', 'phone', 'tin'] },
  { model: InvestmentProduct, as: 'product', attributes: ['id', 'code', 'name'] },
  { model: Branch, as: 'branch', attributes: ['id', 'name'] },
];
function invWhere(user, f, extra = {}) {
  const where = { ...extra, ...investmentScope(user) };
  if (f.branchId && where.branchId === undefined) where.branchId = f.branchId;
  if (f.investmentProductId) where.productId = f.investmentProductId;
  if (f.investorId) where.investorId = f.investorId;
  const words = wordsWhere(f.q, ['investmentNo', '$investor.name$', '$investor.investorNo$', '$investor.phone$']);
  if (words) Object.assign(where, words);
  return where;
}
const base = (i) => ({ investmentNo: i.investmentNo, investor: i.investor?.name, investorNo: i.investor?.investorNo, phone: i.investor?.phone, product: i.product?.code, branch: i.branch?.name });
const baseCols = [
  { key: 'investmentNo', label: 'Investment', type: 'text', width: 1.2 },
  { key: 'investor', label: 'Investor', type: 'text', width: 2 },
  { key: 'product', label: 'Product', type: 'text', width: 1 },
  { key: 'branch', label: 'Branch', type: 'text', width: 1.2 },
];

export const INVESTMENT_REPORTS = {
  'investment-register': {
    title: 'Investment register',
    description: 'Every investment: investor, product, amount, rate, term, start and maturity, interest earned to date, paid and tax withheld, and status.',
    permission: 'investments.view',
    category: 'Investments',
    filters: ['from', 'to', 'branchId', 'investmentProductId', 'investmentStatus', 'q'],
    async run(user, f) {
      const where = invWhere(user, f, f.investmentStatus ? { status: f.investmentStatus } : {});
      if (f.from || f.to) where.startDate = range(f.from, f.to);
      const list = await Investment.findAll({ where, include, order: [['startDate', 'ASC'], ['id', 'ASC']], subQuery: false });
      const paid = new Map();
      if (list.length) {
        for (const r of await InvestmentPayment.findAll({ where: { investmentId: list.map((i) => i.id), status: 'PAID' }, attributes: ['investmentId', [InvestmentPayment.sequelize.fn('SUM', InvestmentPayment.sequelize.col('interest')), 'interest'], [InvestmentPayment.sequelize.fn('SUM', InvestmentPayment.sequelize.col('wht')), 'wht']], group: ['investmentId'], raw: true })) paid.set(r.investmentId, { interest: Number(r.interest ?? 0), wht: Number(r.wht ?? 0) });
      }
      const columns = [
        ...baseCols,
        { key: 'amount', label: 'Amount', type: 'money' },
        { key: 'rate', label: 'Rate %', type: 'pct', width: 0.7 },
        { key: 'standard', label: 'Standard %', type: 'text', width: 0.7 },
        { key: 'term', label: 'Months', type: 'int', width: 0.6 },
        { key: 'start', label: 'Start', type: 'date' },
        { key: 'maturity', label: 'Matures', type: 'date' },
        { key: 'payout', label: 'Interest paid', type: 'text', width: 1 },
        { key: 'earned', label: 'Earned to date', type: 'money' },
        { key: 'paid', label: 'Interest paid', type: 'money' },
        { key: 'wht', label: 'Tax withheld', type: 'money' },
        { key: 'status', label: 'Status', type: 'text', width: 1.1 },
      ];
      const rows = list.map((i) => ({
        ...base(i), amount: i.amount, rate: Number(i.ratePct), standard: i.standardRatePct != null ? `${Number(i.standardRatePct)} (agreed)` : '', term: i.termMonths, start: i.startDate, maturity: i.maturityDate, payout: FREQ[i.payoutFrequency],
        earned: ['PENDING', 'REJECTED'].includes(i.status) ? 0 : earnedTo(i), paid: paid.get(i.id)?.interest ?? 0, wht: paid.get(i.id)?.wht ?? 0,
        status: i.earlyCloseRequest && i.status === 'ACTIVE' ? 'Early closing asked' : STATUS[i.status],
      }));
      const running = list.filter((i) => ['ACTIVE', 'PAYOUT_DUE'].includes(i.status));
      return {
        columns, rows, totals: totalsFor(rows, columns),
        summary: [
          { label: 'Investments', value: rows.length, type: 'int' },
          { label: 'Running', value: running.length, type: 'int' },
          { label: 'Funds held (running)', value: sum(running.map((i) => i.amount)), type: 'money' },
          { label: 'Interest earned to date', value: sum(rows.map((r) => r.earned)), type: 'money' },
        ],
      };
    },
  },

  'investment-maturities': {
    title: 'Investment maturity schedule',
    description: 'Investments maturing in a period with what falls due — principal, final interest, tax and what the investor receives — and the cash needed after rollovers.',
    permission: 'investments.view',
    category: 'Investments',
    filters: ['from', 'to', 'branchId', 'investmentProductId', 'q'],
    async run(user, f) {
      const from = f.from ?? today();
      const to = f.to ?? addDays(from, 30);
      const list = await Investment.findAll({ where: invWhere(user, f, { status: ['ACTIVE', 'PAYOUT_DUE'], maturityDate: range(from, to), closeType: { [Op.or]: [null, 'MATURITY'] } }), include, order: [['maturityDate', 'ASC'], ['id', 'ASC']], subQuery: false });
      const last = new Map();
      if (list.length) for (const p of await InvestmentPayment.findAll({ where: { investmentId: list.map((i) => i.id), kind: 'MATURITY' } })) last.set(p.investmentId, p);
      const columns = [
        { key: 'maturity', label: 'Matures', type: 'date' },
        ...baseCols.slice(0, 2),
        { key: 'phone', label: 'Phone', type: 'text', width: 1.2 },
        ...baseCols.slice(2),
        { key: 'amount', label: 'Principal', type: 'money' },
        { key: 'interest', label: 'Final interest', type: 'money' },
        { key: 'wht', label: 'Tax', type: 'money' },
        { key: 'due', label: 'Due to investor', type: 'money' },
        { key: 'instruction', label: 'Instruction', type: 'text', width: 1.2 },
        { key: 'cash', label: 'Cash needed', type: 'money' },
      ];
      const rows = list.map((i) => {
        const p = last.get(i.id);
        const net = (p?.interest ?? 0) - (p?.wht ?? 0);
        const cash = i.maturityInstruction === 'PAYOUT' ? i.amount + net : i.maturityInstruction === 'ROLLOVER_PRINCIPAL' ? net : 0;
        return { maturity: i.maturityDate, ...base(i), amount: i.amount, interest: p?.interest ?? 0, wht: p?.wht ?? 0, due: i.amount + net, instruction: INSTRUCTION[i.maturityInstruction], cash };
      });
      return { columns, rows, totals: totalsFor(rows, columns), filtersApplied: { from, to }, summary: [{ label: 'Maturing', value: rows.length, type: 'int' }, { label: 'Principal maturing', value: sum(rows.map((r) => r.amount)), type: 'money' }, { label: 'Cash needed', value: sum(rows.map((r) => r.cash)), type: 'money' }] };
    },
  },

  'investment-interest': {
    title: 'Investment interest: accrued and payable',
    description: 'As at a date, for each running investment: interest earned so far, interest fallen due, paid, due and not yet paid, and earned but not yet due (accrued).',
    permission: 'investments.view',
    category: 'Investments',
    filters: ['date', 'branchId', 'investmentProductId', 'q'],
    async run(user, f) {
      const asOf = f.date ?? today();
      const list = await Investment.findAll({
        where: invWhere(user, f, { startDate: { [Op.lte]: asOf }, approvedAt: { [Op.ne]: null }, [Op.or]: [{ closedDate: null }, { closedDate: { [Op.gt]: asOf } }, { status: 'PAYOUT_DUE' }] }),
        include, order: [['investmentNo', 'ASC']], subQuery: false,
      });
      const pays = new Map();
      if (list.length) for (const p of await InvestmentPayment.findAll({ where: { investmentId: list.map((i) => i.id), status: ['DUE', 'PAID', 'ROLLED'], dueDate: { [Op.lte]: asOf } } })) pays.set(p.investmentId, [...(pays.get(p.investmentId) ?? []), p]);
      const columns = [
        ...baseCols,
        { key: 'amount', label: 'Principal', type: 'money' },
        { key: 'rate', label: 'Rate %', type: 'pct', width: 0.7 },
        { key: 'earned', label: 'Earned to date', type: 'money' },
        { key: 'booked', label: 'Fallen due', type: 'money' },
        { key: 'paid', label: 'Paid (gross)', type: 'money' },
        { key: 'payable', label: 'Due, unpaid (net)', type: 'money' },
        { key: 'accrued', label: 'Accrued, not yet due', type: 'money' },
      ];
      const rows = list.map((i) => {
        const ps = pays.get(i.id) ?? [];
        const end = [asOf, i.maturityDate, i.closedDate].filter(Boolean).sort()[0];
        const earned = interestFor(i.amount, i.closeType === 'EARLY' && i.closedDate <= asOf ? earlyRateOf(i) : i.ratePct, Math.max(0, Math.round((Date.parse(end) - Date.parse(i.startDate)) / 86_400_000)));
        const booked = sum(ps.map((p) => p.interest));
        return {
          ...base(i), amount: i.amount, rate: Number(i.ratePct), earned, booked,
          paid: sum(ps.filter((p) => p.status === 'PAID' && p.paidDate <= asOf).map((p) => p.interest)),
          payable: sum(ps.filter((p) => p.status === 'DUE' || (p.status === 'PAID' && p.paidDate > asOf)).map((p) => p.interest - p.wht)),
          accrued: Math.max(0, earned - booked),
        };
      });
      return { columns, rows, totals: totalsFor(rows, columns), filtersApplied: { date: asOf }, summary: [{ label: 'Investments', value: rows.length, type: 'int' }, { label: 'Due, unpaid', value: sum(rows.map((r) => r.payable)), type: 'money' }, { label: 'Accrued, not yet due', value: sum(rows.map((r) => r.accrued)), type: 'money' }] };
    },
  },

  'investment-payments': {
    title: 'Investment payments',
    description: 'Interest, maturity and early-closing payments by due date: what is scheduled, due, paid or rolled over, with tax and the amount to the investor.',
    permission: 'investments.view',
    category: 'Investments',
    filters: ['from', 'to', 'branchId', 'investmentProductId', 'q'],
    async run(user, f) {
      const from = f.from ?? today();
      const to = f.to ?? addDays(from, 30);
      const list = await InvestmentPayment.findAll({
        where: { dueDate: range(from, to), status: { [Op.ne]: 'CANCELLED' } },
        include: [{ model: Investment, as: 'investment', where: invWhere(user, f), include }],
        order: [['dueDate', 'ASC'], ['id', 'ASC']], subQuery: false,
      });
      const columns = [
        { key: 'due', label: 'Due', type: 'date' },
        ...baseCols.slice(0, 2),
        { key: 'kind', label: 'Payment', type: 'text', width: 1 },
        { key: 'interest', label: 'Interest', type: 'money' },
        { key: 'wht', label: 'Tax', type: 'money' },
        { key: 'principal', label: 'Principal', type: 'money' },
        { key: 'net', label: 'To investor', type: 'money' },
        { key: 'status', label: 'Status', type: 'text', width: 0.9 },
        { key: 'paidDate', label: 'Paid', type: 'date' },
        { key: 'adviceNo', label: 'Advice', type: 'text', width: 1.1 },
      ];
      const rows = list.map((p) => ({ due: p.dueDate, ...base(p.investment), kind: KIND[p.kind], interest: p.interest, wht: p.wht, principal: p.principal, net: p.net, status: PAY_STATUS[p.status], paidDate: p.paidDate, adviceNo: p.adviceNo ?? '' }));
      return { columns, rows, totals: totalsFor(rows, columns), filtersApplied: { from, to }, summary: [{ label: 'Payments', value: rows.length, type: 'int' }, { label: 'Paid', value: sum(list.filter((p) => p.status === 'PAID').map((p) => p.net)), type: 'money' }, { label: 'Still to pay', value: sum(list.filter((p) => ['DUE', 'SCHEDULED'].includes(p.status)).map((p) => p.net)), type: 'money' }] };
    },
  },

  'investor-statement': {
    title: 'Investor statement',
    description: 'One investor: each investment with every payment — interest, tax withheld, principal returned — and what is still running.',
    permission: 'investments.view',
    category: 'Investments',
    filters: ['investorId', 'from', 'to'],
    async run(user, f) {
      if (!f.investorId) throw badRequest('Choose the investor');
      const investor = await Investor.findByPk(f.investorId);
      if (!investor) throw badRequest('Unknown investor');
      assertInvestmentScope(user, investor);
      const list = await Investment.findAll({ where: { investorId: investor.id, status: { [Op.ne]: 'REJECTED' } }, include: [{ model: InvestmentProduct, as: 'product', attributes: ['code', 'name'] }, { model: InvestmentPayment, as: 'payments' }], order: [['startDate', 'ASC'], ['id', 'ASC'], [{ model: InvestmentPayment, as: 'payments' }, 'seq', 'ASC']] });
      const inRange = (d) => (!f.from || d >= f.from) && (!f.to || d <= f.to);
      const columns = [
        { key: 'date', label: 'Date', type: 'date' },
        { key: 'investmentNo', label: 'Investment', type: 'text', width: 1.2 },
        { key: 'details', label: 'Details', type: 'text', width: 3 },
        { key: 'invested', label: 'Invested', type: 'money' },
        { key: 'interest', label: 'Interest', type: 'money' },
        { key: 'wht', label: 'Tax withheld', type: 'money' },
        { key: 'principal', label: 'Principal back', type: 'money' },
        { key: 'paid', label: 'Paid to you', type: 'money' },
      ];
      const rows = [];
      for (const i of list) {
        if (inRange(i.startDate)) rows.push({ date: i.startDate, investmentNo: i.investmentNo, details: `${i.product?.name}: ${i.termMonths} months at ${Number(i.ratePct)}% a year, interest ${FREQ[i.payoutFrequency].toLowerCase()}, matures ${i.maturityDate}${i.fundedBy === 'ROLLOVER' ? ' (rolled over)' : ''}${i.status === 'PENDING' ? ' — awaiting approval' : ''}`, invested: i.amount, interest: 0, wht: 0, principal: 0, paid: 0 });
        for (const p of i.payments.filter((x) => ['PAID', 'ROLLED'].includes(x.status) && inRange(x.paidDate ?? x.dueDate))) {
          const rolled = p.status === 'ROLLED';
          rows.push({ date: p.paidDate ?? p.dueDate, investmentNo: i.investmentNo, details: `${KIND[p.kind]}${p.periodFrom ? ` ${p.periodFrom} – ${p.periodTo}` : ''}${rolled ? ', rolled over' : `, ${p.adviceNo}`}`, invested: 0, interest: p.interest, wht: p.wht, principal: rolled ? 0 : p.principal, paid: rolled ? 0 : p.net });
        }
      }
      const running = list.filter((i) => ['ACTIVE', 'PAYOUT_DUE'].includes(i.status));
      return {
        title: `Investor statement — ${investor.name} (${investor.investorNo})`,
        columns, rows, totals: totalsFor(rows, columns),
        summary: [{ label: 'Running investments', value: running.length, type: 'int' }, { label: 'Invested now', value: sum(running.map((i) => i.amount)), type: 'money' }, { label: 'Interest paid (gross)', value: sum(rows.map((r) => r.interest)), type: 'money' }, { label: 'Tax withheld', value: sum(rows.map((r) => r.wht)), type: 'money' }],
      };
    },
  },

  'investment-wht': {
    title: 'Withholding tax on investment interest',
    description: 'Tax withheld from investors\' interest in a period (booked when the interest fell due): investor, TIN, gross interest, rate and tax, for the monthly GRA return.',
    permission: 'investments.view',
    category: 'Investments',
    filters: ['from', 'to', 'branchId', 'q'],
    async run(user, f) {
      const from = f.from ?? `${today().slice(0, 7)}-01`;
      const to = f.to ?? today();
      const list = await InvestmentPayment.findAll({
        where: { dueDate: range(from, to), status: ['DUE', 'PAID', 'ROLLED'], wht: { [Op.ne]: 0 } },
        include: [{ model: Investment, as: 'investment', where: invWhere(user, f), include }],
        order: [['dueDate', 'ASC'], ['id', 'ASC']], subQuery: false,
      });
      const columns = [
        { key: 'date', label: 'Date', type: 'date' },
        { key: 'investor', label: 'Investor', type: 'text', width: 2 },
        { key: 'tin', label: 'TIN', type: 'text', width: 1.2 },
        { key: 'investmentNo', label: 'Investment', type: 'text', width: 1.2 },
        { key: 'interest', label: 'Gross interest', type: 'money' },
        { key: 'rate', label: 'Rate %', type: 'pct', width: 0.6 },
        { key: 'wht', label: 'Tax withheld', type: 'money' },
      ];
      const rows = list.map((p) => ({ date: p.dueDate, investor: p.investment.investor?.name, tin: p.investment.investor?.tin ?? '', investmentNo: p.investment.investmentNo, interest: p.interest, rate: Number(p.investment.whtPct), wht: p.wht }));
      return { columns, rows, totals: totalsFor(rows, columns), filtersApplied: { from, to }, summary: [{ label: 'Payments', value: rows.length, type: 'int' }, { label: 'Tax withheld', value: sum(rows.map((r) => r.wht)), type: 'money' }] };
    },
  },
};
