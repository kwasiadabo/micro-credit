import { useState } from 'react';
import { KeyRound, Loader2 } from 'lucide-react';
import { PASSWORD_HINT, PRODUCT, passwordProblem } from '@mc/shared';
import { api, tokenStore } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { useBranding } from '../../lib/branding.js';
import { Field, Input } from '../../components/ui.jsx';

/**
 * Shown instead of the app when the password was set by someone else (a new account, or one an administrator
 * reset): the person chooses their own before they can do anything. The server enforces the same rule.
 */
export default function ChoosePasswordPage() {
  const { user, refresh, logout } = useAuth();
  const brand = useBranding();
  const [f, setF] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const problem = f.newPassword ? passwordProblem(f.newPassword, { email: user.email }) : null;
  const mismatch = f.confirm && f.confirm !== f.newPassword;
  const ready = f.currentPassword && f.newPassword && !problem && f.confirm === f.newPassword;
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    if (!ready) return;
    setBusy(true);
    setError(null);
    try {
      const { token } = await api.post('/auth/change-password', { currentPassword: f.currentPassword, newPassword: f.newPassword });
      let remembered = false;
      try { remembered = !!localStorage.getItem('mc.token'); } catch { /* storage blocked */ }
      tokenStore.set(token, { remember: remembered });
      await refresh();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-6 bg-slate-50 px-4 py-10">
      <main className="w-full max-w-md rounded-2xl bg-white p-8 shadow-[0_24px_60px_-28px_rgba(15,23,42,0.35)] ring-1 ring-slate-200">
        <div className="mb-6 flex items-center gap-3">
          <img src={brand.logoUrl} alt="" className="size-11 rounded-lg object-contain" />
          <span className="grid size-11 place-items-center rounded-lg bg-brand-50 text-brand-700"><KeyRound className="size-5" /></span>
        </div>
        <h1 className="font-display text-2xl font-bold text-slate-900">Choose your own password</h1>
        <p className="mt-1 text-sm text-slate-600">Welcome, {user.name.split(' ')[0]}. Your password was set by an administrator, so before you start, replace it with one only you know.</p>
        <form onSubmit={submit} className="mt-6 space-y-3" noValidate>
          {error && <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{error.message}</div>}
          <Field label="Password you were given"><Input type="password" autoComplete="current-password" value={f.currentPassword} onChange={set('currentPassword')} autoFocus /></Field>
          <Field label="New password" hint={PASSWORD_HINT} error={problem}><Input type="password" autoComplete="new-password" value={f.newPassword} onChange={set('newPassword')} /></Field>
          <Field label="Type it again" error={mismatch ? 'Passwords do not match' : null}><Input type="password" autoComplete="new-password" value={f.confirm} onChange={set('confirm')} /></Field>
          <button type="submit" disabled={!ready || busy} className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl bg-linear-to-r from-brand-500 to-brand-700 py-3 text-sm font-bold text-white shadow-[0_12px_24px_-10px_rgba(1,40,145,0.7)] transition hover:brightness-105 disabled:opacity-60">
            {busy && <Loader2 className="size-4 animate-spin" />}Save and continue
          </button>
        </form>
        <button type="button" onClick={logout} className="mt-4 text-xs font-semibold text-slate-500 hover:underline">Sign out</button>
      </main>
      <footer className="text-center text-xs text-slate-500"><span className="font-semibold text-slate-700">{PRODUCT.name}</span> by {PRODUCT.vendor}</footer>
    </div>
  );
}
