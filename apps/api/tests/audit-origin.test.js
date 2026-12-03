/** Audit log: device and location of each action. */
import { describe, expect, it } from 'vitest';
import { describeDevice, parseLocation } from '../src/lib/device.js';
import { api, as, login } from './helpers.js';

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
    expect(parseLocation('5.603717,-0.186964,25')).toEqual({ latitude: 5.603717, longitude: -0.186964, accuracy: 25 });
    expect(parseLocation('5.6,-0.18')).toEqual({ latitude: 5.6, longitude: -0.18, accuracy: null });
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

    const r2 = await api().post('/api/v1/branches').set('Authorization', `Bearer ${token}`).set('User-Agent', IPHONE)
      .send({ code: `AV${Date.now().toString(36).slice(-4).toUpperCase()}`, name: 'No Location Branch' });
    const log2 = (await as(token).get(`/audit?entityType=Branch&entityId=${r2.body.data.id}`)).body.data[0];
    expect(log2).toMatchObject({ device: 'Phone · iOS 17.5 · Safari 17', latitude: null, longitude: null });
  });
});
