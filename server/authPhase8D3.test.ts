import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import type { AddressInfo } from 'node:net';
import express from 'express';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'taiyaridesk-auth-phase8d3-'));
process.env.DATABASE_PATH = path.join(tmpDir, 'auth.db');
delete process.env.ADMIN_BOOTSTRAP_EMAIL;
delete process.env.ADMIN_BOOTSTRAP_PASSWORD;
delete process.env.MAIL_HOST;
delete process.env.MAIL_PORT;
delete process.env.MAIL_USERNAME;
delete process.env.MAIL_PASSWORD;

const { getDb } = await import('./db.ts');
const { createApiRouter } = await import('./routes.ts');

const app = express();
app.use(express.json());
app.use('/api', createApiRouter());
const server = await new Promise<import('node:http').Server>((resolve) => {
  const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
});
const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

async function request<T = Record<string, unknown>>(
  route: string,
  options: { method?: string; body?: unknown; token?: string } = {}
): Promise<{ status: number; data: T }> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) headers['content-type'] = 'application/json';
  if (options.token) headers.authorization = `Bearer ${options.token}`;
  const response = await fetch(`${baseUrl}${route}`, {
    method: options.method || 'GET',
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  return { status: response.status, data: await response.json() as T };
}

test('Phase 8D3 auth transactions: races, one-time tokens, session revocation and bootstrap privilege boundary', async () => {
  getDb();

  const adminPayload = { name: 'First Admin', email: 'first.admin@example.com', password: 'AdminStrong123' };
  const adminAttempts = await Promise.all([
    request<{ token: string }>('/api/auth/setup-admin', { method: 'POST', body: adminPayload }),
    request<{ token?: string }>('/api/auth/setup-admin', { method: 'POST', body: adminPayload }),
  ]);
  assert.equal(adminAttempts.filter((result) => result.status === 201).length, 1);
  assert.equal(adminAttempts.filter((result) => result.status === 403).length, 1);
  const adminToken = adminAttempts.find((result) => result.status === 201)!.data.token;
  const superAdmins = getDb().prepare(
    `SELECT COUNT(*) AS c FROM user_roles ur INNER JOIN roles r ON r.id = ur.role_id WHERE r.slug = 'super_admin'`
  ).get() as { c: number };
  assert.equal(superAdmins.c, 1);

  const registrationPayload = {
    name: 'Concurrent Student', email: 'concurrent.student@example.com', password: 'StudentStrong123',
  };
  const registrations = await Promise.all([
    request<{ token: string; verificationToken: string }>('/api/auth/register', { method: 'POST', body: registrationPayload }),
    request('/api/auth/register', { method: 'POST', body: registrationPayload }),
  ]);
  assert.equal(registrations.filter((result) => result.status === 201).length, 1);
  assert.equal(registrations.filter((result) => result.status === 409).length, 1);
  const student = registrations.find((result) => result.status === 201)!;
  const studentToken = (student.data as { token: string }).token;
  const verificationToken = (student.data as { verificationToken: string }).verificationToken;

  const verificationAttempts = await Promise.all([
    request('/api/auth/verify-email', { method: 'POST', body: { token: verificationToken } }),
    request('/api/auth/verify-email', { method: 'POST', body: { token: verificationToken } }),
  ]);
  assert.equal(verificationAttempts.filter((result) => result.status === 200).length, 1);
  assert.equal(verificationAttempts.filter((result) => result.status === 400).length, 1);

  const secondLogin = await request<{ token: string }>('/api/auth/login', {
    method: 'POST', body: { email: registrationPayload.email, password: registrationPayload.password },
  });
  assert.equal(secondLogin.status, 200);
  const changed = await request('/api/auth/change-password', {
    method: 'POST', token: studentToken,
    body: { currentPassword: registrationPayload.password, newPassword: 'StudentNewPass456' },
  });
  assert.equal(changed.status, 200);
  const currentSession = await request<{ user: unknown }>('/api/auth/status', { token: studentToken });
  const otherSession = await request<{ user: unknown }>('/api/auth/status', { token: secondLogin.data.token });
  assert.ok(currentSession.data.user);
  assert.equal(otherSession.data.user, null);

  const forgot = await request<{ resetToken: string }>('/api/auth/forgot-password', {
    method: 'POST', body: { email: registrationPayload.email },
  });
  assert.ok(forgot.data.resetToken);
  const resetAttempts = await Promise.all([
    request('/api/auth/reset-password', {
      method: 'POST', body: { token: forgot.data.resetToken, password: 'StudentReset789' },
    }),
    request('/api/auth/reset-password', {
      method: 'POST', body: { token: forgot.data.resetToken, password: 'StudentReset789' },
    }),
  ]);
  assert.equal(resetAttempts.filter((result) => result.status === 200).length, 1);
  assert.equal(resetAttempts.filter((result) => result.status === 400).length, 1);
  const revokedSession = await request<{ user: unknown }>('/api/auth/status', { token: studentToken });
  assert.equal(revokedSession.data.user, null);

  // A configured bootstrap secret must never turn an existing ordinary account
  // into a Super Admin merely because its email matches the environment value.
  process.env.ADMIN_BOOTSTRAP_EMAIL = registrationPayload.email;
  process.env.ADMIN_BOOTSTRAP_PASSWORD = 'EnvAdminStrong123';
  const privilegeAttempt = await request('/api/auth/login', {
    method: 'POST', body: { email: registrationPayload.email, password: 'EnvAdminStrong123' },
  });
  assert.equal(privilegeAttempt.status, 409);
  const roleCount = getDb().prepare(
    `SELECT COUNT(*) AS c FROM user_roles ur INNER JOIN roles r ON r.id = ur.role_id
     INNER JOIN users u ON u.id = ur.user_id WHERE u.email = ? AND r.slug = 'super_admin'`
  ).get(registrationPayload.email) as { c: number };
  assert.equal(roleCount.c, 0);
  delete process.env.ADMIN_BOOTSTRAP_EMAIL;
  delete process.env.ADMIN_BOOTSTRAP_PASSWORD;

  const adminStillWorks = await request<{ user: unknown }>('/api/auth/status', { token: adminToken });
  assert.ok(adminStillWorks.data.user);
});

test.after(() => {
  server.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});
