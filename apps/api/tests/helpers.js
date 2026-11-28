import request from 'supertest';
import { createApp } from '../src/app.js';

export const app = createApp();
export const api = () => request(app);

export async function login(email, password) {
  const res = await api().post('/api/v1/auth/login').send({ email, password });
  if (res.status !== 200) throw new Error(`login failed for ${email}: ${JSON.stringify(res.body)}`);
  return res.body.data.token;
}

/** Tiny client bound to a token: as(token).get(url) / .post(url, body) */
export const as = (token) => ({
  token: `Bearer ${token}`,
  get: (url) => api().get(`/api/v1${url}`).set('Authorization', `Bearer ${token}`),
  post: (url, body = {}) => api().post(`/api/v1${url}`).set('Authorization', `Bearer ${token}`).send(body),
  put: (url, body = {}) => api().put(`/api/v1${url}`).set('Authorization', `Bearer ${token}`).send(body),
});
