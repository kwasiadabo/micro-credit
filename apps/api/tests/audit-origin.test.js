/** Audit log: device and location of each action. */
import { describe, expect, it } from 'vitest';
import { describeDevice, parseLocation } from '../src/lib/device.js';
import { api, as, bare, login } from './helpers.js';

const ANDROID_CHROME = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const WINDOWS_EDGE = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0';
const TABLET = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

describe('device and location', () => {
  it('describes the device from the browser, using the phone model and real Android version when sent', () => {
    expect(describeDevice(ANDROID_CHROME, 'SM-A515F|Android|13.0.0')).toBe('Phone · SM-A515F · Android 13 · Chrome 131');
    expect(describeDevice(ANDROID_CHROME)).toBe('Phone · Android 10 · Chrome 131');
    expect(describeDevice(IPHONE)).toBe('Phone · iOS 17.5 · Safari 17');
    expect(describeDevice(WINDOWS_EDGE, '|Windows|15.0.0')).toBe('Computer · Windows 11 · Edge 131');
    expect(describeDevice(TABLET, 'SM-X200|Android|14.0.0')).toBe('Tablet · SM-X200 · Android 14 · Chrome 131');
    expect(describeDevice(ANDROID_CHROME, '<script>|Android|13')).toBe('Phone · script · Android 13 · Chrome 131');
    expect(describeDevice('', '')).toBeNull();
  });

  it('accepts only a real position', () => {
    expect(parseLocation('5.603717,-0.186964,25')).toEqual({ latitude: 5.603717, longitude: -0.186964, accuracy: 25, ageSeconds: null });
    expect(parseLocation('5.6,-0.18')).toEqual({ latitude: 5.6, longitude: -0.18, accuracy: null, ageSeconds: null });
    for (const bad of ['', '91,0,1', '0,181,1', 'abc', "5.6,-0.1; DROP TABLE x"]) expect(parseLocation(bad)).toBeNull();
  });

  it('every audited action records the device and, when shared, the location', async () => {
    const token = await login('admin@microcredit.local', 'Admin@12345');
    const r = await api().post('/api/v1/branches').set('Authorization', `Bearer ${token}`)
      .set('User-Agent', ANDROID_CHROME).set('X-Client-Device', 'SM-A515F|Android|13.0.0').set('X-Client-Location', '5.603717,-0.186964,25')
      .send({ code: `AU${Date.now().toString(36).slice(-4).toUpperCase()}`, name: 'Audit Origin Branch' });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const log = (await as(token).get(`/audit?entityType=Branch&entityId=${r.body.data.id}`)).body.data[0];
    expect(log).toMatchObject({ device: 'Phone · SM-A515F · Android 13 · Chrome 131', userAgent: ANDROID_CHROME, locationAccuracy: 25 });
    expect(Number(log.latitude)).toBeCloseTo(5.603717, 6);
    expect(Number(log.longitude)).toBeCloseTo(-0.186964, 6);

    const r2 = await bare().post('/api/v1/branches').set('Authorization', `Bearer ${token}`).set('User-Agent', IPHONE)
      .send({ code: `AV${Date.now().toString(36).slice(-4).toUpperCase()}`, name: 'No Location Branch' });
    const log2 = (await as(token).get(`/audit?entityType=Branch&entityId=${r2.body.data.id}`)).body.data[0];
    expect(log2).toMatchObject({ device: 'Phone · iOS 17.5 · Safari 17', latitude: null, longitude: null });
  });
});

describe('location required for field staff', () => {
  it('a field role cannot make changes without a recent position; reading still works; the switch is per role', async () => {
    const admin = as(await login('admin@microcredit.local', 'Admin@12345'));
    const stamp = Date.now().toString(36).slice(-5).toUpperCase();
    const branchId = (await admin.post('/branches', { code: `LR${stamp}`.slice(0, 10), name: 'Location Branch' })).body.data.id;
    const email = `lr.officer${stamp}@test.local`.toLowerCase();
    expect((await admin.post('/users', { mustChangePassword: false, name: 'Lara Field', email, role: 'LOAN_OFFICER', branchId, password: 'Field-pass-2026!' })).status).toBe(201);
    const token = await login(email, 'Field-pass-2026!'); // signing in never needs a location
    const me = (await as(token).get('/auth/me')).body.data;
    expect(me.requireLocation).toBe(true);

    const body = { branchId, firstName: 'Located', lastName: 'Customer', gender: 'FEMALE', phone: `0277${String(Math.floor(100000 + Math.random() * 899999))}`, occupation: 'Trader' };
    const post = (loc) => { const r = bare().post('/api/v1/customers').set('Authorization', `Bearer ${token}`); return (loc ? r.set('X-Client-Location', loc) : r).send(body); };
    const none = await post(null);
    expect(none.status).toBe(428);
    expect(none.body.error.code).toBe('LOCATION_REQUIRED');
    expect((await post('5.603717,-0.186964,20,2000')).status).toBe(428); // over 15 minutes old
    expect((await post('5.603717,-0.186964,20')).status).toBe(428); // age unknown
    expect((await bare().get('/api/v1/customers').set('Authorization', `Bearer ${token}`)).status).toBe(200);
    const okRes = await post('5.603717,-0.186964,20,30');
    expect(okRes.status, JSON.stringify(okRes.body)).toBe(201);

    // Roles without the switch are not asked; switching it off frees the officer.
    expect((await bare().post('/api/v1/branches').set('Authorization', admin.token).send({ code: `LS${stamp}`.slice(0, 10), name: 'No GPS needed' })).status).toBe(201);
    const roles = (await admin.get('/roles')).body.data;
    const lo = roles.find((r) => r.code === 'LOAN_OFFICER');
    expect(lo.requireLocation).toBe(true);
    expect((await admin.put(`/roles/${lo.id}`, { requireLocation: false })).status).toBe(200);
    try {
      const freed = await bare().post('/api/v1/customers').set('Authorization', `Bearer ${token}`).send({ ...body, firstName: 'Unlocated', phone: `0277${String(Math.floor(100000 + Math.random() * 899999))}` });
      expect(freed.status, JSON.stringify(freed.body)).toBe(201);
    } finally {
      expect((await admin.put(`/roles/${lo.id}`, { requireLocation: true })).status).toBe(200);
    }
  });
});
