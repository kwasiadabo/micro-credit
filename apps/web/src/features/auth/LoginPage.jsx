import { useState } from 'react';
import { Eye, EyeOff, Loader2, LockKeyhole, UserRound } from 'lucide-react';
import { BRAND } from '@mc/shared';
import { useAuth } from '../../lib/auth.jsx';

/** Decorative ridge lines for the welcome panel (stands in for a photo; scales cleanly, no asset). */
function Ridges() {
  return (
    <svg className="pointer-events-none absolute inset-x-0 top-24 h-56 w-full" viewBox="0 0 400 200" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id="ridge-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#2a55d1" stopOpacity="0.55" />
          <stop offset="1" stopColor="#0b1a4a" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="ridge-glow" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#60a5fa" stopOpacity="0" />
          <stop offset="0.45" stopColor="#93c5fd" stopOpacity="0.9" />
          <stop offset="1" stopColor="#f9ac06" stopOpacity="0.55" />
        </linearGradient>
      </defs>
      <path d="M0 120 C60 95 110 70 160 60 C210 50 240 40 265 52 C300 70 340 100 400 108 L400 200 L0 200 Z" fill="url(#ridge-fill)" />
      <path d="M0 120 C60 95 110 70 160 60 C210 50 240 40 265 52 C300 70 340 100 400 108" fill="none" stroke="url(#ridge-glow)" strokeWidth="1.6" />
      <path d="M0 96 C70 78 120 52 175 44 C215 38 235 30 255 36" fill="none" stroke="url(#ridge-glow)" strokeWidth="1" opacity="0.7" />
    </svg>
  );
}

function FieldCard({ icon: Icon, label, children }) {
  return (
    <label className="group flex items-center gap-4 rounded-xl bg-white px-3 py-2.5 shadow-[0_6px_20px_-8px_rgba(37,61,140,0.25)] ring-1 ring-slate-200/70 transition focus-within:ring-2 focus-within:ring-brand-500/60">
      <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-brand-50 text-brand-700 transition group-focus-within:bg-brand-700 group-focus-within:text-white">
        <Icon className="size-[18px]" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[11px] font-medium tracking-wide text-slate-500">{label}</span>
        {children}
      </span>
    </label>
  );
}

export default function LoginPage() {
  const { login } = useAuth();
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false);
  const [forgot, setForgot] = useState(false);

  async function submit(e) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    try {
      await login(f.get('username'), f.get('password'), { remember: f.get('remember') === 'on' });
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  const input = 'block w-full bg-transparent p-0 text-[15px] font-medium text-slate-800 placeholder:font-normal placeholder:text-slate-400 focus:outline-none';

  return (
    <div className="relative grid min-h-screen place-items-center bg-white px-4 py-10">
      <main className="relative grid w-full max-w-4xl overflow-hidden rounded-2xl bg-white shadow-[0_24px_60px_-28px_rgba(15,23,42,0.35)] ring-1 ring-slate-200 md:grid-cols-[1.05fr_1fr]">
        {/* Welcome panel */}
        <section className="relative flex flex-col justify-between overflow-hidden bg-[linear-gradient(170deg,#2a55d1_0%,#0f37a8_30%,#012891_58%,#011650_100%)] p-8 text-white sm:p-10 md:min-h-[30rem]">
          <Ridges />
          <div className="relative flex items-center gap-3">
            <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-white p-1 shadow-lg shadow-black/20">
              <img src="/brand/ftg-emblem.png" alt="" className="size-full object-contain" />
            </span>
            <span className="font-display leading-tight">
              <span className="block text-base font-extrabold tracking-wide">FIRST TIME GRADE</span>
              <span className="block text-base font-extrabold tracking-wide text-gold-400">CONSULT LTD.</span>
            </span>
          </div>

          <div className="relative mt-16 md:mt-0">
            <h1 className="font-display text-5xl leading-[1.05] tracking-tight sm:text-[3.5rem]">
              <span className="font-medium">Hello,</span>
              <br />
              <span className="font-extrabold">welcome!</span>
            </h1>
            <p className="mt-6 max-w-xs text-sm leading-relaxed text-blue-100/85">
              Sign in to manage customers, loans, collections and arrears across your branches.
            </p>
            <p className="mt-6 inline-block rounded-full bg-brand-900/70 px-5 py-1.5 font-serif text-base italic text-white ring-2 ring-gold-500/90">{BRAND.tagline}</p>
            <ul className="mt-5 flex flex-wrap gap-2 text-xs">
              {['Daily collections', 'Arrears tracking', 'Cheque register'].map((t) => (
                <li key={t} className="rounded-full bg-white/15 px-3 py-1.5 font-medium text-blue-50 ring-1 ring-white/25 backdrop-blur-sm">{t}</li>
              ))}
            </ul>
          </div>
        </section>

        {/* Sign-in panel */}
        <section className="flex flex-col justify-center bg-white p-8 sm:p-10">
          <form onSubmit={submit} className="mx-auto w-full max-w-sm space-y-3.5" noValidate>
            <img src="/brand/ftg-logo.jpg" alt={BRAND.name} className="mx-auto mb-4 h-20 w-auto mix-blend-multiply" />
            <h2 className="mb-5 font-display text-xl font-bold text-slate-800">Sign in to your account</h2>

            {error && (
              <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
                {error.message}
              </div>
            )}

            <FieldCard icon={UserRound} label="Username">
              <input name="username" type="text" inputMode="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="username" required autoFocus placeholder="username" className={input} aria-label="Username" />
            </FieldCard>
            <FieldCard icon={LockKeyhole} label="Password">
              <span className="flex items-center gap-2">
                <input name="password" type={show ? 'text' : 'password'} autoComplete="current-password" required placeholder="••••••••••" className={input} aria-label="Password" />
                <button type="button" onClick={() => setShow((v) => !v)} className="rounded p-1 text-slate-400 hover:text-slate-600" aria-label={show ? 'Hide password' : 'Show password'}>
                  {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </span>
            </FieldCard>

            <div className="flex items-center justify-between px-1 pt-0.5 text-xs">
              <label className="flex cursor-pointer items-center gap-2 text-slate-500">
                <input type="checkbox" name="remember" className="size-3.5 rounded border-slate-300 accent-brand-700" /> Remember me
              </label>
              <button type="button" onClick={() => setForgot((v) => !v)} className="font-semibold text-brand-700 hover:underline">
                Forgot password?
              </button>
            </div>
            {forgot && (
              <p className="rounded-lg bg-brand-50 px-3 py-2 text-xs text-brand-800 ring-1 ring-brand-100">
                Ask your branch manager or system administrator to set a new password for you under <strong>Users</strong>.
              </p>
            )}

            <button
              type="submit"
              disabled={busy}
              className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-brand-500 to-brand-700 py-3.5 text-sm font-bold tracking-wide text-white shadow-[0_12px_24px_-10px_rgba(1,40,145,0.7)] transition hover:brightness-105 active:translate-y-px disabled:opacity-70"
            >
              {busy && <Loader2 className="size-4 animate-spin" />}
              Sign in
            </button>

            <p className="pt-6 text-center text-sm text-slate-500">
              Your username is the email address your administrator registered. Not a user yet? <span className="font-semibold text-brand-700">Ask your administrator</span>.
            </p>
          </form>
        </section>
      </main>
      <CompanyFooter />
    </div>
  );
}

function CompanyFooter() {
  return <p className="absolute bottom-4 text-xs text-slate-400">© {new Date().getFullYear()} {BRAND.name} · {BRAND.tagline}</p>;
}
