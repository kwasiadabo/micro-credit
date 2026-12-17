/**
 * Audit log: before and after values on edits, the hash chain that shows tampering, and the export.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { as, login } from './helpers.js';
import { sequelize, AuditLog } from '../src/models/index.js';
import { sealAuditLog } from '../src/lib/audit-chain.js';
import { today } from '../src/lib/time.js';

let admin, branchId;

beforeAll(async () => {
  admin = as(await login('admin@microcredit.local', 'Admin@12345'));
  branchId = (await admin.post('/branches', { code: 'AUD', name: 'Audit Branch' })).body.data.id;
});

describe('audit log', () => {
  it('an edit records each changed field\'s old and new value', async () => {
    expect((await admin.put(`/branches/${branchId}`, { name: 'Audit Branch East', code: 'AUD' })).status).toBe(200);
    const e = await AuditLog.findOne({ where: { action: 'branch.update', entityId: String(branchId) }, order: [['id', 'DESC']] });
    expect(e.details.changes).toEqual({ name: { from: 'Audit Branch', to: 'Audit Branch East' } });
  });

  it('the hash chain shows an entry changed after it was sealed', async () => {
    const ok = (await admin.get('/audit/verify')).body.data;
    expect(ok).toMatchObject({ ok: true, unsealed: expect.any(Number) });
    expect(ok.entries).toBeGreaterThan(0);

    const e = await AuditLog.findOne({ where: { action: 'branch.update', entityId: String(branchId) }, order: [['id', 'DESC']], raw: true });
    expect(e.chainNo).toBeGreaterThan(0);
    const original = e.details;
    try {
      await sequelize.query('UPDATE [AuditLogs] SET details = :d WHERE id = :id', { replacements: { d: original.replace('Audit Branch East', 'Someone Else'), id: e.id } });
      const bad = (await admin.get('/audit/verify')).body.data;
      expect(bad.ok).toBe(false);
      expect(bad.brokenAt).toMatchObject({ id: e.id, chainNo: e.chainNo });
      expect(bad.problem).toMatch(/changed after it was sealed/);
    } finally {
      await sequelize.query('UPDATE [AuditLogs] SET details = :d WHERE id = :id', { replacements: { d: original, id: e.id } });
    }
    await sealAuditLog();
    expect((await admin.get('/audit/verify')).body.data.ok).toBe(true);
  });

  it('exports a period as CSV and Excel with chain numbers', async () => {
    const csv = await admin.get(`/audit/export?from=${today()}&to=${today()}&entityType=Branch`);
    expect(csv.status).toBe(200);
    expect(csv.headers['content-type']).toMatch(/csv/);
    expect(csv.text).toMatch(/Chain no\.,Hash/);
    expect(csv.text).toMatch(/branch\.update/);
    const xlsx = await admin.get(`/audit/export?from=${today()}&to=${today()}&format=xlsx`);
    expect(xlsx.status).toBe(200);
    expect((await admin.get('/audit/export')).status).toBe(422);
  });
});
