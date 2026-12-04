/** Nalo Solutions SMS: the request it gets and how its status codes are read (fetch is simulated). */
import { expect, it, vi } from 'vitest';
import env from '../src/config/env.js';
import { dispatch } from '../src/modules/sms/sms.service.js';
import { SmsMessage } from '../src/models/index.js';

it('sends through Nalo and reads its status codes', async () => {
  const saved = { SMS_PROVIDER: env.SMS_PROVIDER, NALO_AUTH_KEY: env.NALO_AUTH_KEY, SMS_SENDER_ID: env.SMS_SENDER_ID };
  Object.assign(env, { SMS_PROVIDER: 'nalo', NALO_AUTH_KEY: 'k(ey)#1', SMS_SENDER_ID: 'FTG' }); // independent of the local .env
  const calls = [];
  const reply = [{ status: '1701', job_id: 'api.0000011.20261205.0000001', msisdn: '233241234567' }, { status: '1707' }];
  vi.stubGlobal('fetch', vi.fn(async (url, init) => { calls.push({ url, body: JSON.parse(init.body) }); return new Response(JSON.stringify(reply.shift()), { status: 200 }); }));
  try {
    const ok = await SmsMessage.create({ phone: '233241234567', event: 'CUSTOM', body: 'Hello', status: 'QUEUED' });
    const bad = await SmsMessage.create({ phone: '233241234568', event: 'CUSTOM', body: 'Hi', status: 'QUEUED' });
    await dispatch();
    // Stored as 233…, sent to Nalo in the local form it delivers (0…).
    expect(calls[0]).toEqual({ url: 'https://sms.nalosolutions.com/smsbackend/Resl_Nalo/send-message/', body: { key: 'k(ey)#1', msisdn: '0241234567', message: 'Hello', sender_id: 'FTG' } });
    expect((await ok.reload()).toJSON()).toMatchObject({ status: 'SENT', provider: 'nalo', providerRef: 'api.0000011.20261205.0000001' });
    expect((await bad.reload()).error).toBe('Nalo 1707: sender ID not approved');
  } finally {
    vi.unstubAllGlobals();
    Object.assign(env, saved);
  }
});

it('the Nalo number format can be switched back to international', async () => {
  const { naloNumber } = await import('../src/modules/sms/sms.service.js');
  expect(naloNumber('233241234567', 'local')).toBe('0241234567');
  expect(naloNumber('233241234567', 'international')).toBe('233241234567');
  expect(naloNumber('0241234567', 'local')).toBe('0241234567');
});
