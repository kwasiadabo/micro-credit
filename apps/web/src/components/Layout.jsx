import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertTriangle, ArrowLeftRight, Banknote, DatabaseBackup, BarChart3, Building2, Landmark, Settings, Wallet, CalendarDays, ClipboardCheck, FileClock, HandCoins, LayoutDashboard, Megaphone, Menu, Package, Receipt, Sparkles, Users, UsersRound, UserCog, IdCard, X, Moon,
  BookOpenCheck, Calculator, Coins, FileSpreadsheet, ListTree, NotebookTabs, Scale,
  Armchair, Download, FileText, FileUp, PiggyBank, ReceiptText, Tags, SlidersHorizontal, Truck,
  MessageSquare, MessagesSquare, PhoneCall, Smartphone, Trophy, Workflow, ChevronDown, ShieldAlert, MessageSquareWarning, KeyRound, Search, BookOpen, CircleHelp, TrendingUp, Contact, CircleDollarSign, Layers,
} from 'lucide-react';
import { BRAND, FEATURES, portfolioOnly } from '@mc/shared';
import { useAuth } from '../lib/auth.jsx';
import { useApi, useList } from '../lib/hooks.js';
import { cx } from './ui.jsx';
import ChangePasswordModal from './ChangePasswordModal.jsx';
import UserMenu from './UserMenu.jsx';
import { InlineDocument } from './DocumentViewer.jsx';
import Sikaba from '../features/sikaba/Sikaba.jsx';
import { VendorDueAlert } from '../features/vendor/VendorPage.jsx';
import { useBranding } from '../lib/branding.js';
import { useAskSikaDeskOn, useFieldAppOn, useSikabaOn } from '../lib/fieldApp.js';
import { articleForPath } from '../features/help/articles.js';

const NAV = [
  { section: 'Operations' },
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/collections/today', keys: 'collection dashboard officers cash momo received so far branch hour', label: "Today's collections", icon: CircleDollarSign, perm: 'collections.account', notPortfolio: true },
  { to: '/ask', keys: 'ai assistant question insights', label: 'Ask SikaDesk', icon: Sparkles, perm: 'insights.ask', askSikaDesk: true }, // hidden until switched on in Operations settings
  { to: '/collections', keys: 'collect today due', label: 'Collections', icon: Wallet, end: true, perm: 'reports.view' },
  { to: '/collections/accounts', keys: 'officer cash handover remittance reconcile shortage account for collections', label: 'Daily accounts', icon: BookOpenCheck, perm: 'collections.account', notPortfolio: true },
  { to: '/arrears', keys: 'overdue late par', label: 'Arrears', icon: AlertTriangle, perm: 'reports.view', badge: 'arrears' },
  { to: '/followup', keys: 'calls visits promises recovery', label: 'Follow-up', icon: PhoneCall, perm: 'followup.log' },
  { to: '/field', label: 'Field app (offline)', icon: Smartphone, perm: 'repayments.post', fieldApp: true }, // hidden until switched on in Operations settings
  { to: '/loan-repayment', keys: 'repayment payment pay momo take payment', label: 'Loan repayment', icon: Banknote, perm: 'repayments.post' },
  { to: '/customers', keys: 'clients kyc borrowers', label: 'Customers', icon: Users, perm: 'reports.view', badge: 'customers' },
  { to: '/transfer-customers', keys: 'move officer reassign', label: 'Transfer customers', icon: ArrowLeftRight, perm: 'customers.manage', notPortfolio: true },
  { to: '/groups', label: 'Groups', icon: UsersRound, perm: 'reports.view' },
  { to: '/loans', keys: 'loan applications', label: 'Loans', icon: HandCoins, perm: 'reports.view', badge: 'activeLoans' },
  { to: '/approvals', keys: 'approve disburse payout pending', label: 'Approvals & disbursement', icon: ClipboardCheck, anyPerm: ['loans.approve', 'loans.disburse'] },
  { to: '/receipts', keys: 'receipt payments', label: 'Receipts', icon: Receipt, perm: 'reports.view' },
  { to: '/overpayments', keys: 'overpaid refund excess paid too much', label: 'Overpayments', icon: HandCoins, anyPerm: ['repayments.post', 'refunds.manage'] },
  { to: '/cheques', label: 'Cheque register', icon: Landmark, perm: 'reports.view' },
  { to: '/reports', label: 'Reports', icon: BarChart3, perm: 'reports.view' },
  { to: '/messages', keys: 'sms text reminders outbox', label: 'Messages', icon: MessageSquare, perm: 'sms.manage', badge: 'smsReview' },
  { to: '/broadcast', keys: 'sms text bulk announcement', label: 'Broadcast SMS', icon: Megaphone, perm: 'sms.broadcast' },
  { to: '/performance', label: 'Staff performance', icon: Trophy, perm: 'performance.view' },
  { to: '/savings', keys: `${FEATURES.susu ? 'susu ' : ''}fixed deposits savings collateral products deposits`, label: 'Cash collateral', icon: PiggyBank, anyPerm: ['deposits.manage', 'susu.collect', 'savings.runs', 'savings.products'] },
  { to: '/cases', keys: 'complaints disputes bureau data protection requests breach', label: 'Complaints & requests', icon: MessageSquareWarning, anyPerm: ['cases.record', 'cases.manage', 'compliance.view'] },
  { to: '/compliance', keys: 'aml sanctions pep collateral bureau suspicious kyc review consent', label: 'Compliance', icon: ShieldAlert, anyPerm: ['compliance.view', 'bureau.report', 'collateral.release', 'customers.verify'] },
  { section: 'Funding', anyPerm: ['investments.view'] },
  { to: '/investments/products', keys: 'rates terms withholding tax', label: 'Funding products', icon: Layers, perm: 'investments.view' },
  { to: '/investments/investors', keys: 'investors lenders', label: 'Funders', icon: Contact, perm: 'investments.view' },
  { to: '/investments', keys: 'investments funding loans from funders', label: 'Facilities', icon: TrendingUp, perm: 'investments.view', end: true, badge: 'investApprovals' },
  { to: '/investments/payouts', keys: 'interest to funders payments pay funders', label: 'Payouts due', icon: CircleDollarSign, perm: 'investments.view', badge: 'investPayouts' },
  { section: 'Accounting', anyPerm: ['accounting.view', 'accounting.cashcount'] },
  { to: '/accounting', label: 'Overview', icon: Calculator, perm: 'accounting.view', end: true },
  { to: '/accounting/journals', keys: 'voucher journal entries', label: 'Vouchers & journals', icon: NotebookTabs, perm: 'accounting.view' },
  { to: '/accounting/cash-count', label: 'Cash count', icon: Coins, perm: 'accounting.cashcount' },
  { to: '/accounting/bank', label: 'Bank reconciliation', icon: Scale, perm: 'accounting.view' },
  { to: '/accounting/reports', keys: 'trial balance income statement balance sheet ledger', label: 'Financial reports', icon: FileSpreadsheet, perm: 'accounting.view' },
  { to: '/accounting/accounts', label: 'Chart of accounts', icon: ListTree, perm: 'accounting.view' },
  { to: '/accounting/close', keys: 'month end year end period close', label: 'Month-end & year-end', icon: BookOpenCheck, perm: 'accounting.view' },
  { section: 'Finance', anyPerm: ['accounting.view', 'payroll.view', 'expenses.record'] },
  { to: '/expenses', keys: 'expenditure spending petty cash fuel rent airtime stationery', label: 'Expenses', icon: ReceiptText, anyPerm: ['expenses.record', 'accounting.view'], end: true },
  { to: '/expenses/categories', keys: 'expense categories setup types spending heads', label: 'Expense categories', icon: Tags, perm: 'accounting.manage' },
  { to: '/finance/bills', keys: 'suppliers vendors bills payables', label: 'Suppliers & bills', icon: Truck, perm: 'accounting.view' },
  { to: '/finance/assets', label: 'Fixed assets', icon: Armchair, perm: 'accounting.view' },
  { to: '/finance/payroll', label: 'Payroll', icon: FileText, perm: 'payroll.view' },
  { to: '/finance/budgets', label: 'Budgets', icon: PiggyBank, perm: 'accounting.view' },
  { to: '/finance/settings', keys: 'tax paye ssnit vat', label: 'Tax & payroll settings', icon: SlidersHorizontal, perm: 'accounting.view' },
  { to: '/finance/bog-profile', keys: 'bank of ghana management staff advisory committee proprietor mcag', label: 'BoG return profiles', icon: Contact, perm: 'accounting.view' },
  { to: '/finance/export', label: 'Export (QuickBooks / Xero)', icon: Download, perm: 'accounting.manage' },
  { section: 'Administration', anyPerm: ['products.manage', 'users.manage', 'employees.view', 'roles.manage', 'audit.view', 'vendor.billing'] },
  { to: '/products', keys: 'loan products interest rates charges', label: 'Credit products', icon: Package, perm: 'products.manage' },
  { to: '/admin/branches', label: 'Branches', icon: Building2, perm: 'branches.manage' },
  { to: '/employees', keys: 'staff employees hr personnel join leave', label: 'Employees', icon: IdCard, anyPerm: ['employees.view', 'payroll.view'] },
  { to: '/admin/users', keys: 'staff accounts passwords', label: 'Users', icon: UserCog, perm: 'users.manage' },
  { to: '/admin/roles', keys: 'permissions access', label: 'Roles & responsibilities', icon: KeyRound, anyPerm: ['roles.manage', 'users.manage'] },
  { to: '/admin/company', keys: 'settings logo registration fee', label: 'Company settings', icon: Settings, perm: 'company.manage' },
  { to: '/admin/bank-accounts', label: 'Bank accounts', icon: Landmark, perm: 'bankaccounts.manage' },
  { to: '/admin/calendar', label: 'Calendar & holidays', icon: CalendarDays, perm: 'calendar.manage' },
  { to: '/admin/eod', keys: 'end of day penalties', label: 'End of day', icon: Moon, perm: 'eod.run' },
  { to: '/admin/backups', label: 'Backups', icon: DatabaseBackup, perm: 'backups.manage', badge: 'backups' },
  { to: '/admin/import', keys: 'upload migration old system', label: 'Data import', icon: FileUp, perm: 'data.import' },
  { to: '/admin/operations', label: 'Operations settings', icon: Workflow, perm: 'ops.settings' },
  { to: '/admin/vendor', label: 'Software vendor', icon: Receipt, perm: 'vendor.billing' },
  { to: '/admin/audit', keys: 'history log changes', label: 'Audit log', icon: FileClock, perm: 'audit.view' },
  { to: '/admin/sikaba', keys: 'sikaba chats conversations questions guide', label: 'Sikaba chat history', icon: MessagesSquare, perm: 'sikaba.history' },
  { section: 'Help' },
  { to: '/help', keys: 'manual guide how to instructions documentation', label: 'Help & manual', icon: BookOpen },
];

/** Phone/tablet tab bar: the daily field-work screens one thumb-tap away; everything else under "More". */
const TABS = [
  { to: '/', label: 'Home', icon: LayoutDashboard, end: true },
  { to: '/collections', label: 'Collect', icon: Wallet },
  { to: '/arrears', label: 'Arrears', icon: AlertTriangle },
  { to: '/loans', label: 'Loans', icon: HandCoins },
];
// Managers and the CEO get the assistant in the tab bar instead of Arrears (still under "More").
const MANAGER_TABS = [TABS[0], { to: '/ask', label: 'Ask', icon: Sparkles }, TABS[1], TABS[3]];

function BottomNav({ onMore, tabs }) {
  return (
    <nav
      aria-label="Quick navigation"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden"
    >
      <ul className="mx-auto grid max-w-xl grid-cols-5">
        {tabs.map((t) => (
          <li key={t.to}>
            <NavLink
              to={t.to}
              end={t.end}
              className={({ isActive }) => cx('flex h-16 flex-col items-center justify-center gap-1 text-[11px] font-medium', isActive ? 'text-brand-700' : 'text-slate-500')}
            >
              {({ isActive }) => (
                <>
                  <span className={cx('grid h-7 w-12 place-items-center rounded-full transition-colors', isActive && 'bg-brand-50')}>
                    <t.icon className="size-5" />
                  </span>
                  {t.label}
                </>
              )}
            </NavLink>
          </li>
        ))}
        <li>
          <button type="button" onClick={onMore} className="flex h-16 w-full flex-col items-center justify-center gap-1 text-[11px] font-medium text-slate-500">
            <span className="grid h-7 w-12 place-items-center"><Menu className="size-5" /></span>
            More
          </button>
        </li>
      </ul>
    </nav>
  );
}

const COLLAPSED_KEY = 'mc.nav.collapsed';
function readCollapsed() {
  try { const v = JSON.parse(localStorage.getItem(COLLAPSED_KEY)); return Array.isArray(v) ? v : []; } catch { return []; }
}
function saveCollapsed(set, list) {
  set(list);
  try { localStorage.setItem(COLLAPSED_KEY, JSON.stringify(list)); } catch { /* private mode: not remembered */ }
}

export default function Layout() {
  const { can, user } = useAuth();
  const brand = useBranding();
  const [open, setOpen] = useState(false);
  const [pwOpen, setPwOpen] = useState(false);
  const loc = useLocation();
  const fieldAppOn = useFieldAppOn();
  const askOn = useAskSikaDeskOn();
  const sikabaOn = useSikabaOn();
  const visible = NAV.filter((n) => ((n.fieldApp && !fieldAppOn) || (n.askSikaDesk && !askOn) ? false : n.notPortfolio && user && portfolioOnly(user) ? false : n.perm ? can(n.perm) : n.anyPerm ? n.anyPerm.some(can) : true));
  const groups = [];
  visible.forEach((n) => (n.section ? groups.push({ section: n.section, items: [] }) : groups.at(-1)?.items.push(n)));
  const shown = groups.filter((g) => g.items.length);
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const isHere = (n) => (n.end ? loc.pathname === n.to : loc.pathname === n.to || loc.pathname.startsWith(`${n.to}/`));
  const current = shown.find((g) => g.items.some(isHere))?.section;
  useEffect(() => {
    // The section holding the page in view always opens.
    if (current && collapsed.includes(current)) saveCollapsed(setCollapsed, collapsed.filter((x) => x !== current));
  }, [current]); // eslint-disable-line react-hooks/exhaustive-deps
  // Counts on menu items: messages held for review (needs action), and the active customers and running loans in reach.
  const live = { refetchInterval: 60_000 };
  const smsReview = useList('sms-review', '/ops/sms', { status: 'REVIEW', pageSize: 1 }, { ...live, enabled: can('sms.manage') });
  const customers = useList('nav-customers', '/customers', { status: 'ACTIVE', pageSize: 1 }, { ...live, enabled: can('reports.view') });
  const activeLoans = useList('nav-loans', '/loans', { status: 'ACTIVE', pageSize: 1 }, { ...live, enabled: can('reports.view') });
  const arrears = useApi('nav-arrears', '/arrears/count', undefined, { ...live, enabled: can('reports.view') });
  // Administrators: a red banner (and menu dot) while backups are not working.
  const backupHealth = useApi('backup-health', '/backups/health', undefined, { refetchInterval: 5 * 60_000, enabled: can('backups.manage') });
  const backupProblems = backupHealth.data && !backupHealth.data.healthy ? backupHealth.data.problems : [];
  const invest = useApi('investment-summary', '/investments/summary', undefined, { ...live, enabled: can('investments.view') });
  const BADGES = {
    smsReview: { count: smsReview.data?.meta?.total ?? 0, label: (n) => `${n} waiting to be sent`, title: (n) => `${n} message${n === 1 ? '' : 's'} waiting for review`, attention: true },
    customers: { count: customers.data?.meta?.total ?? 0, label: (n) => `${n} active customers`, title: (n) => `${n} active customer${n === 1 ? '' : 's'}` },
    activeLoans: { count: activeLoans.data?.meta?.total ?? 0, label: (n) => `${n} active loans`, title: (n) => `${n} running loan${n === 1 ? '' : 's'}` },
    arrears: { count: arrears.data?.count ?? 0, label: (n) => `${n} loans in arrears`, title: (n) => `${n} loan${n === 1 ? '' : 's'} in arrears`, announce: true },
    investApprovals: { count: (invest.data?.pendingApproval ?? 0) + (invest.data?.earlyClosePending ?? 0) + (invest.data?.changePending ?? 0), label: (n) => `${n} waiting for approval`, title: (n) => `${n} facility${n === 1 ? '' : 's'}, early closing${n === 1 ? '' : 's'} or change${n === 1 ? '' : 's'} waiting for approval`, attention: true },
    investPayouts: { count: invest.data?.payoutsDue ?? 0, label: (n) => `${n} payouts due`, title: (n) => `${n} payment${n === 1 ? '' : 's'} due to funders`, attention: true },
    backups: { count: backupProblems.length, label: () => 'Backups need attention', title: () => 'Backups need attention', attention: true },
  };
  const badgeOf = (n) => (n.badge ? BADGES[n.badge]?.count ?? 0 : 0);
  const toggle = (section) => saveCollapsed(setCollapsed, collapsed.includes(section) ? collapsed.filter((x) => x !== section) : [...collapsed, section]);

  // Menu search: every word must be in an item's name, its other words or its section. "/" or Ctrl+K jumps here.
  const navigate = useNavigate();
  const [menuQ, setMenuQ] = useState('');
  const words = menuQ.toLowerCase().split(/\s+/).filter(Boolean);
  const searching = words.length > 0;
  const hit = (n, section) => words.every((w) => `${n.label} ${n.keys ?? ''} ${section}`.toLowerCase().includes(w));
  const results = searching ? shown.map((g) => ({ ...g, items: g.items.filter((n) => hit(n, g.section)) })).filter((g) => g.items.length) : shown;
  const firstHit = results[0]?.items[0];
  const searchBox = useRef(null);
  useEffect(() => {
    const onKey = (e) => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable;
      if ((e.key === '/' && !typing) || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k')) {
        // The visible box: the sidebar on a laptop, the opened menu on a phone.
        const box = [...document.querySelectorAll('[data-menu-search]')].find((el) => el.offsetParent !== null);
        if (box) { e.preventDefault(); box.focus(); box.select(); } else if (e.key !== '/') { e.preventDefault(); setOpen(true); }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  // The phone menu opened by Ctrl+K: put the cursor in its search box.
  useEffect(() => { if (open) setTimeout(() => [...document.querySelectorAll('[data-menu-search]')].find((el) => el.offsetParent !== null)?.focus(), 50); }, [open]);
  const go = (n) => { setMenuQ(''); setOpen(false); navigate(n.to); };
  const onSearchKey = (e) => {
    if (e.key === 'Enter' && firstHit) { e.preventDefault(); go(firstHit); e.currentTarget.blur(); }
    if (e.key === 'Escape') { if (menuQ) setMenuQ(''); else e.currentTarget.blur(); }
    if (e.key === 'ArrowDown') { e.preventDefault(); e.currentTarget.closest('[data-sidebar]')?.querySelector('nav a')?.focus(); }
  };
  const search = (
    <div className="border-b border-white/10 px-3 py-3">
      <label className="relative block">
        <span className="sr-only">Search the menu</span>
        <Search className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-brand-200/70" />
        <input
          ref={searchBox}
          data-menu-search
          type="search"
          value={menuQ}
          onChange={(e) => setMenuQ(e.target.value)}
          onKeyDown={onSearchKey}
          placeholder="Search the menu"
          aria-label="Search the menu"
          autoComplete="off"
          className="w-full rounded-lg border-0 bg-white/8 py-2 pr-9 pl-8 text-sm text-white ring-1 ring-white/10 placeholder:text-brand-200/60 focus:bg-white/12 focus:ring-2 focus:ring-gold-400 focus:outline-none"
        />
        {!menuQ && <kbd className="pointer-events-none absolute top-2 right-2 rounded border border-white/15 px-1.5 text-[11px] text-brand-200/70" aria-hidden="true">/</kbd>}
      </label>
    </div>
  );

  const nav = (
    <nav className="flex flex-1 flex-col overflow-y-auto px-3 py-4" aria-label="Main menu">
      {searching && !results.length && <p className="px-2.5 py-2 text-sm text-brand-100/80">Nothing in the menu matches “{menuQ.trim()}”.</p>}
      {searching && results.length > 0 && <p className="sr-only" role="status">{results.reduce((t, g) => t + g.items.length, 0)} menu items match. Press Enter to open {firstHit.label}.</p>}
      {results.map((g, i) => {
        // While searching every section with a match is open.
        const isOpen = searching || !collapsed.includes(g.section);
        const id = `nav-${g.section.toLowerCase()}`;
        return (
          <div key={g.section} className={cx(i > 0 && 'mt-3')}>
            <button
              type="button"
              onClick={() => toggle(g.section)}
              aria-expanded={isOpen}
              aria-controls={id}
              className="group flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[11px] font-semibold tracking-wider text-brand-200/70 uppercase transition-colors hover:text-white focus-visible:ring-2 focus-visible:ring-gold-400 focus-visible:outline-none"
            >
              <span className="flex-1">{g.section}</span>
              {!isOpen && g.items.some((n) => BADGES[n.badge]?.attention && badgeOf(n) > 0) && <span className="size-2 rounded-full bg-gold-400" aria-label="Has items waiting" />}
              {!isOpen && <span className="rounded-full bg-white/10 px-1.5 py-px text-[10px] font-medium tracking-normal text-brand-100/80 normal-case">{g.items.length}</span>}
              <ChevronDown className={cx('size-3.5 transition-transform duration-200', !isOpen && '-rotate-90')} />
            </button>
            <div id={id} className={cx('grid transition-[grid-template-rows] duration-200 ease-out', isOpen ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]')}>
              <div className={cx("flex min-h-0 flex-col gap-0.5 overflow-hidden transition-[visibility] duration-200", isOpen ? "visible" : "invisible")} inert={!isOpen}>
                {g.items.map((n) => (
                  <NavLink
                    key={n.to}
                    to={n.to}
                    end={n.end}
                    onClick={() => { setOpen(false); setMenuQ(''); }}
                    className={({ isActive }) =>
                      cx('flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors', isActive ? 'bg-white/12 text-white shadow-[inset_3px_0_0_var(--color-gold-500)]' : 'text-brand-100/80 hover:bg-white/6 hover:text-white')
                    }
                  >
                    <n.icon className="size-4 shrink-0" />
                    <span className="flex-1">{n.label}</span>
                    {badgeOf(n) > 0 && (
                      <span className="min-w-5 rounded-full bg-gold-400 px-1.5 py-px text-center text-[11px] font-semibold text-brand-900 tabular-nums" {...(BADGES[n.badge].attention || BADGES[n.badge].announce ? { 'aria-label': BADGES[n.badge].label(badgeOf(n)) } : { 'aria-hidden': true })} title={BADGES[n.badge].title(badgeOf(n))}>
                        {BADGES[n.badge].attention && badgeOf(n) > 99 ? '99+' : badgeOf(n) > 9999 ? `${Math.floor(badgeOf(n) / 1000)}k` : badgeOf(n).toLocaleString('en-GH')}
                      </span>
                    )}
                  </NavLink>
                ))}
              </div>
            </div>
          </div>
        );
      })}
    </nav>
  );

  const sidebar = (
    <div className="flex h-full flex-col bg-brand-800" data-sidebar>
      <div className="flex h-16 items-center gap-3 border-b border-white/10 px-4">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-white p-0.5 shadow-sm">
          <img src={brand.logoUrl} alt="" className="size-full object-contain" />
        </span>
        <span className="min-w-0 leading-tight">
          <span className="block truncate font-semibold tracking-tight text-white" title={brand.companyName}>{brand.hasCustomLogo ? brand.companyName : BRAND.shortName}</span>
          <span className="block truncate text-[11px] font-medium text-gold-400">SikaDesk</span>
        </span>
      </div>
      {search}
      {nav}
    </div>
  );

  return (
    <div className="min-h-screen lg:pl-64">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 lg:block print:hidden">{sidebar}</aside>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-slate-900/50" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-64">{sidebar}</aside>
          <button className="absolute top-3 left-[17rem] rounded-md bg-white p-1.5" onClick={() => setOpen(false)} aria-label="Close menu">
            <X className="size-4" />
          </button>
        </div>
      )}
      <header className="sticky top-0 z-20 flex print:hidden h-14 items-center gap-3 border-b border-slate-200 bg-white/90 px-4 backdrop-blur sm:px-6 lg:h-16 lg:px-8">
        <button onClick={() => setOpen(true)} className="-ml-1.5 grid size-11 place-items-center rounded-lg hover:bg-slate-100 lg:hidden" aria-label="Open menu">
          <Menu className="size-5" />
        </button>
        <img src={brand.logoUrl} alt="" className="size-8 rounded-md bg-white object-contain lg:hidden" />
        <span className="max-w-[40vw] truncate font-semibold lg:hidden">{brand.hasCustomLogo ? brand.companyName : BRAND.shortName}</span>
        <div className="ml-auto flex items-center gap-1">
          {(() => {
            // Help opens the manual's chapter about the screen in view (or the manual's start).
            const here = loc.pathname.startsWith('/help') ? null : articleForPath(loc.pathname);
            return (
              <Link to={here ? `/help/${here.slug}` : '/help'} className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900" title={here ? `How the ${here.title} screen works` : 'Help & manual'}>
                <CircleHelp className="size-5" /><span className="hidden sm:inline">Help</span>
              </Link>
            );
          })()}
          {sikabaOn && <Sikaba />}
          <UserMenu onChangePassword={() => setPwOpen(true)} />
        </div>
      </header>
      <main key={loc.pathname.split('/')[1]} className="mx-auto max-w-7xl px-4 pt-5 pb-28 sm:px-6 sm:pt-6 lg:px-8 lg:pb-24">
        {backupProblems.length > 0 && loc.pathname !== '/admin/backups' && (
          <div role="alert" className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-rose-50 px-4 py-2.5 text-sm text-rose-900 ring-1 ring-rose-200">
            <DatabaseBackup className="size-4 shrink-0" />
            <span className="flex-1"><b>Backups need attention.</b> {backupProblems[0]}</span>
            <Link to="/admin/backups" className="font-medium underline">Open Backups</Link>
          </div>
        )}
        <VendorDueAlert />
        <InlineDocument />
        <Outlet />
      </main>
      <BottomNav onMore={() => setOpen(true)} tabs={can('insights.ask') && askOn ? MANAGER_TABS : TABS} />
      <ChangePasswordModal open={pwOpen} onClose={() => setPwOpen(false)} />
    </div>
  );
}
