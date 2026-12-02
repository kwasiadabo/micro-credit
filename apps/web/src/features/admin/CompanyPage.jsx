import { useEffect, useRef, useState } from 'react';
import { ImageUp, RotateCcw } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { useBranding } from '../../lib/branding.js';
import { MIN_SOFTWARE_SUPPORT_FEE, toMinor } from '@mc/shared';
import { money, moneyPlain } from '../../lib/format.js';
import { Button, Card, Field, Input, Loading, PageHeader } from '../../components/ui.jsx';

/** What every applicant pays before approval: registration fee (+ the software support fee) and, if enforced, the product's collateral. */
function UpfrontCard({ settings }) {
  const [r, setR] = useState({ registrationFee: moneyPlain(settings.registrationFee ?? 0), softwareSupportFee: moneyPlain(settings.softwareSupportFee ?? 0), enforceCollateral: !!settings.enforceCollateral });
  const save = useAction(() => api.put('/calendar/settings', { registrationFee: r.registrationFee || '0', softwareSupportFee: r.softwareSupportFee || '0', enforceCollateral: r.enforceCollateral }), {
    success: 'Loan requirements saved',
    invalidate: ['settings'],
  });
  const isAmount = (v) => /^\d+(\.\d{1,2})?$/.test(v || '0');
  const supportOk = isAmount(r.softwareSupportFee) && toMinor(r.softwareSupportFee || '0') >= MIN_SOFTWARE_SUPPORT_FEE;
  const valid = isAmount(r.registrationFee) && supportOk;
  const support = isAmount(r.softwareSupportFee) ? toMinor(r.softwareSupportFee || '0') : 0;
  const fee = isAmount(r.registrationFee) ? toMinor(r.registrationFee || '0') : 0;
  return (
    <Card title="Before a loan is approved" className="lg:col-span-2" actions={<Button size="sm" disabled={!valid} loading={save.isPending} onClick={() => save.mutate()}>Save</Button>}>
      <p className="mb-4 text-sm text-slate-600">
        Every applicant (each member of a group loan too) pays the registration fee before their loan can be approved, whatever the product. It is income and is not refunded.
        {' '}The software support fee is added to every application; it is collected for the software vendor and paid to them each month (Administration → Software vendor).
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Registration fee (GH₵)">
            <Input inputMode="decimal" value={r.registrationFee} onChange={(e) => setR({ ...r, registrationFee: e.target.value })} aria-invalid={!isAmount(r.registrationFee)} />
          </Field>
          <Field label="Software support fee (GH₵)" hint="At least GH₵10.00" error={supportOk ? undefined : 'Cannot be less than GH₵10.00'}>
            <Input inputMode="decimal" value={r.softwareSupportFee} onChange={(e) => setR({ ...r, softwareSupportFee: e.target.value })} aria-invalid={!supportOk} />
          </Field>
          <p className="text-xs text-slate-500 sm:col-span-2">{valid ? `Each applicant pays ${money(fee + support)} in fees before approval.` : 'Enter amounts such as 50 or 50.00.'}</p>
        </div>
        <div className="rounded-lg bg-slate-50 px-3 py-3 text-sm ring-1 ring-slate-200">
          <label className="flex items-start gap-2">
            <input type="checkbox" className="mt-0.5 size-4 accent-brand-700" checked={r.enforceCollateral} onChange={(e) => setR({ ...r, enforceCollateral: e.target.checked })} />
            <span>
              <span className="font-medium text-slate-900">Require cash collateral on every application</span>
              <span className="block text-xs text-slate-500">The percentage is set on each credit product. The collateral is locked in the customer&apos;s savings until the loan is repaid (or the application is rejected); a manager can use it if the customer falls behind.</span>
            </span>
          </label>
        </div>
      </div>
    </Card>
  );
}

export default function CompanyPage() {
  const settings = useApi('settings', '/calendar/settings');
  const branding = useBranding();
  const [f, setF] = useState(null);
  const fileRef = useRef(null);
  const [preview, setPreview] = useState(null);

  useEffect(() => {
    if (settings.data) setF({ companyName: settings.data.companyName, address: settings.data.address ?? '', phone: settings.data.phone ?? '', email: settings.data.email ?? '' });
  }, [settings.data]);
  useEffect(() => () => preview && URL.revokeObjectURL(preview.url), [preview]);

  const save = useAction(() => api.put('/branding', { ...f, address: f.address || null, phone: f.phone || null, email: f.email || null }), {
    success: 'Company details saved',
    invalidate: ['settings', 'branding'],
  });
  const upload = useAction(
    (file) => {
      const fd = new FormData();
      fd.append('file', file);
      return api.post('/branding/logo', fd);
    },
    { success: 'Logo updated — it now appears in the app and on PDFs', invalidate: ['branding', 'settings'], onSuccess: () => setPreview(null) },
  );
  const remove = useAction(() => api.del('/branding/logo'), { success: 'Back to the standard FTG logo', invalidate: ['branding', 'settings'] });

  if (!f) return <Loading />;
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const pick = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!/^image\/(png|jpeg)$/.test(file.type)) return setPreview({ error: 'Choose a PNG or JPEG image.' });
    if (file.size > 2 * 1024 * 1024) return setPreview({ error: 'The image must be 2 MB or smaller.' });
    setPreview({ file, url: URL.createObjectURL(file) });
  };

  return (
    <>
      <PageHeader title="Company settings" subtitle="Name, contact details and logo shown in the app, on receipts, schedules and reports." />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Logo">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
            <div className="grid size-36 shrink-0 place-items-center rounded-xl border border-dashed border-slate-300 bg-slate-50 p-3">
              <img src={preview?.url ?? branding.logoUrl} alt="Company logo" className="max-h-full max-w-full object-contain" />
            </div>
            <div className="min-w-0 space-y-3">
              <p className="text-sm text-slate-600">
                {preview?.url ? 'Preview — not saved yet.' : branding.hasCustomLogo ? 'Your uploaded logo is in use.' : 'The standard FTG logo is in use.'}
              </p>
              <p className="text-xs text-slate-500">PNG or JPEG, up to 2 MB. A square image or one with a transparent background looks best in the sidebar.</p>
              {preview?.error && <p className="text-sm text-rose-600">{preview.error}</p>}
              <input ref={fileRef} type="file" accept="image/png,image/jpeg" className="hidden" onChange={pick} />
              <div className="flex flex-wrap gap-2">
                {preview?.file ? (
                  <>
                    <Button loading={upload.isPending} onClick={() => upload.mutate(preview.file)}>Save logo</Button>
                    <Button variant="secondary" onClick={() => setPreview(null)}>Cancel</Button>
                  </>
                ) : (
                  <Button variant="secondary" icon={ImageUp} onClick={() => fileRef.current?.click()}>{branding.hasCustomLogo ? 'Replace logo' : 'Upload logo'}</Button>
                )}
                {branding.hasCustomLogo && !preview?.file && (
                  <Button variant="ghost" icon={RotateCcw} loading={remove.isPending} onClick={() => confirm('Remove the uploaded logo and use the standard FTG logo?') && remove.mutate()}>
                    Use standard logo
                  </Button>
                )}
              </div>
            </div>
          </div>
        </Card>
        <Card title="Company details" actions={<Button size="sm" loading={save.isPending} onClick={() => save.mutate()}>Save</Button>}>
          <div className="space-y-3">
            <Field label="Company name" hint="Shown in the app, on receipts, schedules and reports"><Input value={f.companyName} onChange={set('companyName')} /></Field>
            <Field label="Address" hint="Printed on receipts"><Input value={f.address} onChange={set('address')} /></Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Phone"><Input value={f.phone} onChange={set('phone')} /></Field>
              <Field label="Email"><Input type="email" value={f.email} onChange={set('email')} /></Field>
            </div>
          </div>
        </Card>
        <UpfrontCard settings={settings.data} />
      </div>
    </>
  );
}
