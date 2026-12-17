/**
 * The extra built-in roles (IT administrator apart from the business; compliance, risk, collections, reporting,
 * managing director), the printable role-permission matrix, and the OpenAPI description built from the routes.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { api, as, login } from './helpers.js';

const PASS = 'Roles-pass-2026';
let admin, branchId;
const mk = async (name, email, role) => {
  const r = await admin.post('/users', { mustChangePassword: false, name, email, role, branchId, password: PASS });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return as(await login(email, PASS));
};

beforeAll(async () => {
  admin = as(await login('admin@microcredit.local', 'Admin@12345'));
  branchId = (await admin.post('/branches', { code: 'RMX', name: 'Roles Branch' })).body.data.id;
});

describe('built-in roles', () => {
  it('the IT administrator runs the system but has no business powers', async () => {
    const it_ = await mk('Rmx IT', 'rmx.it@test.local', 'IT_ADMIN');
    expect((await it_.get('/users')).status).toBe(200);
    expect((await it_.get('/backups')).status).toBe(200);
    expect((await it_.get('/customers')).status).toBe(403);
    expect((await it_.get('/reports')).status).toBe(403);
    expect((await it_.put('/ops/settings', { sms: { quietHours: { enabled: false, from: '20:00', to: '07:00' } } })).status).toBe(403);
  });

  it('the compliance officer works compliance; the collections officer only their branch\'s collections', async () => {
    const co = await mk('Rmx Compliance', 'rmx.co@test.local', 'COMPLIANCE_OFFICER');
    expect((await co.get('/compliance/suspicious')).status).toBe(200);
    expect((await co.get('/reports/aml-activity')).status).toBe(200);
    expect((await co.post('/loans', {})).status).toBe(403);
    const col = await mk('Rmx Collections', 'rmx.col@test.local', 'COLLECTIONS_OFFICER');
    expect((await col.get('/arrears')).status).toBe(200);
    expect((await col.get('/compliance/suspicious')).status).toBe(403);
  });

  it('prints the role-permission matrix', async () => {
    const m = (await admin.get('/reports/role-permission-matrix')).body.data;
    expect(m.columns.map((c) => c.label)).toEqual(expect.arrayContaining(['IT administrator', 'Compliance officer', 'Managing director']));
    const row = m.rows.find((r) => r.permission === 'Approve or reject loans');
    const col = (label) => m.columns.find((c) => c.label === label).key;
    expect(row[col('Managing director')]).toBe('Yes');
    expect(row[col('IT administrator')]).toBe('');
    expect((await admin.get('/reports/role-permission-matrix?format=pdf')).headers['content-type']).toMatch(/pdf/);
  });
});

describe('API description', () => {
  it('is built from the routes, with inputs and permissions; signed-in users only', async () => {
    expect((await api().get('/api/v1/openapi.json')).status).toBe(401);
    const doc = (await admin.get('/openapi.json')).body;
    expect(doc.openapi).toBe('3.1.0');
    expect(doc['x-route-count']).toBeGreaterThan(200);
    const loans = doc.paths['/api/v1/loans'].post;
    expect(loans.requestBody.content['application/json'].schema.properties).toHaveProperty('principal');
    expect(loans['x-permissions']).toContain('loans.apply');
    expect(doc.paths['/api/v1/loans/{id}/approve'].post.parameters[0]).toMatchObject({ name: 'id', in: 'path' });
    expect(doc.paths['/api/v1/backups'].get['x-permissions']).toContain('backups.manage'); // from router.use(...)
    expect(doc.paths['/api/v1/auth/login'].post.security).toBeUndefined();
  });
});
