/**
 * Paystack, Variable-X's account: how companies pay the software vendor.
 *
 * A payment is started on the server (initialize: amount in pesewas, GHS) and the company pays on Paystack's checkout.
 * Nothing is taken on trust from the browser or the webhook: a payment counts only when Paystack's verify call says it
 * succeeded, in cedis, for the amount asked (vendor.service.js settles it).
 *
 * Paystack's charge comes out of what is paid, so it is added on top: the company pays bill ÷ (1 − rate), and
 * Variable-X receives the whole bill.
 */
import crypto from 'node:crypto';
import env from '../../config/env.js';
import { AppError } from '../../lib/errors.js';

const API = 'https://api.paystack.co';

/** Paying through Paystack is set up (a secret key and the charge rate). */
export const paystackOn = () => !!env.PAYSTACK_SECRET_KEY && env.PAYSTACK_CHARGE_PCT != null;

/** What the company pays for a bill of `bill` pesewas, so that the vendor receives the whole bill after Paystack's charge. */
export function withCharge(bill, pct = env.PAYSTACK_CHARGE_PCT ?? 0) {
  if (!bill || !pct) return { amount: bill, charge: 0 };
  const amount = Math.ceil(bill / (1 - pct / 100));
  return { amount, charge: amount - bill };
}

async function call(method, path, body) {
  let res;
  try {
    res = await fetch(`${API}${path}`, {
      method,
      headers: { Authorization: `Bearer ${env.PAYSTACK_SECRET_KEY}`, ...(body && { 'Content-Type': 'application/json' }) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(20_000),
    });
  } catch (err) {
    throw new AppError(502, 'PAYSTACK_UNREACHABLE', `Paystack could not be reached: ${err.cause?.code ?? err.message}. Try again in a moment.`);
  }
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.status) throw new AppError(502, 'PAYSTACK_ERROR', `Paystack: ${json?.message ?? `HTTP ${res.status}`}`);
  return json.data;
}

const live = {
  /** Start a payment: Paystack's checkout address for it. */
  initialize: ({ reference, amount, email, callbackUrl, metadata }) => call('POST', '/transaction/initialize', {
    reference, amount: String(amount), email, currency: 'GHS', callback_url: callbackUrl, metadata: JSON.stringify(metadata ?? {}),
  }),
  /** Where a payment stands (status, amount, currency, fees, channel, paid_at). */
  verify: (reference) => call('GET', `/transaction/verify/${encodeURIComponent(reference)}`),
};

let client = live;
export const paystack = () => client;
/** Tests: talk to a stand-in instead of Paystack (null puts the real one back). */
export const usePaystack = (fake) => { client = fake ?? live; };

/** A webhook really from Paystack: x-paystack-signature is the HMAC SHA512 of the raw body with the secret key. */
export function signatureOk(rawBody, header) {
  if (!env.PAYSTACK_SECRET_KEY || !rawBody || typeof header !== 'string' || !/^[0-9a-f]{128}$/.test(header)) return false;
  const hash = crypto.createHmac('sha512', env.PAYSTACK_SECRET_KEY).update(rawBody).digest();
  return crypto.timingSafeEqual(hash, Buffer.from(header, 'hex'));
}
