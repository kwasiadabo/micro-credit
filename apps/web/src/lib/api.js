import { clientHeaders, requestLocation } from './clientContext.js';
import { showDocument } from './docViewer.js';
import { saveBlob } from './files.js';

const TOKEN_KEY = 'mc.token';

let memoryToken = null; // fallback when browser storage is blocked

/**
 * "Remember me" keeps the token in localStorage (survives closing the browser); otherwise it lives in
 * sessionStorage and ends with the tab — safer on shared branch computers.
 */
export const tokenStore = {
  get() {
    try {
      return localStorage.getItem(TOKEN_KEY) ?? sessionStorage.getItem(TOKEN_KEY) ?? memoryToken;
    } catch {
      return memoryToken;
    }
  },
  set(t, { remember = false } = {}) {
    memoryToken = t;
    try {
      localStorage.removeItem(TOKEN_KEY);
      sessionStorage.removeItem(TOKEN_KEY);
      if (t) (remember ? localStorage : sessionStorage).setItem(TOKEN_KEY, t);
    } catch {
      /* storage unavailable: session lasts for this page only */
    }
  },
};

export class ApiError extends Error {
  constructor(status, body) {
    super(body?.error?.message ?? `Request failed (${status})`);
    this.status = status;
    this.code = body?.error?.code;
    this.details = body?.error?.details;
  }
}

let onUnauthorized = () => {};
export const setUnauthorizedHandler = (fn) => (onUnauthorized = fn);

function qs(params) {
  if (!params) return '';
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') p.set(k, v);
  const s = p.toString();
  return s ? `?${s}` : '';
}

/**
 * Idempotency: a save made inside withIdempotencyKey carries that key (the first request only), so the server does it
 * once however often it arrives (double click, slow network, retry). See useAction.
 */
let pendingKey = null;
let pendingConfirm = false;
export const newIdempotencyKey = () => (globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`);
/** `confirmDuplicate`: the person confirmed a payment the server took for a duplicate is a separate one. */
export function withIdempotencyKey(key, fn, { confirmDuplicate = false } = {}) {
  pendingKey = key;
  pendingConfirm = confirmDuplicate;
  try {
    return fn();
  } finally {
    pendingKey = null;
    pendingConfirm = false;
  }
}

async function request(method, path, { body, params, raw, signal } = {}) {
  const headers = clientHeaders();
  if (method !== 'GET' && pendingKey) {
    headers['Idempotency-Key'] = pendingKey;
    pendingKey = null; // one request per key
  }
  if (method !== 'GET' && pendingConfirm && body && !(body instanceof FormData) && typeof body === 'object') {
    body = { ...body, confirmDuplicate: true };
    pendingConfirm = false;
  }
  const token = tokenStore.get();
  if (token) headers.Authorization = `Bearer ${token}`;
  let payload;
  if (body instanceof FormData) payload = body;
  else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await fetch(`/api/v1${path}${qs(params)}`, { method, headers, body: payload, signal });
  if (raw && res.ok) return res;
  const json = await res.json().catch(() => null);
  if (res.status === 401 && !path.startsWith('/auth/login')) {
    if (json?.error?.code === 'SESSION_IDLE') try { sessionStorage.setItem('mc.signedOut', 'idle'); } catch { /* storage blocked */ }
    onUnauthorized();
  }
  if (res.status === 428) requestLocation(); // field role without a recent position: try again for one
  if (!res.ok) throw new ApiError(res.status, json);
  return params?.withMeta ? json : json.data;
}

/** Paths whose PDFs are reports, shown in the page rather than in a window. */
const REPORT = /^\/(reports|compliance)\//;

export const api = {
  get: (path, params) => request('GET', path, { params }),
  list: (path, params) => request('GET', path, { params: { ...params, withMeta: 1 } }),
  post: (path, body) => request('POST', path, { body }),
  put: (path, body) => request('PUT', path, { body }),
  del: (path) => request('DELETE', path),
  /** Fetch an authenticated file (e.g. a customer photo) as a Blob. */
  async blob(path) {
    const res = await request('GET', path, { raw: true });
    return res.blob();
  },
  /**
   * POST and read a Server-Sent Events reply, calling onEvent for each `data:` JSON object.
   * Errors before the stream starts (validation, limits) throw ApiError like any other call.
   */
  async stream(path, body, onEvent, { signal } = {}) {
    const res = await request('POST', path, { body, raw: true, signal });
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let cut;
      while ((cut = buffer.indexOf('\n\n')) >= 0) {
        const chunk = buffer.slice(0, cut);
        buffer = buffer.slice(cut + 2);
        for (const line of chunk.split('\n')) if (line.startsWith('data: ')) onEvent(JSON.parse(line.slice(6)));
      }
    }
  },
  /** Fetch a file served by the API: its contents, the file name it is served as, and a title for it. */
  async fileBlob(path, params, { title } = {}) {
    const res = await request('GET', path, { params, raw: true });
    const blob = await res.blob();
    const name = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? 'download';
    const served = res.headers.get('X-Document-Title');
    return { blob, name, title: title ?? (served ? decodeURIComponent(served) : name.replace(/\.[a-z0-9]+$/i, '').replace(/[-_]+/g, ' ')) };
  },
  /**
   * Open a file served by the API. A PDF opens in the app (print or download from there): a report in the
   * page itself, anything else in the document window. Other files, and `download`, are saved: a Save box asks
   * where, in browsers that allow it.
   */
  async file(path, params, { download = false, title, inline = REPORT.test(path) } = {}) {
    const doc = await api.fileBlob(path, params, { title });
    if (download || !doc.blob.type.includes('pdf')) await saveBlob(doc.blob, doc.name);
    else showDocument({ ...doc, inline });
  },
};
