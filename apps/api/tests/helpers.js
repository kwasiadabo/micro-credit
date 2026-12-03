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

/** Tiny client bound to a token: as(token).get(url) / .post(url, body) */
export const as = (token) => ({
  token: `Bearer ${token}`,
  get: (url) => api().get(`/api/v1${url}`).set('Authorization', `Bearer ${token}`),
  post: (url, body = {}) => api().post(`/api/v1${url}`).set('Authorization', `Bearer ${token}`).send(body),
  put: (url, body = {}) => api().put(`/api/v1${url}`).set('Authorization', `Bearer ${token}`).send(body),
});
