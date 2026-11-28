import { useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  AlertTriangle, BarChart3, Building2, KeyRound, Landmark, Wallet, CalendarDays, ClipboardCheck, FileClock, HandCoins, LayoutDashboard, LogOut, Menu, Package, Receipt, Users, UserCog, X, Moon,
} from 'lucide-react';
import { BRAND, ROLE_LABELS } from '@mc/shared';
import { useAuth } from '../lib/auth.jsx';
import { cx } from './ui.jsx';
import ChangePasswordModal from './ChangePasswordModal.jsx';

const NAV = [
  { section: 'Operations' },
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/collections', label: 'Collections', icon: Wallet, perm: 'reports.view' },
  { to: '/arrears', label: 'Arrears', icon: AlertTriangle, perm: 'reports.view' },
  { to: '/customers', label: 'Customers', icon: Users, perm: 'reports.view' },
  { to: '/loans', label: 'Loans', icon: HandCoins, perm: 'reports.view' },
  { to: '/approvals', label: 'Approvals & disbursement', icon: ClipboardCheck, anyPerm: ['loans.approve', 'loans.disburse'] },
  { to: '/repayments', label: 'Repayments', icon: Receipt, perm: 'reports.view' },
  { to: '/cheques', label: 'Cheque register', icon: Landmark, perm: 'reports.view' },
  { to: '/reports', label: 'Reports', icon: BarChart3, perm: 'reports.view' },
  { section: 'Administration', anyPerm: ['products.manage', 'users.manage', 'audit.view'] },
  { to: '/products', label: 'Credit products', icon: Package, perm: 'products.manage' },
  { to: '/admin/branches', label: 'Branches', icon: Building2, perm: 'branches.manage' },
  { to: '/admin/users', label: 'Users', icon: UserCog, perm: 'users.manage' },
  { to: '/admin/bank-accounts', label: 'Bank accounts', icon: Landmark, perm: 'bankaccounts.manage' },
  { to: '/admin/calendar', label: 'Calendar & holidays', icon: CalendarDays, perm: 'calendar.manage' },
  { to: '/admin/eod', label: 'End of day', icon: Moon, perm: 'eod.run' },
  { to: '/admin/audit', label: 'Audit log', icon: FileClock, perm: 'audit.view' },
];

/** Phone/tablet tab bar: the daily field-work screens one thumb-tap away; everything else under "More". */
const TABS = [
  { to: '/', label: 'Home', icon: LayoutDashboard, end: true },
  { to: '/collections', label: 'Collect', icon: Wallet },
  { to: '/arrears', label: 'Arrears', icon: AlertTriangle },
  { to: '/loans', label: 'Loans', icon: HandCoins },
];

function BottomNav({ onMore }) {
  return (
    <nav
      aria-label="Quick navigation"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden"
    >
      <ul className="mx-auto grid max-w-xl grid-cols-5">
        {TABS.map((t) => (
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

export default function Layout() {
  const { user, logout, can } = useAuth();
  const [open, setOpen] = useState(false);
  const [pwOpen, setPwOpen] = useState(false);
  const loc = useLocation();
  const visible = NAV.filter((n) => (n.perm ? can(n.perm) : n.anyPerm ? n.anyPerm.some(can) : true));

  const nav = (
    <nav className="flex flex-1 flex-col gap-0.5 overflow-y-auto px-3 py-4">
      {visible.map((n, i) =>
        n.section ? (
          <p key={n.section} className={cx('px-2 pb-1 text-[11px] font-semibold tracking-wider text-brand-200/70 uppercase', i > 0 && 'pt-4')}>
            {n.section}
          </p>
        ) : (
          <NavLink
            key={n.to}
            to={n.to}
            end={n.end}
            onClick={() => setOpen(false)}
            className={({ isActive }) =>
              cx('flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors', isActive ? 'bg-white/12 text-white shadow-[inset_3px_0_0_var(--color-gold-500)]' : 'text-brand-100/80 hover:bg-white/6 hover:text-white')
            }
          >
            <n.icon className="size-4 shrink-0" />
            {n.label}
          </NavLink>
        ),
      )}
    </nav>
  );

  const sidebar = (
    <div className="flex h-full flex-col bg-brand-800">
      <div className="flex h-16 items-center gap-3 border-b border-white/10 px-4">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-white p-0.5 shadow-sm">
          <img src="/brand/ftg-emblem.png" alt="" className="size-full object-contain" />
        </span>
        <span className="min-w-0 leading-tight">
          <span className="block truncate font-semibold tracking-tight text-white">{BRAND.shortName}</span>
          <span className="block truncate text-[11px] font-medium text-gold-400">Micro Credit</span>
        </span>
      </div>
      {nav}
      <div className="border-t border-white/10 p-3">
        <div className="mb-2 px-2">
          <p className="truncate text-sm font-medium text-white">{user.name}</p>
          <p className="truncate text-xs text-brand-200/80">
            {ROLE_LABELS[user.role]}
            {user.branch ? ` · ${user.branch.name}` : ''}
          </p>
        </div>
        <button onClick={() => { setOpen(false); setPwOpen(true); }} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-sm text-brand-100/80 hover:bg-white/6 hover:text-white">
          <KeyRound className="size-4" /> Change password
        </button>
        <button onClick={logout} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-sm text-brand-100/80 hover:bg-white/6 hover:text-white">
          <LogOut className="size-4" /> Sign out
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen lg:pl-64">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 lg:block">{sidebar}</aside>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-slate-900/50" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-64">{sidebar}</aside>
          <button className="absolute top-3 left-[17rem] rounded-md bg-white p-1.5" onClick={() => setOpen(false)} aria-label="Close menu">
            <X className="size-4" />
          </button>
        </div>
      )}
      <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-slate-200 bg-white/90 px-4 backdrop-blur lg:hidden">
        <button onClick={() => setOpen(true)} className="-ml-1.5 grid size-11 place-items-center rounded-lg hover:bg-slate-100" aria-label="Open menu">
          <Menu className="size-5" />
        </button>
        <img src="/brand/ftg-emblem.png" alt="" className="size-8 rounded-md bg-white" />
        <span className="font-semibold">{BRAND.shortName}</span>
        <span className="ml-auto max-w-[45%] truncate text-xs text-slate-500">{user.branch?.name ?? ROLE_LABELS[user.role]}</span>
      </header>
      <main key={loc.pathname.split('/')[1]} className="mx-auto max-w-7xl px-4 pt-5 pb-28 sm:px-6 sm:pt-6 lg:px-8 lg:pb-8">
        <Outlet />
      </main>
      <BottomNav onMore={() => setOpen(true)} />
      <ChangePasswordModal open={pwOpen} onClose={() => setPwOpen(false)} />
    </div>
  );
}
