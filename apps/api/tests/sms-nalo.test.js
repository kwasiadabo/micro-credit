/** Nalo Solutions SMS: the request it gets and how its status codes are read (fetch is simulated). */
import { expect, it, vi } from 'vitest';
import env from '../src/config/env.js';
import { dispatch } from '../src/modules/sms/sms.service.js';
import { SmsMessage } from '../src/models/index.js';

it('sends through Nalo (GET, with delivery reports) and reads its replies', async () => {
  const saved = { SMS_PROVIDER: env.SMS_PROVIDER, NALO_AUTH_KEY: env.NALO_AUTH_KEY, SMS_SENDER_ID: env.SMS_SENDER_ID, NALO_API: env.NALO_API, SMS_DELIVERY_URL: env.SMS_DELIVERY_URL };
  Object.assign(env, { SMS_PROVIDER: 'nalo', NALO_AUTH_KEY: 'k(ey)#1', SMS_SENDER_ID: 'FTG', NALO_API: 'get', SMS_DELIVERY_URL: 'https://loans.example.com' }); // independent of the local .env
  const calls = [];
  const reply = ['1701|0241234567|api.0000011.20261205.0000001', '1707:Invalid Source(Sender)'];
  vi.stubGlobal('fetch', vi.fn(async (url, init) => { calls.push({ url: String(url), method: init?.method ?? 'GET', body: init?.body }); return new Response(reply.shift() ?? '{"status":"1701","job_id":"api.json.1"}', { status: 200 }); }));
  const logger = (await import('../src/lib/logger.js')).default;
  const logged = [];
  const spies = ['info', 'warn'].map((lvl) => vi.spyOn(logger, lvl).mockImplementation((o, msg) => logged.push({ lvl, msg, ...o })));
  try {
    const ok = await SmsMessage.create({ phone: '233241234567', event: 'CUSTOM', body: 'Hello & bye', status: 'QUEUED' });
    const bad = await SmsMessage.create({ phone: '233241234568', event: 'CUSTOM', body: 'Hi', status: 'QUEUED' });
    await dispatch();
    // Stored as 233…, sent to Nalo in the local form it delivers (0…), on the documented GET address.
    const u = new URL(calls[0].url);
    expect(`${u.origin}${u.pathname}`).toBe('https://sms.nalosolutions.com/smsbackend/clientapi/Resl_Nalo/send-message/');
    expect(calls[0].method).toBe('GET');
    expect(Object.fromEntries(u.searchParams)).toEqual({ key: 'k(ey)#1', type: '0', destination: '0241234567', dlr: '1', source: 'FTG', message: 'Hello & bye', callback_url: expect.stringMatching(/^https:\/\/loans\.example\.com\/api\/v1\/sms\/delivery\/[0-9a-f]{32}$/) });
    expect((await ok.reload()).toJSON()).toMatchObject({ status: 'SENT', provider: 'nalo', providerRef: 'api.0000011.20261205.0000001' });
    expect((await bad.reload()).error).toBe('Nalo 1707: sender ID not approved');
    // Every call is logged: reply code and job id, masked number, never the key or the text.
    expect(logged.find((l) => l.msg === 'Nalo accepted SMS')).toMatchObject({ lvl: 'info', api: 'get', to: '0241***567', http: 200, code: '1701', jobId: 'api.0000011.20261205.0000001', sender: 'FTG', deliveryReports: true });
    expect(logged.find((l) => l.msg === 'Nalo refused SMS')).toMatchObject({ lvl: 'warn', code: '1707', reply: '1707:Invalid Source(Sender)' });
    expect(logged.find((l) => l.msg === 'SMS dispatch')).toMatchObject({ sent: 1, failed: 1 });
    expect(JSON.stringify(logged)).not.toMatch(/k\(ey\)#1|Hello & bye/);

    // NALO_API=json: the JSON call, as before.
    env.NALO_API = 'json';
    const viaJson = await SmsMessage.create({ phone: '233241234569', event: 'CUSTOM', body: 'Yo', status: 'QUEUED' });
    await dispatch();
    const post = calls.find((c) => c.method === 'POST' && JSON.parse(c.body).msisdn === '0241234569');
    expect(post.url).toBe('https://sms.nalosolutions.com/smsbackend/Resl_Nalo/send-message/');
    expect(JSON.parse(post.body)).toMatchObject({ key: 'k(ey)#1', msisdn: '0241234569', message: 'Yo', sender_id: 'FTG', dlr: 1 });
    expect((await viaJson.reload()).providerRef).toBe('api.json.1');
  } finally {
    spies.forEach((sp) => sp.mockRestore());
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

it('the SMS check sends one text and reports the reply, the set-up and what went wrong', async () => {
  const { testSms } = await import('../src/modules/sms/sms.service.js');
  const saved = { SMS_PROVIDER: env.SMS_PROVIDER, NALO_AUTH_KEY: env.NALO_AUTH_KEY, SMS_SENDER_ID: env.SMS_SENDER_ID };
  Object.assign(env, { SMS_PROVIDER: 'nalo', NALO_AUTH_KEY: 'secret-key', SMS_SENDER_ID: 'FTG' });
  const replies = [
    () => new Response(JSON.stringify({ status: '1701', job_id: 'api.1' }), { status: 200 }),
    () => new Response(JSON.stringify({ status: '1025' }), { status: 200 }),
    () => { throw new TypeError('fetch failed', { cause: { code: 'ENOTFOUND' } }); },
  ];
  vi.stubGlobal('fetch', vi.fn(async () => replies.shift()()));
  try {
    await SmsMessage.create({ phone: '233241234569', event: 'CUSTOM', body: 'x', status: 'FAILED', attempts: 3, error: 'Nalo 1709: user validation failed' });
    const ok = await testSms('024 123 4567', 'Test');
    expect(ok).toMatchObject({ accepted: true, numberSentAs: '0241234567', error: null, setup: { provider: 'nalo', senderId: 'FTG', numberFormat: 'local', credentials: 'auth key' } });
    expect(ok.reply).toContain('1701');
    expect(JSON.stringify(ok)).not.toContain('secret-key'); // the key itself is never shown
    expect(ok.recentProblems[0].error).toBe('Nalo 1709: user validation failed');
    expect(ok.lastWeek.FAILED).toBeGreaterThan(0);

    expect(await testSms('0241234567', 'Test')).toMatchObject({ accepted: false, error: 'Nalo 1025: insufficient credit' });
    const logger = (await import('../src/lib/logger.js')).default;
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {});
    expect((await testSms('0241234567', 'Test')).error).toBe('fetch failed — ENOTFOUND');
    expect(warn).toHaveBeenCalledWith(expect.objectContaining({ error: 'fetch failed', cause: 'ENOTFOUND', host: 'sms.nalosolutions.com' }), 'Nalo could not be reached');
    warn.mockRestore();
    expect((await testSms('12', 'Test')).error).toMatch(/valid Ghana mobile number/);
    env.SMS_PROVIDER = 'log';
    expect((await testSms('0241234567', 'Test')).error).toMatch(/SMS_PROVIDER is "log"/);
  } finally {
    vi.unstubAllGlobals();
    Object.assign(env, saved);
  }
});
