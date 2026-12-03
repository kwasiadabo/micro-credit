/**
 * Device and location of a request, for the audit log.
 *
 *   Device: worked out from the browser's User-Agent, plus the X-Client-Device hint the web app sends
 *   ("model|platform|platformVersion" from Chrome's client hints, which carry the phone model the User-Agent no
 *   longer does).
 *   Location: X-Client-Location "lat,lng,accuracyMetres,ageSeconds" from the device's own GPS, sent only when the user
 *   allowed location in the browser. Both headers come from the client, so they are checked and trimmed, and
 *   are evidence rather than proof.
 */
const clean = (s, max = 60) => String(s ?? '').replace(/[^\w .,()+/-]/g, '').trim().slice(0, max);

function browserOf(ua) {
  const m = (re) => ua.match(re)?.[1]?.split('.')[0];
  if (/EdgA?\/|Edg\//.test(ua)) return `Edge ${m(/EdgA?\/([\d.]+)/) ?? ''}`.trim();
  if (/SamsungBrowser\//.test(ua)) return `Samsung Internet ${m(/SamsungBrowser\/([\d.]+)/)}`;
  if (/OPR\/|Opera/.test(ua)) return `Opera ${m(/OPR\/([\d.]+)/) ?? ''}`.trim();
  if (/Firefox\/|FxiOS\//.test(ua)) return `Firefox ${m(/(?:Firefox|FxiOS)\/([\d.]+)/)}`;
  if (/CriOS\//.test(ua)) return `Chrome ${m(/CriOS\/([\d.]+)/)}`;
  if (/Chrome\//.test(ua)) return `Chrome ${m(/Chrome\/([\d.]+)/)}`;
  if (/Safari\//.test(ua) && /Version\//.test(ua)) return `Safari ${m(/Version\/([\d.]+)/)}`;
  if (/node|undici|curl|axios|python|okhttp|PostmanRuntime/i.test(ua)) return 'Script / API client';
  return null;
}

function osOf(ua) {
  let v;
  if ((v = ua.match(/Android ([\d.]+)/))) return `Android ${v[1]}`;
  if ((v = ua.match(/(?:iPhone|CPU) OS ([\d_]+)/))) return `iOS ${v[1].replace(/_/g, '.')}`;
  if (/iPad/.test(ua)) return 'iPadOS';
  if (/Windows NT 10/.test(ua)) return 'Windows 10/11';
  if ((v = ua.match(/Windows NT ([\d.]+)/))) return `Windows NT ${v[1]}`;
  if (/CrOS/.test(ua)) return 'ChromeOS';
  if (/Mac OS X/.test(ua)) return 'macOS';
  if (/Linux/.test(ua)) return 'Linux';
  return null;
}

function kindOf(ua, model) {
  if (/iPad|Tablet|SM-T|SM-X|Tab/i.test(ua + model)) return 'Tablet';
  if (/Mobi|iPhone|Android/.test(ua)) return /Android/.test(ua) && !/Mobi/.test(ua) ? 'Tablet' : 'Phone';
  if (/Windows|Macintosh|CrOS|X11/.test(ua)) return 'Computer';
  return null;
}

/** "Phone · SM-A515F · Android 13 · Chrome 131" */
export function describeDevice(userAgent, hint) {
  const ua = String(userAgent ?? '');
  if (!ua && !hint) return null;
  const [model, platform, platformVersion] = String(hint ?? '').split('|').map((x) => clean(x));
  let os = osOf(ua);
  // Chrome freezes the Android version in the User-Agent ("Android 10; K"); the hint has the real one.
  if (platform && platformVersion && (!os || /^Android 10$/.test(os) || os === 'macOS' || os === 'Windows 10/11')) {
    const major = platformVersion.split('.')[0];
    os = platform === 'Windows' ? (Number(major) >= 13 ? 'Windows 11' : 'Windows 10') : platform === 'macOS' ? `macOS ${platformVersion.split('.').slice(0, 2).join('.')}` : `${platform} ${major}`;
  }
  const parts = [kindOf(ua, model ?? ''), model && model !== 'K' ? model : null, os, browserOf(ua)].filter(Boolean);
  return parts.length ? parts.join(' · ').slice(0, 160) : clean(ua, 160) || null;
}

/** { latitude, longitude, accuracy } from "lat,lng,acc", or null when missing or not a valid position. */
export function parseLocation(header) {
  const m = String(header ?? '').match(/^\s*(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)(?:\s*,\s*(\d+(?:\.\d+)?))?(?:\s*,\s*(\d{1,7}))?\s*$/);
  if (!m) return null;
  const latitude = Number(Number(m[1]).toFixed(6));
  const longitude = Number(Number(m[2]).toFixed(6));
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  return { latitude, longitude, accuracy: m[3] == null ? null : Math.min(Math.round(Number(m[3])), 1_000_000), ageSeconds: m[4] == null ? null : Number(m[4]) };
}

/** Audit columns for a request (empty for the scheduler and other system work). */
export function requestOrigin(req) {
  const h = req?.headers ?? {};
  const ua = h['user-agent'];
  const loc = parseLocation(h['x-client-location']);
  return {
    device: describeDevice(ua, h['x-client-device']),
    userAgent: ua ? String(ua).slice(0, 400) : null,
    latitude: loc?.latitude ?? null,
    longitude: loc?.longitude ?? null,
    locationAccuracy: loc?.accuracy ?? null,
  };
}

/** How old a position may be for a role that requires location. */
export const LOCATION_MAX_AGE_SECONDS = 15 * 60;

/** A recent position from the device (for roles that require location). */
export function hasFreshLocation(req) {
  const loc = parseLocation(req?.headers?.['x-client-location']);
  return !!loc && loc.ageSeconds != null && loc.ageSeconds <= LOCATION_MAX_AGE_SECONDS;
}
