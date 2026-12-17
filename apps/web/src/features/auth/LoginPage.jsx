import { useState } from 'react';
import { Eye, EyeOff, Loader2, LockKeyhole, Smartphone, UserRound } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '../../lib/api.js';
import { CodeInput, RecoveryCodes, TwoStepSetup } from '../security/TwoStep.jsx';
import { BRAND } from '@mc/shared';
import { useAuth } from '../../lib/auth.jsx';
import { useBranding } from '../../lib/branding.js';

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
        <Icon className="size-4.5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[11px] font-medium tracking-wide text-slate-500">{label}</span>
        {children}
      </span>
    </label>
  );
}

/** Second step: the code from the authenticator app (or a recovery code), or the forced set-up. */
function TwoStepPanel({ step, onBack, remember }) {
  const { begin } = useAuth();
  const [code, setCode] = useState('');
  const [recovery, setRecovery] = useState(false);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [codes, setCodes] = useState(null);
  const [pending, setPending] = useState(null);

  async function verify(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await api.post('/auth/mfa/verify', { mfaToken: step.mfaToken, code });
      if (r.usedRecovery) toast.warning(`Recovery code used: ${r.recoveryCodesLeft} left. Make new codes under Two-step sign-in.`, { duration: 10_000 });
      begin(r, { remember });
    } catch (err) {
      setError(err);
      setCode('');
    } finally {
      setBusy(false);
    }
  }

  if (codes) {
    return (
      <div className="mx-auto w-full max-w-sm">
        <h2 className="mb-2 font-display text-2xl font-bold text-slate-900">Save your recovery codes</h2>
        <RecoveryCodes codes={codes} onDone={() => begin(pending, { remember })} doneLabel="Continue" />
      </div>
    );
  }
  if (step.mfa === 'ENROL') {
    return (
      <div className="mx-auto w-full max-w-sm">
        <h2 className="mb-1 font-display text-2xl font-bold text-slate-900">Set up two-step sign-in</h2>
        <p className="mb-4 text-sm text-slate-600">Your role must confirm each sign-in with a code from your phone. This takes a minute, once.</p>
        <TwoStepSetup mfaToken={step.mfaToken} onEnabled={(r) => { setPending(r); setCodes(r.recoveryCodes); }} />
        <button type="button" onClick={onBack} className="mt-4 text-xs font-semibold text-brand-700 hover:underline">Back to sign in</button>
      </div>
    );
  }
  return (
    <form onSubmit={verify} className="mx-auto w-full max-w-sm space-y-4" noValidate>
      <h2 className="font-display text-2xl font-bold text-slate-900">Enter your code</h2>
      <p className="flex gap-2 text-sm text-slate-600"><Smartphone className="mt-0.5 size-4 shrink-0 text-brand-700" />{recovery ? 'Type one of the recovery codes you saved when you set up two-step sign-in.' : 'Open the authenticator app on your phone and type the six-digit code for SikaDesk.'}</p>
      {error && <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{error.message}</div>}
      <CodeInput value={code} onChange={setCode} recovery={recovery} />
      <button type="submit" disabled={busy || (recovery ? code.length < 10 : code.length !== 6)} className="flex w-full items-center justify-center gap-2 rounded-xl bg-linear-to-r from-brand-500 to-brand-700 py-3.5 text-sm font-bold tracking-wide text-white shadow-[0_12px_24px_-10px_rgba(1,40,145,0.7)] transition hover:brightness-105 disabled:opacity-60">
        {busy && <Loader2 className="size-4 animate-spin" />}Verify
      </button>
      <div className="flex justify-between text-xs">
        <button type="button" onClick={() => { setRecovery((v) => !v); setCode(''); setError(null); }} className="font-semibold text-brand-700 hover:underline">{recovery ? 'Use the app code' : 'Lost your phone? Use a recovery code'}</button>
        <button type="button" onClick={onBack} className="text-slate-500 hover:underline">Back</button>
      </div>
    </form>
  );
}

export default function LoginPage() {
  const { login } = useAuth();
  const [step, setStep] = useState(null);
  const [remember, setRemember] = useState(false);
  const brand = useBranding();
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false);
  const [forgot, setForgot] = useState(false);
  // Signed out for being idle: say so once.
  const [idle] = useState(() => { try { const v = sessionStorage.getItem('mc.signedOut'); sessionStorage.removeItem('mc.signedOut'); return v === 'idle'; } catch { return false; } });

  async function submit(e) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    try {
      const rem = f.get('remember') === 'on';
      setRemember(rem);
      const r = await login(f.get('username'), f.get('password'), { remember: rem });
      if (r?.mfa) setStep(r);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  const input = 'block w-full bg-transparent p-0 text-[15px] font-medium text-slate-800 placeholder:font-normal placeholder:text-slate-400 focus:outline-none';

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center gap-6 bg-white px-4 py-10">
      <main className="relative grid w-full max-w-4xl overflow-hidden rounded-2xl bg-white shadow-[0_24px_60px_-28px_rgba(15,23,42,0.35)] ring-1 ring-slate-200 md:grid-cols-[1.05fr_1fr]">
        {/* Welcome panel */}
        <section className="relative flex flex-col justify-between overflow-hidden bg-[linear-gradient(170deg,#2a55d1_0%,#0f37a8_30%,#012891_58%,#011650_100%)] p-8 text-white sm:p-10 md:min-h-120">
          <Ridges />
          <div className="relative flex items-center gap-3">
            <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-white p-1 shadow-lg shadow-black/20">
              <img src={brand.logoUrl} alt="" className="size-full object-contain" />
            </span>
            {brand.companyName === BRAND.name ? (
              <span className="font-display leading-tight">
                <span className="block text-base font-extrabold tracking-wide">FIRST TIME GRADE</span>
                <span className="block text-base font-extrabold tracking-wide text-gold-400">CONSULT LTD.</span>
              </span>
            ) : (
              <span className="max-w-56 font-display text-base leading-tight font-extrabold tracking-wide uppercase">{brand.companyName}</span>
            )}
          </div>

          <div className="relative mt-16 md:mt-0">
            <h1 className="font-display text-[2rem] leading-[1.1] tracking-tight sm:text-[2.5rem]">
              <span className="font-medium">Hello,</span>
              <br />
              <span className="font-extrabold">welcome!</span>
            </h1>
            <p className="mt-8 inline-block rounded-full bg-brand-900/70 px-5 py-1.5 font-serif text-base italic text-white ring-2 ring-gold-500/90">{BRAND.tagline}</p>
          </div>
        </section>

        {/* Sign-in panel */}
        <section className="flex flex-col justify-center bg-white p-8 sm:p-10">
          {step ? <TwoStepPanel step={step} remember={remember} onBack={() => setStep(null)} /> : (
          <form onSubmit={submit} className="mx-auto w-full max-w-sm space-y-3.5" noValidate>
            <h2 className="mb-6 font-display text-2xl font-bold text-slate-900">Sign in</h2>

            {idle && !error && (
              <div role="status" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">You were signed out after a period of inactivity. Sign in again to continue.</div>
            )}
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
              className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl bg-linear-to-r from-brand-500 to-brand-700 py-3.5 text-sm font-bold tracking-wide text-white shadow-[0_12px_24px_-10px_rgba(1,40,145,0.7)] transition hover:brightness-105 active:translate-y-px disabled:opacity-70"
            >
              {busy && <Loader2 className="size-4 animate-spin" />}
              Sign in
            </button>

          </form>
          )}
        </section>
      </main>
      <footer className="text-center text-xs text-slate-500">
        <span className="font-semibold text-slate-700">SikaDesk</span> by <span className="font-medium text-slate-700">Variable-X Solutions</span> (<a href="tel:0500008001" className="font-medium text-slate-700 hover:text-brand-700 hover:underline">0500008001</a>)
      </footer>
    </div>
  );
}
