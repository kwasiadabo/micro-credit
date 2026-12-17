import request from 'supertest';
import { createApp } from '../src/app.js';

export const app = createApp();
/** Requests carry a recent device location by default (field roles must send one); `bare()` sends none. */
export const LOCATION = '5.603717,-0.186964,20,0';
export const api = () => request.agent(app).set('X-Client-Location', LOCATION);
export const bare = () => request(app);

export async function login(email, password) {
  const res = await api().post('/api/v1/auth/login').send({ email, password });
  if (res.status !== 200) throw new Error(`login failed for ${email}: ${JSON.stringify(res.body)}`);
  return res.body.data.token;
}

/**
 * Accounts are for employees (all but administrators): a test making a staff account through as().post('/users')
 * gets an employee record for it first, as the app requires, unless it names an employee or is an administrator.
 */
async function withEmployee(token, body) {
  if (body.role === 'ADMIN' || body.employeeId !== undefined) return body;
  const [firstName, ...rest] = String(body.name || 'Test Staff').split(' ');
  const e = await api().post('/api/v1/finance/employees').set('Authorization', `Bearer ${token}`)
    .send({ firstName, lastName: rest.join(' ') || 'Staff', branchId: body.branchId ?? null, email: body.email, phone: body.phone, basicSalary: '0' });
  return e.status === 201 ? { ...body, employeeId: e.body.data.id } : body;
}

/** Tiny client bound to a token: as(token).get(url) / .post(url, body) */
export const as = (token) => ({
  token: `Bearer ${token}`,
  get: (url) => api().get(`/api/v1${url}`).set('Authorization', `Bearer ${token}`),
  post: (url, body = {}) => (url === '/users'
    ? withEmployee(token, body).then((b) => api().post(`/api/v1${url}`).set('Authorization', `Bearer ${token}`).send(b))
    : api().post(`/api/v1${url}`).set('Authorization', `Bearer ${token}`).send(body)),
  put: (url, body = {}) => api().put(`/api/v1${url}`).set('Authorization', `Bearer ${token}`).send(body),
  delete: (url) => api().delete(`/api/v1${url}`).set('Authorization', `Bearer ${token}`),
});
