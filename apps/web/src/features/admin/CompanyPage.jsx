import { useEffect, useRef, useState } from 'react';
import { ImageUp, RotateCcw } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { useBranding } from '../../lib/branding.js';
import { Button, Card, Field, Input, Loading, PageHeader } from '../../components/ui.jsx';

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
      </div>
    </>
  );
}
