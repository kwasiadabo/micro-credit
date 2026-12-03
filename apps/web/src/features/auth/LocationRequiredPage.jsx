import { Loader2, MapPin } from 'lucide-react';
import { requestLocation } from '../../lib/clientContext.js';
import { useAuth } from '../../lib/auth.jsx';
import { useBranding } from '../../lib/branding.js';

const isIos = typeof navigator !== 'undefined' && /iPhone|iPad|iPod/.test(navigator.userAgent);

/**
 * Shown instead of the app to people whose role requires location (field staff) until the device gives a
 * position. The server refuses their changes without one in any case.
 */
export default function LocationRequiredPage({ status }) {
  const { user, logout } = useAuth();
  const brand = useBranding();
  const finding = status === 'pending';
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-6 bg-slate-50 px-4 py-10">
      <main className="w-full max-w-md rounded-2xl bg-white p-8 shadow-[0_24px_60px_-28px_rgba(15,23,42,0.35)] ring-1 ring-slate-200">
        <div className="mb-6 flex items-center gap-3">
          <img src={brand.logoUrl} alt="" className="size-11 rounded-lg object-contain" />
          <span className="grid size-11 place-items-center rounded-lg bg-brand-50 text-brand-700"><MapPin className="size-5" /></span>
        </div>
        <h1 className="font-display text-2xl font-bold text-slate-900">{finding ? 'Finding your location…' : 'Turn on location to continue'}</h1>
        <p className="mt-1 text-sm text-slate-600">
          {user.roleName ? `As ${/^[aeiou]/i.test(user.roleName) ? 'an' : 'a'} ${user.roleName.toLowerCase()}` : 'In your role'}, SikaDesk records where each payment, visit and change is made. Allow this device to share its location to carry on.
        </p>
        {status === 'denied' && (
          <div role="alert" className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            <p className="font-semibold">Location is blocked for this site.</p>
            {isIos
              ? <p className="mt-1">Open <b>Settings → Privacy &amp; Security → Location Services</b>, turn it on, and allow it for your browser. Then tap <b>Try again</b>.</p>
              : <p className="mt-1">Tap the icon beside the web address (padlock or settings), choose <b>Permissions → Location → Allow</b>, and make sure location is switched on in the phone's quick settings. Then tap <b>Try again</b>.</p>}
          </div>
        )}
        {(status === 'unavailable' || status === 'stale') && (
          <div role="alert" className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            The device could not find its position. Switch on location (GPS) in the phone's settings, move near a window or outside, and try again.
          </div>
        )}
        <button type="button" onClick={requestLocation} disabled={finding} className="mt-6 flex w-full items-center justify-center gap-2 rounded-xl bg-linear-to-r from-brand-500 to-brand-700 py-3 text-sm font-bold text-white shadow-[0_12px_24px_-10px_rgba(1,40,145,0.7)] transition hover:brightness-105 disabled:opacity-60">
          {finding ? <Loader2 className="size-4 animate-spin" /> : <MapPin className="size-4" />}{finding ? 'Waiting for the device…' : 'Try again'}
        </button>
        <button type="button" onClick={logout} className="mt-4 text-xs font-semibold text-slate-500 hover:underline">Sign out</button>
      </main>
    </div>
  );
}
