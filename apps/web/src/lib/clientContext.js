/**
 * Where requests come from, for the audit log: the device (phone model and platform version from Chrome's client
 * hints, which the User-Agent no longer carries) and the device's own location when the user allows it.
 * Sent as headers on every API call; nothing is sent while location is not allowed. Roles that require location
 * (field staff) cannot make changes without a recent position.
 */
import { useSyncExternalStore } from 'react';

let device = '';
let fix = null; // { lat, lng, acc, at }
let status = 'pending'; // pending | ok | denied | unavailable
const listeners = new Set();
const LOCATION_EVERY = 5 * 60_000;
export const LOCATION_MAX_AGE = 15 * 60_000; // the server refuses older positions for field roles

const notify = () => listeners.forEach((l) => l());

async function readDevice() {
  try {
    const d = navigator.userAgentData;
    if (!d?.getHighEntropyValues) return;
    const v = await d.getHighEntropyValues(['model', 'platformVersion']);
    device = [v.model ?? '', v.platform ?? d.platform ?? '', v.platformVersion ?? ''].map((x) => String(x).replace(/\|/g, ' ')).join('|');
  } catch {
    /* not available (Safari, Firefox): the server uses the User-Agent alone */
  }
}

/** Ask the device for its position (shows the browser's permission prompt the first time). */
export function requestLocation() {
  if (!navigator.geolocation) {
    status = 'unavailable';
    notify();
    return;
  }
  navigator.geolocation.getCurrentPosition(
    (p) => {
      fix = { lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy, at: p.timestamp || Date.now() };
      status = 'ok';
      notify();
    },
    (err) => {
      // Refused, or no fix: keep the last position while it is recent enough.
      if (err.code === 1) status = 'denied';
      else if (!fix || Date.now() - fix.at > LOCATION_MAX_AGE) status = 'unavailable';
      notify();
    },
    { enableHighAccuracy: true, timeout: 20_000, maximumAge: LOCATION_EVERY },
  );
}

/** Start once when the app loads: device now, location now and every few minutes while the app is open. */
export function startClientContext() {
  readDevice();
  requestLocation();
  setInterval(() => document.visibilityState === 'visible' && requestLocation(), LOCATION_EVERY);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && requestLocation());
  // Allowed later from the browser's site settings: pick it up straight away.
  navigator.permissions?.query({ name: 'geolocation' }).then((p) => { p.onchange = () => requestLocation(); }).catch(() => {});
}

// The last time the person pressed a key, clicked, touched or scrolled: sent as X-Idle-Ms so the server's idle
// timeout counts only real use, not screens that refresh themselves.
let lastActivity = Date.now();
const ACTIVITY = ['pointerdown', 'keydown', 'wheel', 'touchstart'];
if (typeof window !== 'undefined') for (const e of ACTIVITY) window.addEventListener(e, () => { lastActivity = Date.now(); }, { passive: true, capture: true });

export function clientHeaders() {
  const h = { 'X-Idle-Ms': String(Math.max(0, Date.now() - lastActivity)) };
  if (device) h['X-Client-Device'] = device;
  if (fix) h['X-Client-Location'] = `${fix.lat.toFixed(6)},${fix.lng.toFixed(6)},${Math.round(fix.acc)},${Math.max(0, Math.round((Date.now() - fix.at) / 1000))}`;
  return h;
}

const snapshot = () => (status === 'ok' && fix && Date.now() - fix.at > LOCATION_MAX_AGE ? 'stale' : status);
/** 'pending' | 'ok' | 'stale' | 'denied' | 'unavailable' */
export function useLocationStatus() {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, snapshot);
}
