import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { api } from '../../lib/api.js';
import { cx } from '../../components/ui.jsx';

const initials = (c) => [c?.firstName?.[0], c?.lastName?.[0]].filter(Boolean).join('').toUpperCase();

/** Latest photo id: from `photoId` (lists, loans) or the customer's documents (detail page). */
export const photoIdOf = (c) => c?.photoId ?? (c?.documents ?? []).filter((d) => d.docType === 'PHOTO').reduce((m, d) => Math.max(m, d.id), 0) ?? null;

/** Fetches the photo once per photo id (needs the signed-in token, so it's loaded as a blob and cached). */
function usePhotoUrl(customer) {
  const photoId = photoIdOf(customer) || null;
  const { data } = useQuery({
    queryKey: ['customer-photo', customer?.id, photoId],
    queryFn: async () => URL.createObjectURL(await api.blob(`/customers/${customer.id}/photo?v=${photoId}`)),
    enabled: !!customer?.id && !!photoId,
    staleTime: Infinity,
    gcTime: 30 * 60_000,
  });
  return data ?? null;
}

/**
 * Customer photo or initials. `enlarge` makes it tappable to view full size.
 * size: Tailwind size classes, e.g. 'size-8' (lists) or 'size-24' (profile).
 */
export default function CustomerAvatar({ customer, size = 'size-10', className, enlarge = false }) {
  const url = usePhotoUrl(customer);
  const [open, setOpen] = useState(false);
  const name = [customer?.firstName, customer?.lastName].filter(Boolean).join(' ');
  const text = size.includes('size-6') || size.includes('size-7') || size.includes('size-8') ? 'text-[11px]' : size.includes('size-1') ? 'text-sm' : 'text-lg';
  const face = url ? (
    <img src={url} alt={name} className={cx(size, 'shrink-0 rounded-full object-cover ring-2 ring-white shadow-sm', className)} />
  ) : (
    <span className={cx(size, text, 'grid shrink-0 place-items-center rounded-full bg-brand-100 font-semibold text-brand-700 ring-2 ring-white', className)} aria-hidden="true">
      {initials(customer)}
    </span>
  );
  if (!enlarge || !url) return face;
  return (
    <>
      <button type="button" onClick={(e) => { e.stopPropagation(); setOpen(true); }} className="shrink-0 rounded-full focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:outline-none" aria-label={`View photo of ${name}`}>
        {face}
      </button>
      {open && (
        <div role="dialog" aria-label={`Photo of ${name}`} className="fixed inset-0 z-50 grid place-items-center bg-slate-900/80 p-4" onClick={() => setOpen(false)}>
          <figure className="relative max-w-md" onClick={(e) => e.stopPropagation()}>
            <img src={url} alt={name} className="max-h-[75vh] w-auto rounded-2xl object-contain shadow-2xl" />
            <figcaption className="mt-3 text-center text-sm font-medium text-white">{name}</figcaption>
            <button type="button" onClick={() => setOpen(false)} className="absolute -top-3 -right-3 grid size-9 place-items-center rounded-full bg-white text-slate-700 shadow" aria-label="Close photo">
              <X className="size-4" />
            </button>
          </figure>
        </div>
      )}
    </>
  );
}
