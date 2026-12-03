import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, KeyRound, LogOut, ShieldCheck } from 'lucide-react';
import { ROLE_LABELS } from '@mc/shared';
import { useAuth } from '../lib/auth.jsx';
import { cx } from './ui.jsx';

const initials = (name = '') =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('');

/** Signed-in account (top right): who you are, your role and branch, change password, sign out. */
export default function UserMenu({ onChangePassword }) {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => {
      if (e.type === 'keydown' ? e.key === 'Escape' : !ref.current?.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);

  const role = user.roleName ?? ROLE_LABELS[user.role] ?? user.role;
  const where = user.branch?.name ?? 'All branches';

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Account: ${user.name}, ${role}`}
        className="flex items-center gap-2.5 rounded-xl py-1 pr-1.5 pl-1 text-left transition-colors hover:bg-slate-100 sm:pr-2.5"
      >
        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-brand-700 text-sm font-semibold text-white ring-2 ring-gold-500/70">
          {initials(user.name)}
        </span>
        <span className="hidden min-w-0 leading-tight sm:block">
          <span className="block max-w-48 truncate text-sm font-semibold text-slate-900">{user.name}</span>
          <span className="block max-w-48 truncate text-xs text-slate-500">
            {role} · {where}
          </span>
        </span>
        <ChevronDown className={cx('hidden size-4 text-slate-400 transition-transform sm:block', open && 'rotate-180')} />
      </button>

      {open && (
        <div role="menu" className="absolute right-0 z-40 mt-2 w-72 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
          <div className="flex items-center gap-3 border-b border-slate-100 px-4 py-3.5">
            <span className="grid size-10 shrink-0 place-items-center rounded-full bg-brand-700 text-sm font-semibold text-white">{initials(user.name)}</span>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-slate-900">{user.name}</p>
              <p className="truncate text-xs text-slate-500">{user.email}</p>
            </div>
          </div>
          <dl className="grid grid-cols-2 gap-3 border-b border-slate-100 px-4 py-3 text-xs">
            <div>
              <dt className="text-slate-500">Role</dt>
              <dd className="mt-0.5 font-medium text-slate-900">{role}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Branch</dt>
              <dd className="mt-0.5 truncate font-medium text-slate-900">{where}</dd>
            </div>
          </dl>
          <div className="p-1.5">
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onChangePassword();
              }}
              className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm text-slate-700 hover:bg-slate-100"
            >
              <KeyRound className="size-4 text-slate-400" /> Change password
            </button>
            <Link to="/security" role="menuitem" onClick={() => setOpen(false)} className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm text-slate-700 hover:bg-slate-100">
              <ShieldCheck className="size-4 text-slate-400" /> Two-step sign-in
              <span className={`ml-auto rounded-full px-1.5 py-px text-[10px] font-semibold ${user.totpEnabled ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>{user.totpEnabled ? 'On' : 'Off'}</span>
            </Link>
            <button type="button" role="menuitem" onClick={logout} className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm text-rose-700 hover:bg-rose-50">
              <LogOut className="size-4" /> Sign out
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
