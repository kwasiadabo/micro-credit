import { BUSINESS_SECTORS, SECTOR_LABELS, CONSENT_KINDS, CONSENT_LABELS, CONSENT_METHODS, EMPLOYMENT_TYPES, RELATED_PARTY_TYPES, portfolioOnly, companyWide } from '@mc/shared';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useFieldArray, useForm } from 'react-hook-form';
import { ArrowLeft, Camera, Plus, Trash2 } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useAction, useApi } from '../../lib/hooks.js';
import { useAuth } from '../../lib/auth.jsx';
import { useBranches, useOfficers, toOptions } from '../../lib/lookups.js';
import { humanize, moneyPlain } from '../../lib/format.js';
import { Button, Card, Field, Input, Loading, PageHeader, Select, Textarea } from '../../components/ui.jsx';
import PhotoCapture from '../../components/PhotoCapture.jsx';
import CustomerAvatar, { photoIdOf } from './CustomerAvatar.jsx';

const ID_TYPES = [
  ['GHANA_CARD', 'Ghana Card'], ['PASSPORT', 'Passport'], ['VOTER_ID', "Voter's ID"], ['DRIVERS_LICENSE', "Driver's licence"], ['SSNIT', 'SSNIT'], ['OTHER', 'Other'],
].map(([value, label]) => ({ value, label }));

export default function CustomerFormPage() {
  const { id } = useParams();
  const nav = useNavigate();
  const { user, can } = useAuth();
  const existing = useApi('customer', `/customers/${id}`, undefined, { enabled: !!id });
  const branches = useBranches();
  const { register, handleSubmit, reset, watch, control, formState: { errors } } = useForm({
    defaultValues: { branchId: user.branchId ?? '', idType: 'GHANA_CARD', openSavings: true, guarantors: [], consentKinds: [], consentMethod: 'SIGNED_FORM', officerId: portfolioOnly(user) ? user.id : '' },
  });
  const guarantors = useFieldArray({ control, name: 'guarantors' });
  const officers = useOfficers(watch('branchId') || undefined);
  const staff = useApi('users', '/users', { active: 'true' }, { enabled: can('customers.verify') });

  useEffect(() => {
    if (existing.data) {
      const c = existing.data;
      reset({ ...c, monthlyIncome: c.monthlyIncome == null ? '' : moneyPlain(c.monthlyIncome), monthlyExpenses: c.monthlyExpenses == null ? '' : moneyPlain(c.monthlyExpenses), officerId: c.officerId ?? '', gender: c.gender ?? '', dateOfBirth: c.dateOfBirth ?? '', idExpiryDate: c.idExpiryDate ?? '', employmentType: c.employmentType ?? '', sector: c.sector ?? '', relatedParty: c.relatedParty ?? '', relatedUserId: c.relatedUserId ?? '' });
    }
  }, [existing.data, reset]);

  const [photo, setPhoto] = useState(null); // { file, url } captured during registration
  const [photoOpen, setPhotoOpen] = useState(false);
  const [sameId, setSameId] = useState(null); // the customer who already has this Ghana Card number
  useEffect(() => () => photo && URL.revokeObjectURL(photo.url), [photo]);
  const save = useAction(async (body) => {
    if (id) return api.put(`/customers/${id}`, body);
    const created = await api.post('/customers', body);
    if (photo) {
      const fd = new FormData();
      fd.append('docType', 'PHOTO');
      fd.append('file', photo.file);
      await api.post(`/customers/${created.id}/documents`, fd).catch(() => null); // customer is saved even if the photo fails
    }
    return created;
  }, {
    success: id ? 'Customer updated' : 'Customer registered',
    invalidate: ['customers', 'customer'],
    onSuccess: (c) => nav(`/customers/${c.id}`),
    onError: (err) => setSameId(err.code === 'DUPLICATE_ID' ? err.details?.customer ?? null : null),
  });

  const submit = (v) => {
    const body = {
      ...v,
      // Disabled selects are left out of form values, so fall back to the record / signed-in user.
      branchId: Number(v.branchId || existing.data?.branchId || user.branchId),
      officerId: portfolioOnly(user) ? (existing.data?.officerId ?? user.id) : v.officerId ? Number(v.officerId) : null,
      gender: v.gender || null,
      dateOfBirth: v.dateOfBirth || null,
      monthlyIncome: v.monthlyIncome === '' ? null : v.monthlyIncome,
      monthlyExpenses: v.monthlyExpenses === '' || v.monthlyExpenses == null ? null : v.monthlyExpenses,
      idExpiryDate: v.idExpiryDate || null,
      employmentType: v.employmentType || null,
      sector: v.sector || null,
      relatedParty: v.relatedParty || null,
      relatedUserId: v.relatedParty && v.relatedUserId ? Number(v.relatedUserId) : null,
      relatedTo: v.relatedParty ? v.relatedTo || null : null,
    };
    if (!can('customers.verify')) for (const k of ['relatedParty', 'relatedUserId', 'relatedTo']) delete body[k];
    const kinds = Array.isArray(v.consentKinds) ? v.consentKinds : v.consentKinds ? [v.consentKinds] : [];
    delete body.consentKinds;
    delete body.consentMethod;
    if (!id && kinds.length) body.consent = { kinds, method: v.consentMethod };
    if (id) {
      for (const k of ['guarantors', 'openSavings', 'id', 'customerNo', 'branch', 'officer', 'documents', 'accounts', 'loans', 'createdAt', 'updatedAt', 'createdBy']) delete body[k];
      if (!can('customers.verify')) {
        delete body.kycStatus;
        delete body.status;
      }
    }
    save.mutate(body);
  };

  if (id && existing.isLoading) return <Loading />;
  const req = { required: 'Required' };

  return (
    <form onSubmit={handleSubmit(submit)}>
      <PageHeader
        back={<Link to={id ? `/customers/${id}` : '/customers'} className="mb-1 inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-700"><ArrowLeft className="size-3" /> Back</Link>}
        title={id ? `Edit ${existing.data?.customerNo}` : 'Register customer'}
        actions={<Button type="submit" loading={save.isPending}>{id ? 'Save changes' : 'Register customer'}</Button>}
      />
      {sameId && (
        <p className="mb-4 rounded-lg bg-rose-50 px-4 py-2.5 text-sm text-rose-900 ring-1 ring-rose-200">
          <strong>Already registered.</strong> This ID number belongs to {sameId.name} ({sameId.customerNo}). One person has one customer record:{' '}
          <Link to={`/customers/${sameId.id}`} className="font-medium underline">open {sameId.name}</Link> instead, or correct the ID number.
        </p>
      )}
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card title="Personal details">
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="First name *" error={errors.firstName?.message}><Input {...register('firstName', req)} /></Field>
              <Field label="Other names"><Input {...register('otherNames')} /></Field>
              <Field label="Last name *" error={errors.lastName?.message}><Input {...register('lastName', req)} /></Field>
              <Field label="Gender"><Select {...register('gender')} placeholder="—" options={[{ value: 'FEMALE', label: 'Female' }, { value: 'MALE', label: 'Male' }]} /></Field>
              <Field label="Date of birth"><Input type="date" {...register('dateOfBirth')} /></Field>
              <Field label="Phone *" error={errors.phone?.message}><Input {...register('phone', req)} placeholder="024 000 0000" /></Field>
              <Field label="Alternative phone"><Input {...register('altPhone')} /></Field>
              <Field label="Email" className="sm:col-span-2"><Input type="email" {...register('email')} /></Field>
              <Field label="ID type"><Select {...register('idType')} options={ID_TYPES} /></Field>
              <Field label="ID number"><Input {...register('idNumber')} placeholder="GHA-000000000-0" /></Field>
              <Field label="ID expiry date" hint="As printed on the card"><Input type="date" {...register('idExpiryDate')} /></Field>
              <Field label="Residential address" className="sm:col-span-2"><Input {...register('address')} /></Field>
              <Field label="City / town"><Input {...register('city')} /></Field>
            </div>
          </Card>
          <Card title="Livelihood">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Occupation"><Input {...register('occupation')} /></Field>
              <Field label="Business sector" hint="For the Bank of Ghana sector analysis of loans"><Select {...register('sector')} placeholder="—" options={BUSINESS_SECTORS.map((v) => ({ value: v, label: SECTOR_LABELS[v] }))} /></Field>
              <Field label="Employment"><Select {...register('employmentType')} placeholder="—" options={EMPLOYMENT_TYPES.map((v) => ({ value: v, label: humanize(v) }))} /></Field>
              <Field label="Employer" hint="When salaried or casual"><Input {...register('employer')} /></Field>
              <Field label="Source of funds" hint="Where the money to repay comes from; required for high-risk customers"><Input {...register('sourceOfFunds')} placeholder="e.g. Profits from provisions shop" /></Field>
              <Field label="Source of wealth" hint="How they came by what they own; needed for high-risk customers and PEPs (enhanced due diligence)"><Input {...register('sourceOfWealth')} placeholder="e.g. Inherited farmland; 20 years of trading" /></Field>
              <Field label="Monthly income (GH₵)"><Input inputMode="decimal" {...register('monthlyIncome')} /></Field>
              <Field label="Monthly living & business expenses (GH₵)" hint="Used in the affordability check"><Input inputMode="decimal" {...register('monthlyExpenses')} /></Field>
              <Field label="Business name"><Input {...register('businessName')} /></Field>
              <Field label="Business location"><Input {...register('businessAddress')} /></Field>
              <Field label="Notes" className="sm:col-span-2"><Textarea {...register('notes')} /></Field>
            </div>
          </Card>
          {!id && (
            <Card title="Consent and declaration" hint="Tick only what the customer has signed or thumbprinted on the registration form">
              <div className="space-y-2">
                {CONSENT_KINDS.map((k) => (
                  <label key={k} className="flex items-center gap-2 text-sm"><input type="checkbox" value={k} {...register('consentKinds')} className="size-4 rounded border-slate-300" /> {CONSENT_LABELS[k]}</label>
                ))}
                <Field label="How" className="max-w-xs"><Select {...register('consentMethod')} options={CONSENT_METHODS.map((v) => ({ value: v, label: humanize(v) }))} /></Field>
                <p className="text-xs text-slate-500">A loan is approved only once the use of personal data and the declaration are recorded. They can also be recorded later on the customer page.</p>
              </div>
            </Card>
          )}
          {!id && (
            <Card title="Guarantors" actions={<Button size="sm" variant="secondary" icon={Plus} onClick={() => guarantors.append({ name: '', phone: '', relationship: '' })}>Add guarantor</Button>}>
              {guarantors.fields.length === 0 && <p className="text-sm text-slate-500">No guarantors added. Some products require one before a loan can be applied for.</p>}
              <div className="space-y-3">
                {guarantors.fields.map((f, i) => (
                  <div key={f.id} className="grid items-end gap-2 sm:grid-cols-[1fr_1fr_1fr_auto]">
                    <Field label="Name"><Input {...register(`guarantors.${i}.name`, req)} /></Field>
                    <Field label="Phone"><Input {...register(`guarantors.${i}.phone`, req)} /></Field>
                    <Field label="Relationship"><Input {...register(`guarantors.${i}.relationship`)} /></Field>
                    <Button variant="ghost" icon={Trash2} onClick={() => guarantors.remove(i)} aria-label="Remove guarantor" />
                  </div>
                ))}
              </div>
            </Card>
          )}
        </div>
        <div className="space-y-4">
          {id && existing.data && <EditPhotoCard customer={existing.data} />}
          {can('customers.verify') && (
            <Card title="Related party" hint="A director, shareholder or member of staff, or someone close to one">
              <div className="space-y-3">
                <Field label="Related as"><Select {...register('relatedParty')} placeholder="Not related" options={RELATED_PARTY_TYPES.map((v) => ({ value: v, label: humanize(v) }))} /></Field>
                {watch('relatedParty') && (
                  <>
                    <Field label="Related to" hint="Name, and how (e.g. brother of the branch manager)"><Input {...register('relatedTo')} /></Field>
                    <Field label="That person's login" hint="They will never approve, reject or pay out this customer's loans"><Select {...register('relatedUserId')} placeholder="None" options={toOptions(staff.data)} /></Field>
                    <p className="text-xs text-slate-500">Loans to related parties are approved by head office (Compliance settings).</p>
                  </>
                )}
              </div>
            </Card>
          )}
          {!id && (
            <Card title="Photo">
              <div className="flex items-center gap-4">
                {photo ? (
                  <img src={photo.url} alt="Customer" className="size-20 shrink-0 rounded-full object-cover ring-2 ring-white shadow" />
                ) : (
                  <span className="grid size-20 shrink-0 place-items-center rounded-full bg-slate-100 text-slate-400"><Camera className="size-7" /></span>
                )}
                <div className="space-y-2">
                  <p className="text-xs text-slate-500">Optional — can also be added later from the customer page.</p>
                  <Button size="sm" variant="secondary" icon={Camera} onClick={() => setPhotoOpen(true)}>{photo ? 'Retake photo' : 'Take photo'}</Button>
                </div>
              </div>
              <PhotoCapture open={photoOpen} onClose={() => setPhotoOpen(false)} onCapture={(file) => { setPhoto({ file, url: URL.createObjectURL(file) }); setPhotoOpen(false); }} />
            </Card>
          )}
          <Card title="Assignment">
            <div className="space-y-3">
              <Field label="Branch *">
                <Select {...register('branchId', req)} placeholder="Select branch" options={toOptions(branches.data)} disabled={!companyWide(user)} />
              </Field>
              <Field label="Loan officer">
                <Select {...register('officerId')} placeholder="Unassigned" options={toOptions(officers.data)} disabled={portfolioOnly(user)} />
              </Field>
              {id && (
                <>
                  {can('customers.verify') ? (
                    <>
                      <Field label="KYC status"><Select {...register('kycStatus')} options={['PENDING', 'VERIFIED', 'REJECTED'].map((v) => ({ value: v, label: v[0] + v.slice(1).toLowerCase() }))} /></Field>
                      <Field label="Customer status"><Select {...register('status')} options={['ACTIVE', 'INACTIVE', 'BLACKLISTED'].map((v) => ({ value: v, label: v[0] + v.slice(1).toLowerCase() }))} /></Field>
                    </>
                  ) : (
                    <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
                      KYC is <strong>{existing.data?.kycStatus?.toLowerCase()}</strong> and the customer is <strong>{existing.data?.status?.toLowerCase()}</strong>. A branch manager verifies KYC and changes customer standing.
                    </p>
                  )}
                </>
              )}
              {!id && (
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" {...register('openSavings')} className="size-4 rounded border-slate-300" /> Open a collateral account
                </label>
              )}
            </div>
          </Card>
        </div>
      </div>
    </form>
  );
}

/** Edit page: the customer's current photo, with the option to retake it. */
function EditPhotoCard({ customer }) {
  const [open, setOpen] = useState(false);
  const save = useAction(
    (file) => {
      const fd = new FormData();
      fd.append('docType', 'PHOTO');
      fd.append('file', file);
      return api.post(`/customers/${customer.id}/documents`, fd);
    },
    { success: 'Photo updated', invalidate: ['customer', 'customers'], onSuccess: () => setOpen(false) },
  );
  const has = !!photoIdOf(customer);
  return (
    <Card title="Photo">
      <div className="flex items-center gap-4">
        <CustomerAvatar customer={customer} size="size-24" enlarge />
        <div className="space-y-2">
          <p className="text-xs text-slate-500">{has ? 'Tap the photo to view it full size.' : 'No photo yet.'}</p>
          <Button size="sm" variant="secondary" icon={Camera} onClick={() => setOpen(true)}>{has ? 'Change photo' : 'Take photo'}</Button>
        </div>
      </div>
      <PhotoCapture open={open} onClose={() => setOpen(false)} saving={save.isPending} onCapture={(file) => save.mutate(file)} title={`Photo of ${customer.firstName} ${customer.lastName}`} />
    </Card>
  );
}
