import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, Download } from 'lucide-react';
import { api } from '../../lib/api.js';
import { Button, ErrorBox, Field, Input, Spinner } from '../../components/ui.jsx';

/** Six-digit code box (also takes a recovery code). */
export function CodeInput({ value, onChange, recovery = false, autoFocus = true }) {
  return (
    <Input
      value={value}
      onChange={(e) => onChange(recovery ? e.target.value : e.target.value.replace(/\D/g, '').slice(0, 6))}
      inputMode={recovery ? 'text' : 'numeric'}
      autoComplete="one-time-code"
      autoFocus={autoFocus}
      placeholder={recovery ? 'xxxxx-xxxxx' : '123 456'}
      className="text-center font-mono text-lg tracking-[0.3em]"
      aria-label={recovery ? 'Recovery code' : 'Code from the authenticator app'}
    />
  );
}

/** The one-time recovery codes, shown once, with copy and download. */
export function RecoveryCodes({ codes, onDone, doneLabel = 'I have saved them' }) {
  const [copied, setCopied] = useState(false);
  const text = codes.join('\n');
  const download = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([`FTG Micro Credit recovery codes\nEach code works once if you lose your phone.\n\n${text}\n`], { type: 'text/plain' }));
    a.download = 'ftg-recovery-codes.txt';
    a.click();
    URL.revokeObjectURL(a.href);
  };
  return (
    <div>
      <p className="mb-3 text-sm text-slate-600">Keep these recovery codes somewhere safe (not on the same phone). If you lose your phone, each code lets you sign in once. They are shown only now.</p>
      <ul className="mb-3 grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-3 font-mono text-sm ring-1 ring-slate-200">
        {codes.map((c) => <li key={c} className="tabular-nums">{c}</li>)}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="secondary" icon={copied ? Check : Copy} onClick={() => navigator.clipboard?.writeText(text).then(() => setCopied(true))}>{copied ? 'Copied' : 'Copy'}</Button>
        <Button type="button" size="sm" variant="secondary" icon={Download} onClick={download}>Download</Button>
        <Button type="button" size="sm" className="ml-auto" onClick={onDone}>{doneLabel}</Button>
      </div>
    </div>
  );
}

/**
 * Set up an authenticator app: scan the QR code (or type the key), then confirm with the first code.
 * `mfaToken` when signing in (forced set-up); otherwise the current session is used.
 * onEnabled(result) gets { recoveryCodes, token?, user? }.
 */
export function TwoStepSetup({ mfaToken, onEnabled }) {
  const [setup, setSetup] = useState(null);
  const [qr, setQr] = useState(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    api.post('/auth/mfa/setup', mfaToken ? { mfaToken } : {}).then(async (s) => {
      if (!live) return;
      setSetup(s);
      setQr(await QRCode.toDataURL(s.otpauthUrl, { margin: 1, width: 220, color: { dark: '#0f172a', light: '#ffffff' } }));
    }).catch(setError);
    return () => { live = false; };
  }, [mfaToken]);

  const confirm = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onEnabled(await api.post('/auth/mfa/enable', { ...(mfaToken && { mfaToken }), code }));
    } catch (err) {
      setError(err);
      setCode('');
    } finally {
      setBusy(false);
    }
  };

  if (!setup) return error ? <ErrorBox error={error} /> : <div className="grid place-items-center py-8"><Spinner className="size-5" /></div>;
  return (
    <form onSubmit={confirm} className="space-y-4">
      <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-600">
        <li>Install an authenticator app on your phone (Google Authenticator, Microsoft Authenticator or similar).</li>
        <li>In the app, add an account and scan this code.</li>
        <li>Type the six-digit code the app shows.</li>
      </ol>
      <div className="flex flex-col items-center gap-2 sm:flex-row sm:items-start sm:gap-4">
        {qr && <img src={qr} alt="QR code to scan with the authenticator app" className="size-44 rounded-lg ring-1 ring-slate-200" />}
        <div className="text-xs text-slate-500">
          Can&apos;t scan? Enter this key in the app:
          <p className="mt-1 break-all rounded bg-slate-50 px-2 py-1.5 font-mono text-sm text-slate-900 ring-1 ring-slate-200 select-all">{setup.secret}</p>
          <p className="mt-1">Account: {setup.account}</p>
        </div>
      </div>
      {error && <ErrorBox error={error} />}
      <Field label="Code from the app"><CodeInput value={code} onChange={setCode} autoFocus={false} /></Field>
      <Button type="submit" className="w-full" loading={busy} disabled={code.length !== 6}>Turn on two-step sign-in</Button>
    </form>
  );
}
