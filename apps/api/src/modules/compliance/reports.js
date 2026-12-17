/**
 * Compliance reports registered with the reports module (screen + PDF + Excel). Only roles with
 * `compliance.view` see them: they include suspicious reports, which other staff must not learn of.
 */
import { Op } from 'sequelize';
import { addDays, companyWide, displayDate, MONITORING_RULES, MONITORING_RULE_LABELS, PERMISSION_GROUPS, ROLE_SCOPE_LABELS } from '@mc/shared';
import { loadRoles } from '../../lib/roles.js';
import { badRequest } from '../../lib/errors.js';
import { today } from '../../lib/time.js';
import { AuditLog, Branch, Customer, KycReview, MonitoringAlert, SuspiciousReport, User, UserSession } from '../../models/index.js';
import { complianceSettings } from './settings.js';
import { cashTransactionReport } from './compliance.service.js';

const scoped = (user, f) => ({ ...f, branchId: companyWide(user) ? f.branchId : user.branchId });

export const COMPLIANCE_REPORTS = {
  'aml-activity': {
    title: 'AML/CFT activity',
    description: 'What the anti-money-laundering controls did in a period: customers screened and name matches decided, PEPs and high-risk customers, enhanced due diligence, KYC reviews, monitoring alerts, suspicious transaction reports and reportable cash transactions. For the compliance officer\'s report to the board and the Financial Intelligence Centre.',
    filters: ['from', 'to', 'branchId'],
    permission: 'compliance.view',
    category: 'Compliance',
    numbered: false,
    async run(user, f0) {
      const f = scoped(user, f0);
      const to = f.to ?? today();
      const from = f.from ?? `${to.slice(0, 7)}-01`;
      if (from > to) throw badRequest('"From" must be on or before "to"');
      const when = { [Op.gte]: new Date(`${from}T00:00:00Z`), [Op.lt]: new Date(`${addDays(to, 1)}T00:00:00Z`) };
      const days = { [Op.gte]: from, [Op.lte]: to };
      const branch = f.branchId ? { branchId: f.branchId } : {};
      const customers = (where) => Customer.count({ where: { ...branch, ...where } });

      // Name screening and match decisions (the decision is in the audit trail).
      const decisions = await AuditLog.findAll({ where: { action: 'compliance.match_review', createdAt: when }, attributes: ['entityId', 'details'] });
      let decided = decisions;
      if (f.branchId) {
        const mine = new Set((await Customer.findAll({ where: { id: decisions.map((d) => Number(d.entityId)), branchId: f.branchId }, attributes: ['id'] })).map((c) => String(c.id)));
        decided = decisions.filter((d) => mine.has(d.entityId));
      }
      const falsePositive = decided.filter((d) => d.details?.decision === 'FALSE_POSITIVE').length;

      const reviews = await KycReview.findAll({ where: { createdAt: when }, attributes: ['outcome'], include: [{ model: Customer, as: 'customer', attributes: [], where: branch, required: true }] });
      const alerts = await MonitoringAlert.findAll({ where: { ...branch, alertDate: days }, attributes: ['rule', 'status', 'amount'] });
      const reviewed = await MonitoringAlert.findAll({ where: { ...branch, reviewedAt: when }, attributes: ['status'] });
      const strs = await SuspiciousReport.findAll({ where: { ...branch, createdAt: when }, attributes: ['status', 'amount'] });
      const submitted = await SuspiciousReport.findAll({ where: { ...branch, submittedAt: when }, attributes: ['amount'] });
      const ctr = await cashTransactionReport({ user }, { from, to, branchId: f.branchId });
      const sumAmt = (xs) => xs.reduce((a, x) => a + (Number(x.amount) || 0), 0);

      const section = (name) => ({ measure: name, _bold: true });
      const row = (measure, count, amount = null) => ({ measure, count, amount });
      const rows = [
        section('Customer due diligence'),
        row('New customers taken on', await customers({ createdAt: when })),
        row('Customers screened against sanctions and PEP lists', await customers({ amlCheckedAt: when })),
        row('Name matches decided', decided.length),
        row('  of which false matches cleared', falsePositive),
        row('  of which confirmed (PEP or sanction)', decided.length - falsePositive),
        row('Possible matches still waiting for a decision', await customers({ amlStatus: 'POSSIBLE_MATCH' })),
        row('Customers on a sanctions list (blocked)', await customers({ amlStatus: 'CONFIRMED_MATCH' })),
        section('Higher-risk customers'),
        row('Politically exposed persons', await customers({ isPep: true, anonymisedAt: null })),
        row('High-risk customers', await customers({ riskRating: 'HIGH', anonymisedAt: null })),
        row('Enhanced due diligence approved in the period', await customers({ eddApprovedAt: when })),
        row('PEPs and high-risk customers waiting for enhanced due diligence', await customers({ [Op.or]: [{ isPep: true }, { riskRating: 'HIGH' }], eddApprovedAt: null, anonymisedAt: null, status: { [Op.ne]: 'BLACKLISTED' } })),
        section('Periodic KYC reviews'),
        row('KYC reviews done', reviews.length),
        row('  of which details or risk updated', reviews.filter((r) => r.outcome === 'UPDATED').length),
        row('  of which KYC rejected', reviews.filter((r) => r.outcome === 'REJECTED').length),
        row('Reviews overdue at the end of the period', await customers({ kycReviewDue: { [Op.lt]: to }, kycStatus: 'VERIFIED', anonymisedAt: null })),
        section('Transaction monitoring'),
        row('Alerts raised', alerts.length, sumAmt(alerts)),
        ...MONITORING_RULES.map((r) => ({ r, n: alerts.filter((a) => a.rule === r) })).filter(({ n }) => n.length).map(({ r, n }) => row(`  ${MONITORING_RULE_LABELS[r] ?? r}`, n.length, sumAmt(n))),
        row('Alerts cleared', reviewed.filter((a) => a.status === 'CLEARED').length),
        row('Alerts escalated to a suspicious report', reviewed.filter((a) => a.status === 'ESCALATED').length),
        row('Alerts still open', await MonitoringAlert.count({ where: { ...branch, status: 'OPEN' } })),
        section('Reports to the Financial Intelligence Centre'),
        row('Suspicious transaction reports raised', strs.length, sumAmt(strs)),
        row('Suspicious transaction reports submitted to the FIC', submitted.length, sumAmt(submitted)),
        row('Suspicious transaction reports still open', await SuspiciousReport.count({ where: { ...branch, status: 'OPEN' } })),
        row('Reportable cash transactions (customer-days)', ctr.rows.length, ctr.rows.reduce((a, r) => a + r.amount, 0)),
      ];
      return {
        title: `AML/CFT activity — ${displayDate(from)} to ${displayDate(to)}`,
        columns: [
          { key: 'measure', label: 'Measure', type: 'text', width: 4 },
          { key: 'count', label: 'Number', type: 'int' },
          { key: 'amount', label: 'Amount', type: 'money' },
        ],
        rows,
        filtersApplied: { from, to },
        summary: [
          { label: 'Screened', value: rows[2].count, type: 'int' },
          { label: 'Alerts raised', value: alerts.length, type: 'int' },
          { label: 'Suspicious reports', value: strs.length, type: 'int' },
          { label: 'Reportable cash transactions', value: ctr.rows.length, type: 'int' },
        ],
      };
    },
  },

  'user-access-review': {
    title: 'User access review',
    description: 'Every staff login with its role, branch, two-step sign-in, last sign-in and open sessions, flagging accounts unused for the inactivity period and administrators without two-step sign-in. Review it at least every quarter and record the review on the Users page.',
    filters: [],
    permissions: ['users.manage', 'audit.view'],
    category: 'Compliance',
    async run() {
      const { inactiveDisableDays: days } = await complianceSettings();
      const now = Date.now();
      const users = await User.findAll({ attributes: ['id', 'name', 'email', 'role', 'active', 'lastLoginAt', 'createdAt', 'totpEnabled', 'deactivatedAt', 'deactivatedReason'], include: [{ model: Branch, as: 'branch', attributes: ['name'] }], order: [['active', 'DESC'], ['name', 'ASC']] });
      const open = new Map((await UserSession.findAll({ where: { endedAt: null }, attributes: ['userId'] })).reduce((m, s) => m.set(s.userId, (m.get(s.userId) ?? 0) + 1), new Map()));
      const reviews = await AuditLog.findAll({ where: { action: 'access.review' }, include: [{ model: User, as: 'user', attributes: ['name'] }], order: [['id', 'DESC']], limit: 1 });
      const rows = users.map((u) => {
        const last = u.lastLoginAt ?? null;
        const idle = Math.floor((now - new Date(last ?? u.createdAt).getTime()) / 86_400_000);
        const flags = [];
        if (u.active && days && idle >= days) flags.push(u.role === 'ADMIN' ? `Unused ${idle} days` : 'Unused: will be switched off');
        if (u.active && !last) flags.push('Never signed in');
        if (u.active && u.role === 'ADMIN' && !u.totpEnabled) flags.push('Administrator without two-step sign-in');
        if (u.active && u.role === 'ADMIN') flags.push('Administrator: system and business powers together (consider IT administrator)');
        return {
          name: u.name, email: u.email, role: u.role, branch: u.branch?.name ?? 'Head office', status: u.active ? 'Active' : `Off${u.deactivatedReason === 'INACTIVE' ? ' (unused)' : ''}`,
          twoStep: u.totpEnabled ? 'Yes' : 'No', lastLogin: last ? displayDate(new Date(last).toISOString().slice(0, 10)) : 'Never', daysUnused: idle, sessions: open.get(u.id) ?? 0, flags: flags.join('; '),
        };
      });
      const r = reviews[0];
      return {
        columns: [
          { key: 'name', label: 'Name', type: 'text', width: 1.6 },
          { key: 'email', label: 'Username', type: 'text', width: 1.8 },
          { key: 'role', label: 'Role', type: 'text' },
          { key: 'branch', label: 'Branch', type: 'text' },
          { key: 'status', label: 'Status', type: 'text' },
          { key: 'twoStep', label: 'Two-step', type: 'text', width: 0.7 },
          { key: 'lastLogin', label: 'Last sign-in', type: 'text' },
          { key: 'daysUnused', label: 'Days unused', type: 'int' },
          { key: 'sessions', label: 'Open sessions', type: 'int' },
          { key: 'flags', label: 'To look at', type: 'text', width: 2.2 },
        ],
        rows,
        summary: [
          { label: 'Active logins', value: rows.filter((x) => x.status === 'Active').length, type: 'int' },
          { label: 'To look at', value: rows.filter((x) => x.flags).length, type: 'int' },
          { label: 'Switched off when unused for', value: days ? `${days} days` : 'Never', type: 'text' },
          { label: 'Last review', value: r ? `${displayDate(r.createdAt.toISOString().slice(0, 10))} by ${r.user?.name ?? '—'}` : 'Never recorded', type: 'text' },
        ],
      };
    },
  },

  'role-permission-matrix': {
    title: 'Roles and permissions',
    description: 'What each role may do, permission by permission, with its reach and how many people hold it: the segregation of duties on one page, for the board, the auditors and the Bank of Ghana.',
    filters: [],
    permissions: ['roles.manage', 'audit.view', 'compliance.view'],
    category: 'Compliance',
    numbered: false,
    async run() {
      const roles = [...(await loadRoles({ force: true })).values()].filter((r) => r.active);
      const holders = new Map((await User.findAll({ where: { active: true }, attributes: ['role'] })).reduce((m, u) => m.set(u.role, (m.get(u.role) ?? 0) + 1), new Map()));
      const columns = [{ key: 'permission', label: 'Permission', type: 'text', width: 2.6 }, ...roles.map((r) => ({ key: `r_${r.code}`, label: r.name, type: 'text', width: 0.7, align: 'center' }))];
      const rows = [
        { permission: 'Reach', ...Object.fromEntries(roles.map((r) => [`r_${r.code}`, ROLE_SCOPE_LABELS[r.scope] ?? r.scope])) },
        { permission: 'People on the role', ...Object.fromEntries(roles.map((r) => [`r_${r.code}`, String(holders.get(r.code) ?? 0)])) },
      ];
      for (const [group, list] of PERMISSION_GROUPS) {
        rows.push({ permission: group, _bold: true });
        for (const [key, label] of list) rows.push({ permission: label, ...Object.fromEntries(roles.map((r) => [`r_${r.code}`, r.permissions.includes(key) ? 'Yes' : ''])) });
      }
      return { columns, rows, summary: [{ label: 'Roles', value: roles.length, type: 'int' }, { label: 'People', value: [...holders.values()].reduce((a, b) => a + b, 0), type: 'int' }] };
    },
  },
};
