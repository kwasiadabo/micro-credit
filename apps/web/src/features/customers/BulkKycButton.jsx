import { useState } from 'react';
import { BadgeCheck } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useAuth } from '../../lib/auth.jsx';
import { useAction, useApi } from '../../lib/hooks.js';
import { Button, ErrorBox, Field, Loading, Modal, Textarea } from '../../components/ui.jsx';

const n = (v) => Number(v ?? 0).toLocaleString();

/**
 * Mark every pending customer (within your reach) as KYC verified in one step. Blacklisted, rejected and
 * name-match customers are left out; Ghana Card checks are not recorded for anyone.
 */
export default function BulkKycButton() {
  const { can } = useAuth();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [sure, setSure] = useState(false);
  const counts = useApi('kyc-bulk', '/customers/kyc/bulk-verify', undefined, { enabled: open });
  const c = counts.data;
  const go = useAction(() => api.post('/customers/kyc/bulk-verify', { reason, expected: c.toVerify }), {
    success: (r) => `${n(r.verified)} customer${r.verified === 1 ? '' : 's'} marked KYC verified`,
    invalidate: ['customers', 'customer', 'kyc-bulk'],
    onSuccess: () => { setOpen(false); setReason(''); setSure(false); },
    onError: () => counts.refetch(),
  });
  if (!can('customers.verify')) return null;
  const left = c ? c.leftOut.blacklisted + c.leftOut.underReview + c.leftOut.rejected : 0;
  return (
    <>
      <Button variant="secondary" icon={BadgeCheck} onClick={() => setOpen(true)}>Verify all KYC</Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Mark all pending customers as KYC verified"
        footer={<><Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button icon={BadgeCheck} loading={go.isPending} disabled={!c?.toVerify || reason.trim().length < 10 || !sure} onClick={() => go.mutate()}>Verify {c ? n(c.toVerify) : ''}</Button></>}
      >
        {counts.isLoading || !c ? <Loading /> : counts.error ? <ErrorBox error={counts.error} /> : (
          <div className="space-y-3 text-sm">
            <p className="text-base"><b className="tabular-nums">{n(c.toVerify)}</b> customer{c.toVerify === 1 ? '' : 's'} waiting for KYC {c.toVerify === 1 ? 'is' : 'are'} marked <b>verified</b>. <span className="text-slate-500">{n(c.alreadyVerified)} already verified.</span></p>
            {left > 0 && (
              <p className="text-slate-600">Left as they are: {[c.leftOut.blacklisted && `${n(c.leftOut.blacklisted)} blacklisted`, c.leftOut.underReview && `${n(c.leftOut.underReview)} with a sanctions or PEP name match`, c.leftOut.rejected && `${n(c.leftOut.rejected)} with KYC rejected`].filter(Boolean).join(', ')}. Deal with those one by one.</p>
            )}
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-amber-900 ring-1 ring-amber-200">Only the KYC status changes. A Ghana Card check (Verify ID) is not recorded for anyone, so reports still show whose card was actually checked. Bank of Ghana and FIC rules expect each customer&apos;s identity to be checked: do this only if that has been done.</p>
            <Field label="Reason *" hint="At least 10 characters; kept in the audit log with the list of customers">
              <Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. All Ghana Cards checked at the branches during the November review" />
            </Field>
            <label className="flex items-start gap-2"><input type="checkbox" className="mt-0.5 size-4 accent-brand-700" checked={sure} onChange={(e) => setSure(e.target.checked)} />I confirm these customers&apos; identities have been checked.</label>
            {go.error && <ErrorBox error={go.error} />}
          </div>
        )}
      </Modal>
    </>
  );
}
