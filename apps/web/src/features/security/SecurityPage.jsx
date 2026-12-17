import { useState } from 'react';
import { ShieldCheck, ShieldOff } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { useAction } from '../../lib/hooks.js';
import { date } from '../../lib/format.js';
import { Badge, Button, Card, Field, Input, Modal, PageHeader } from '../../components/ui.jsx';
import { CodeInput, RecoveryCodes, TwoStepSetup } from './TwoStep.jsx';
import SessionsCard from './SessionsCard.jsx';

/** Two-step sign-in for the signed-in user: turn on, new recovery codes, turn off. */
export default function SecurityPage() {
  const { user, refresh, clearSession } = useAuth();
  const [mode, setMode] = useState(null); // setup | codes | disable
  const [codes, setCodes] = useState(null);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const newCodes = useAction(() => api.post('/auth/mfa/recovery-codes', { code }), { success: 'New recovery codes made; the old ones no longer work', onSuccess: (r) => { setCodes(r.recoveryCodes); setMode(null); setCode(''); } });
  const disable = useAction(() => api.post('/auth/mfa/disable', { password, code }), { success: 'Two-step sign-in turned off', onSuccess: () => { setMode(null); setCode(''); setPassword(''); refresh(); } });
  const on = user.totpEnabled;
  return (
    <>
      <PageHeader title="Two-step sign-in" subtitle="After your password, confirm each sign-in with a code from an authenticator app on your phone. Someone who learns your password still can't get in." />
      <div className="grid gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          {codes ? (
            <RecoveryCodes codes={codes} onDone={() => { setCodes(null); setMode(null); refresh(); }} />
          ) : mode === 'setup' ? (
            <TwoStepSetup onEnabled={(r) => setCodes(r.recoveryCodes)} />
          ) : (
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
              <span className={`grid size-12 shrink-0 place-items-center rounded-xl ${on ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>{on ? <ShieldCheck className="size-6" /> : <ShieldOff className="size-6" />}</span>
              <div className="flex-1">
                <p className="font-semibold">{on ? 'On' : 'Off'} {user.mfaRequired && <Badge tone="blue">Required for your role</Badge>}</p>
                <p className="text-sm text-slate-600">{on ? `Since ${date(user.totpEnabledAt)}. You'll be asked for a code each time you sign in.` : 'Only your password protects this account.'}</p>
              </div>
              {on ? (
                <div className="flex flex-wrap gap-2">
                  <Button variant="secondary" onClick={() => setMode('codes')}>New recovery codes</Button>
                  {!user.mfaRequired && <Button variant="secondary" onClick={() => setMode('disable')}>Turn off</Button>}
                </div>
              ) : <Button onClick={() => setMode('setup')}>Turn on</Button>}
            </div>
          )}
        </Card>
        <Card title="Lost your phone?">
          <p className="text-sm text-slate-600">Sign in with one of your recovery codes, then turn two-step sign-in off and on again with the new phone. No codes left? An administrator can reset it for you under <b>Users</b>.</p>
        </Card>
        <div className="lg:col-span-3"><SessionsCard onSignedOutEverywhere={clearSession} /></div>
      </div>
      <Modal open={mode === 'codes'} onClose={() => setMode(null)} title="New recovery codes" footer={<><Button variant="secondary" onClick={() => setMode(null)}>Cancel</Button><Button loading={newCodes.isPending} disabled={code.length !== 6} onClick={() => newCodes.mutate()}>Make new codes</Button></>}>
        <Field label="Code from the app"><CodeInput value={code} onChange={setCode} /></Field>
      </Modal>
      <Modal open={mode === 'disable'} onClose={() => setMode(null)} title="Turn off two-step sign-in" footer={<><Button variant="secondary" onClick={() => setMode(null)}>Cancel</Button><Button variant="danger" loading={disable.isPending} disabled={!password || code.length < 6} onClick={() => disable.mutate()}>Turn off</Button></>}>
        <div className="space-y-3">
          <Field label="Password"><Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
          <Field label="Code from the app (or a recovery code)"><CodeInput value={code} onChange={setCode} recovery autoFocus={false} /></Field>
        </div>
      </Modal>
    </>
  );
}
