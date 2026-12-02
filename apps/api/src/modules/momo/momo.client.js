/**
 * MTN MoMo API client (Collections: RequestToPay; Disbursements: Transfer), following momodeveloper.mtn.com:
 *   token      POST {base}/{product}/token/             Basic <apiUser:apiKey>, Ocp-Apim-Subscription-Key
 *   collect    POST {base}/collection/v1_0/requesttopay  X-Reference-Id (UUID), X-Target-Environment, [X-Callback-Url]
 *              GET  {base}/collection/v1_0/requesttopay/{referenceId}
 *   pay out    POST {base}/disbursement/v1_0/transfer
 *              GET  {base}/disbursement/v1_0/transfer/{referenceId}
 * POSTs return 202 Accepted; the transaction is PENDING until the customer approves on their phone (or it
 * fails), then SUCCESSFUL or FAILED. Callbacks are not signed: the app always confirms by checking the status.
 *
 * MOMO_MODE=mock simulates it (numbers ending in 0 fail; everything else succeeds on the first status check).
 */
import env from '../../config/env.js';

const BASES = { sandbox: 'https://sandbox.momodeveloper.mtn.com', production: 'https://proxy.momoapi.mtn.com' };
const tokens = new Map(); // product -> { token, expires }

export const momoEnabled = () => env.MOMO_MODE !== 'off';
const target = () => env.MOMO_TARGET_ENV ?? (env.MOMO_MODE === 'production' ? 'mtnghana' : 'sandbox');
export const momoCurrency = () => env.MOMO_CURRENCY ?? (env.MOMO_MODE === 'sandbox' ? 'EUR' : 'GHS');
const base = () => env.MOMO_BASE_URL ?? BASES[env.MOMO_MODE];

function creds(product) {
  const c = product === 'collection'
    ? { key: env.MOMO_COLLECTION_KEY, user: env.MOMO_COLLECTION_USER, apiKey: env.MOMO_COLLECTION_API_KEY }
    : { key: env.MOMO_DISBURSEMENT_KEY, user: env.MOMO_DISBURSEMENT_USER, apiKey: env.MOMO_DISBURSEMENT_API_KEY };
  if (!c.key || !c.user || !c.apiKey) throw new Error(`MTN MoMo ${product} credentials are not set`);
  return c;
}

async function token(product) {
  const cached = tokens.get(product);
  if (cached && cached.expires > Date.now() + 60_000) return cached.token;
  const c = creds(product);
  const res = await fetch(`${base()}/${product}/token/`, {
    method: 'POST',
    headers: { Authorization: `Basic ${Buffer.from(`${c.user}:${c.apiKey}`).toString('base64')}`, 'Ocp-Apim-Subscription-Key': c.key },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`MTN MoMo token (${product}) failed: ${res.status} ${(await res.text()).slice(0, 200)}`);
  const j = await res.json();
  tokens.set(product, { token: j.access_token, expires: Date.now() + Number(j.expires_in ?? 3600) * 1000 });
  return j.access_token;
}

async function call(product, method, path, { referenceId, body } = {}) {
  const c = creds(product);
  const headers = { Authorization: `Bearer ${await token(product)}`, 'X-Target-Environment': target(), 'Ocp-Apim-Subscription-Key': c.key };
  if (referenceId) headers['X-Reference-Id'] = referenceId;
  if (body) headers['Content-Type'] = 'application/json';
  // Our reference rides in the callback URL: MTN's callback body doesn't necessarily carry it.
  if (body && env.MOMO_CALLBACK_URL) headers['X-Callback-Url'] = `${env.MOMO_CALLBACK_URL}${env.MOMO_CALLBACK_URL.includes('?') ? '&' : '?'}referenceId=${referenceId}`;
  const res = await fetch(`${base()}/${product}${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(30_000) });
  const text = await res.text();
  if (!res.ok) throw new Error(`MTN MoMo ${method} ${path}: ${res.status} ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : {};
}

const amountStr = (minor) => (minor / 100).toFixed(2);

/** Ask the customer to approve a payment on their phone. */
export async function requestToPay(referenceId, { amount, phone, externalId, payerMessage, payeeNote }) {
  if (env.MOMO_MODE === 'mock') return {};
  return call('collection', 'POST', '/v1_0/requesttopay', { referenceId, body: { amount: amountStr(amount), currency: momoCurrency(), externalId, payer: { partyIdType: 'MSISDN', partyId: phone }, payerMessage, payeeNote } });
}

/** Send money to a customer's wallet. */
export async function transfer(referenceId, { amount, phone, externalId, payerMessage, payeeNote }) {
  if (env.MOMO_MODE === 'mock') return {};
  return call('disbursement', 'POST', '/v1_0/transfer', { referenceId, body: { amount: amountStr(amount), currency: momoCurrency(), externalId, payee: { partyIdType: 'MSISDN', partyId: phone }, payerMessage, payeeNote } });
}

/** { status: PENDING | SUCCESSFUL | FAILED, reason, financialTransactionId } */
export async function status(kind, referenceId, phone) {
  if (env.MOMO_MODE === 'mock') return phone.endsWith('0') ? { status: 'FAILED', reason: 'PAYER_LIMIT_REACHED (mock)' } : { status: 'SUCCESSFUL', financialTransactionId: `MOCK${referenceId.slice(0, 8)}` };
  const j = kind === 'COLLECTION' ? await call('collection', 'GET', `/v1_0/requesttopay/${referenceId}`) : await call('disbursement', 'GET', `/v1_0/transfer/${referenceId}`);
  const reason = typeof j.reason === 'string' ? j.reason : j.reason?.code ?? j.reason?.message ?? null;
  return { status: j.status, reason, financialTransactionId: j.financialTransactionId ?? null };
}
