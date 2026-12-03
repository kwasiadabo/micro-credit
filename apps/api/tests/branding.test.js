/** Company logo upload and branding endpoints. */
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sequelize } from '../src/models/index.js';
import { api, as, login } from './helpers.js';

const PNG = fs.readFileSync(fileURLToPath(new URL('../assets/ftg-emblem.png', import.meta.url)));
const JPG = fs.readFileSync(fileURLToPath(new URL('../assets/ftg-logo.jpg', import.meta.url)));
let admin;
const uploadAs = (who, buf, name, type) => api().post('/api/v1/branding/logo').set('Authorization', who.token).attach('file', buf, { filename: name, contentType: type });

beforeAll(async () => {
  admin = as(await login('admin@microcredit.local', 'Admin@12345'));
});

describe('company branding', () => {
  it('serves name and logo publicly (the sign-in page needs them) but nothing else', async () => {
    const b = await api().get('/api/v1/branding');
    expect(b.status).toBe(200);
    expect(b.body.data).toEqual({ companyName: expect.any(String), tagline: expect.any(String), hasCustomLogo: false, logoVersion: expect.any(Number) });
    const logo = await api().get('/api/v1/branding/logo');
    expect(logo.status).toBe(200);
    expect(logo.headers['content-type']).toMatch(/image\/png/);
    expect(logo.headers['cache-control']).toMatch(/max-age/);
  });

  it('only administrators can change branding', async () => {
    expect((await api().post('/api/v1/branding/logo').attach('file', PNG, 'logo.png')).status).toBe(401);
    expect((await api().put('/api/v1/branding').send({ companyName: 'Hacked' })).status).toBe(401);
    const r = await admin.post('/branches', { code: 'BR1', name: 'Brand branch' });
    await admin.post('/users', { mustChangePassword: false, name: 'Brand Manager', email: 'brand.mgr@test.local', role: 'BRANCH_MANAGER', branchId: r.body.data.id, password: 'Brand-pass-2026' });
    const mgr = as(await login('brand.mgr@test.local', 'Brand-pass-2026'));
    expect((await uploadAs(mgr, PNG, 'logo.png', 'image/png')).status).toBe(403);
    expect((await mgr.put('/branding', { companyName: 'Hacked' })).status).toBe(403);
    expect((await api().delete('/api/v1/branding/logo').set('Authorization', mgr.token)).status).toBe(403);
  });

  it('accepts PNG/JPEG by content, rejects disguised or other files', async () => {
    expect((await uploadAs(admin, Buffer.from('<svg onload=alert(1)>'), 'logo.png', 'image/png')).status).toBe(400);
    expect((await uploadAs(admin, Buffer.from('%PDF-1.4 fake'), 'logo.jpg', 'image/jpeg')).status).toBe(400);
    const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8 ')]);
    expect((await uploadAs(admin, webp, 'logo.webp', 'image/webp')).status).toBe(400); // PDFs can't embed WebP
    expect((await uploadAs(admin, Buffer.alloc(3 * 1024 * 1024, 1), 'big.png', 'image/png')).status).toBeGreaterThanOrEqual(400);
  });

  it('an uploaded logo is used by the app and on PDFs, and can be removed', async () => {
    const up = await uploadAs(admin, JPG, 'company.jpg', 'image/jpeg');
    expect(up.status, JSON.stringify(up.body)).toBe(200);
    expect(up.body.data.hasCustomLogo).toBe(true);
    const logo = await api().get(`/api/v1/branding/logo?v=${up.body.data.logoVersion}`);
    expect(logo.headers['content-type']).toMatch(/image\/jpeg/);
    expect(Buffer.compare(logo.body, JPG)).toBe(0);
    expect(logo.headers['content-security-policy']).toMatch(/sandbox/);

    // Replacing removes the old file; PDFs render with the custom logo.
    const up2 = await uploadAs(admin, PNG, 'company.png', 'image/png');
    expect(up2.body.data.logoVersion).toBeGreaterThanOrEqual(up.body.data.logoVersion);
    const pdf = await admin.get('/reports/portfolio?format=pdf');
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toMatch(/pdf/);

    const saved = await admin.put('/branding', { companyName: 'FTG Test Branch Co.', phone: '0302 000 000' });
    expect(saved.status).toBe(200);
    expect((await api().get('/api/v1/branding')).body.data.companyName).toBe('FTG Test Branch Co.');

    const del = await api().delete('/api/v1/branding/logo').set('Authorization', admin.token);
    expect(del.status).toBe(200);
    expect(del.body.data.hasCustomLogo).toBe(false);
    expect((await api().get('/api/v1/branding/logo')).headers['content-type']).toMatch(/image\/png/);
    await admin.put('/branding', { companyName: 'First Time Grade Consult Ltd.' });
  });
});

afterAll(async () => sequelize.close());
