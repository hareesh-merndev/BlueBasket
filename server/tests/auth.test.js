import { afterAll, beforeAll, expect, test } from 'vitest';
import User from '../models/User.js';
import Session from '../models/Session.js';
import AuditLog from '../models/AuditLog.js';
import { testOutbox } from '../services/mailService.js';
import { totp, totpStep } from '../utils/crypto.js';
import { client, customer, PASSWORD, staff, startDb, stopDb } from './helpers.js';

beforeAll(startDb);
afterAll(stopDb);
const tokenFrom = (to, subject) => testOutbox.findLast((m) => m.to === to && m.subject.includes(subject)).text.match(/token=([\w-]+)/)[1];

test('registers, hashes the password, verifies email and signs out', async () => {
  const c = client();
  const r = await c.post('/auth/register', { name: 'New User', email: 'New@Test.dev', password: PASSWORD });
  expect(r.status).toBe(201);
  expect(JSON.stringify(r.body)).not.toMatch(/passwordHash/);
  expect(r.headers['set-cookie'].every((x) => /HttpOnly/i.test(x) && /SameSite=Lax/i.test(x))).toBe(true);
  expect((await User.findOne({ email: 'new@test.dev' }).select('+passwordHash')).passwordHash).toMatch(/^\$2/);
  await new Promise((res) => { setTimeout(res, 100); });
  const token = tokenFrom('new@test.dev', 'Confirm');
  expect((await c.post('/auth/verify-email', { token })).status).toBe(200);
  expect((await c.post('/auth/verify-email', { token })).status).toBe(400); // works once
  expect((await c.get('/auth/me')).body.data.emailVerified).toBe(true);
  await c.post('/auth/logout', {});
  expect((await c.get('/addresses')).status).toBe(401);
  expect((await client().post('/auth/register', { name: 'New User', email: 'new@test.dev', password: PASSWORD })).status).toBe(409);
});

test('rejects weak passwords, operator injection and missing CSRF header', async () => {
  const c = client();
  expect((await c.post('/auth/register', { name: 'Ab', email: 'x@test.dev', password: 'short' })).body.code).toBe('VALIDATION');
  expect((await c.post('/auth/login', { email: { $gt: '' }, password: 'x' })).status).toBe(400);
  expect((await c.agent.post('/api/auth/login').send({ email: 'a@b.co', password: 'x' })).body.code).toBe('CSRF');
  expect((await c.post('/auth/login', { email: 'a@b.co', password: 'x' }).set('Origin', 'https://evil.example')).body.code).toBe('CSRF');
});

test('locks an account after five failed attempts and logs them', async () => {
  const c = await customer();
  const o = client();
  for (let i = 0; i < 5; i++) expect((await o.post('/auth/login', { email: c.user.email, password: 'wrong-pass1' })).status).toBe(401);
  expect((await o.post('/auth/login', { email: c.user.email, password: PASSWORD })).body.code).toBe('LOCKED');
  expect(await AuditLog.countDocuments({ email: c.user.email, success: false })).toBe(6);
});

test('rotates refresh tokens and ends the session when an old one is reused', async () => {
  const user = (await customer()).user;
  const c = client();
  const jar = (r) => r.headers['set-cookie'].find((x) => x.startsWith('shop_rt=')).split(';')[0];
  const first = jar(await c.post('/auth/login', { email: user.email, password: PASSWORD }));
  const r2 = await c.post('/auth/refresh', {});
  const second = jar(r2);
  expect(second).not.toBe(first);
  const sid = first.split('=')[1].split('.')[0];
  await Session.updateOne({ _id: sid }, { rotatedAt: new Date(Date.now() - 60_000) }); // past the grace period for parallel tabs
  expect((await client().post('/auth/refresh', {}).set('Cookie', first)).status).toBe(401);
  expect((await client().post('/auth/refresh', {}).set('Cookie', second)).status).toBe(401); // whole session is gone
  expect((await c.get('/addresses')).status).toBe(401);
});

test('resets a password once and signs out every device', async () => {
  const c = await customer();
  await c.post('/auth/forgot-password', { email: c.user.email });
  expect((await client().post('/auth/forgot-password', { email: 'nobody@test.dev' })).status).toBe(200); // reveals nothing
  await new Promise((res) => { setTimeout(res, 100); });
  const token = tokenFrom(c.user.email, 'Reset');
  expect((await client().post('/auth/reset-password', { token, password: 'Brand-new-pass1' })).status).toBe(200);
  expect((await client().post('/auth/reset-password', { token, password: 'Another-pass1' })).status).toBe(400);
  expect((await c.get('/addresses')).status).toBe(401);
  expect((await client().post('/auth/login', { email: c.user.email, password: 'Brand-new-pass1' })).status).toBe(200);
});

test('manages sessions, and removes personal data when an account is deleted', async () => {
  const c = await customer();
  const other = client();
  await other.post('/auth/login', { email: c.user.email, password: PASSWORD });
  const list = (await c.get('/users/me/sessions')).body.data;
  expect(list).toHaveLength(2);
  await c.del(`/users/me/sessions/${list.find((s) => !s.current).id}`);
  expect((await other.get('/addresses')).status).toBe(401);
  expect((await c.del('/users/me', { password: 'wrong-one1' })).status).toBe(400);
  expect((await c.del('/users/me', { password: PASSWORD })).status).toBe(200);
  expect(await User.exists({ email: c.user.email })).toBeNull();
});

test('admin two-factor sign-in needs a fresh code', async () => {
  const a = await staff();
  const { secret } = (await a.post('/admin/me/2fa/start', {})).body.data;
  const { backupCodes } = (await a.post('/admin/me/2fa/enable', { code: totp(secret) })).body.data;
  const b = client();
  const step1 = (await b.post('/auth/admin/login', { email: a.user.email, password: PASSWORD })).body.data;
  expect(step1.twoFactorRequired).toBe(true);
  expect((await b.get('/admin/me')).status).toBe(401);
  expect((await b.post('/auth/admin/2fa', { challenge: step1.challenge, code: totp(secret) })).status).toBe(401); // already used
  expect((await b.post('/auth/admin/2fa', { challenge: step1.challenge, code: totp(secret, totpStep() + 1) })).status).toBe(200);
  expect((await b.get('/admin/me')).status).toBe(200);
  const d = client();
  expect((await d.post('/auth/admin/2fa', { challenge: step1.challenge, code: backupCodes[0] })).status).toBe(200);
  expect((await client().post('/auth/admin/2fa', { challenge: step1.challenge, code: backupCodes[0] })).status).toBe(401);
});
