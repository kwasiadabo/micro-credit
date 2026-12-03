/**
 * Where requests come from, for the audit log: the device (phone model and platform version from Chrome's client
 * hints, which the User-Agent no longer carries) and the device's own location when the user allows it.
 * Sent as headers on every API call; nothing is sent while location is not allowed.
 */
let device = '';
let location = '';
const LOCATION_EVERY = 5 * 60_000;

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

function readLocation() {
  if (!navigator.geolocation) return;
  navigator.geolocation.getCurrentPosition(
    (p) => (location = `${p.coords.latitude.toFixed(6)},${p.coords.longitude.toFixed(6)},${Math.round(p.coords.accuracy)}`),
    () => {}, // refused or unavailable: keep the last known position (if any)
    { enableHighAccuracy: true, timeout: 15_000, maximumAge: LOCATION_EVERY },
  );
}

/** Start once when the app loads: device now, location now and every few minutes while the app is open. */
export function startClientContext() {
  readDevice();
  readLocation();
  setInterval(() => document.visibilityState === 'visible' && readLocation(), LOCATION_EVERY);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && readLocation());
}

export function clientHeaders() {
  const h = {};
  if (device) h['X-Client-Device'] = device;
  if (location) h['X-Client-Location'] = location;
  return h;
}
