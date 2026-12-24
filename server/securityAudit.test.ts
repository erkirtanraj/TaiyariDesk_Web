import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, it } from 'node:test';
import type { Request, Response } from 'express';
import {
  createPersistentRateLimiter,
  createRateLimiter,
  getSafeClientIp,
  hashPasswordAsync,
  hasPermission,
  sanitizeUrl,
  verifyPasswordAsync,
  verifySecretTimingSafe,
} from './security.ts';
import { PRIVATE_VAULT_ROOT } from './phase3Db.ts';
import { resolveSafeVaultPath } from './lmsEngine.ts';
import { detectMediaMagicBytes } from './phase5Engine.ts';
import {
  computeRazorpayPaymentSignature,
  verifyPaymentAmountPaise,
  verifyRazorpayWebhookSignature,
} from './paymentEngine.ts';
import { sanitizeCsvCell } from './phase7Engine.ts';

function mockReq(overrides: Partial<Request> = {}): Request {
  return {
    ip: '203.0.113.10',
    path: '/api/auth/login',
    baseUrl: '',
    headers: {},
    socket: { remoteAddress: '203.0.113.10' },
    ...overrides,
  } as unknown as Request;
}

function mockRes() {
  const headers = new Map<string, string>();
  let statusCode = 200;
  let body: unknown = null;
  const res = {
    setHeader(k: string, v: string) {
      headers.set(k.toLowerCase(), String(v));
    },
    status(code: number) {
      statusCode = code;
      return res;
    },
    json(payload: unknown) {
      body = payload;
      return res;
    },
  } as unknown as Response;
  return {
    res,
    getStatus: () => statusCode,
    getBody: () => body,
    getHeader: (k: string) => headers.get(k.toLowerCase()),
  };
}

describe('Security Hardening & Audit Regressions', () => {
  it('hashes and verifies passwords asynchronously without blocking the event loop', async () => {
    const hash = await hashPasswordAsync('StrongPass2026!');
    assert.ok(hash.startsWith('scrypt$'));
    assert.equal(await verifyPasswordAsync('StrongPass2026!', hash), true);
    assert.equal(await verifyPasswordAsync('WrongPass2026!', hash), false);
    assert.equal(await verifyPasswordAsync('StrongPass2026!', 'invalid$format'), false);
  });

  it('ignores spoofed X-Forwarded-For headers when extracting client IP', () => {
    const req = mockReq({
      ip: '198.51.100.42',
      headers: { 'x-forwarded-for': '1.2.3.4, 5.6.7.8' },
    });
    assert.equal(getSafeClientIp(req), '198.51.100.42');

    const ipv6Mapped = mockReq({ ip: '::ffff:192.0.2.55' });
    assert.equal(getSafeClientIp(ipv6Mapped), '192.0.2.55');
  });

  it('blocks dangerous and protocol-relative URLs while preserving safe paths', () => {
    assert.equal(sanitizeUrl('javascript:alert(1)'), '');
    assert.equal(sanitizeUrl('data:text/html,<script>alert(1)</script>'), '');
    assert.equal(sanitizeUrl('//evil.example.com/phish'), '');
    assert.equal(sanitizeUrl('/courses/ssc-cgl'), '/courses/ssc-cgl');
    assert.equal(sanitizeUrl('https://taiyaridesk.in/courses'), 'https://taiyaridesk.in/courses');
  });

  it('enforces bounded in-memory rate limiter limits and Retry-After header', () => {
    const limiter = createRateLimiter(60_000, 2, 10);
    const req = mockReq({ ip: '198.51.100.1', path: '/test' });

    for (let i = 0; i < 2; i++) {
      const m = mockRes();
      let passed = false;
      limiter(req, m.res, () => {
        passed = true;
      });
      assert.equal(passed, true);
    }

    const blocked = mockRes();
    let passedBlocked = false;
    limiter(req, blocked.res, () => {
      passedBlocked = true;
    });
    assert.equal(passedBlocked, false);
    assert.equal(blocked.getStatus(), 429);
    assert.ok(Number(blocked.getHeader('retry-after')) >= 1);
  });

  it('persists rate-limit counters in SQLite across middleware instances', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-rl-'));
    const dbPath = path.join(tmpDir, 'rl.db');
    const db = new DatabaseSync(dbPath);
    db.exec(`
      CREATE TABLE rate_limit_buckets (
        bucket_key TEXT PRIMARY KEY,
        count INTEGER NOT NULL DEFAULT 1,
        reset_at INTEGER NOT NULL
      );
    `);

    const makeStore = (conn: DatabaseSync) => ({
      consume(key: string, windowMs: number, maxRequests: number, nowMs = Date.now()) {
        const row = conn
          .prepare('SELECT count, reset_at FROM rate_limit_buckets WHERE bucket_key = ?')
          .get(key) as { count: number; reset_at: number } | undefined;
        if (!row || row.reset_at <= nowMs) {
          conn
            .prepare(
              'INSERT INTO rate_limit_buckets (bucket_key, count, reset_at) VALUES (?, 1, ?) ON CONFLICT(bucket_key) DO UPDATE SET count = 1, reset_at = excluded.reset_at'
            )
            .run(key, nowMs + windowMs);
          return { allowed: true, remaining: maxRequests - 1, retryAfterSec: 0 };
        }
        if (row.count >= maxRequests) {
          return { allowed: false, remaining: 0, retryAfterSec: Math.max(1, Math.ceil((row.reset_at - nowMs) / 1000)) };
        }
        conn.prepare('UPDATE rate_limit_buckets SET count = count + 1 WHERE bucket_key = ?').run(key);
        return { allowed: true, remaining: maxRequests - (row.count + 1), retryAfterSec: 0 };
      },
    });

    try {
      const store1 = makeStore(db);
      const limiter1 = createPersistentRateLimiter(store1, { prefix: 'auth', windowMs: 60_000, maxRequests: 2 });
      const req = mockReq({ ip: '203.0.113.88', path: '/auth/login' });

      let okCount = 0;
      for (let i = 0; i < 2; i++) {
        const m = mockRes();
        limiter1(req, m.res, () => {
          okCount++;
        });
      }
      assert.equal(okCount, 2);

      // Re-open DB simulating server restart
      db.close();
      const db2 = new DatabaseSync(dbPath);
      const limiter2 = createPersistentRateLimiter(makeStore(db2), { prefix: 'auth', windowMs: 60_000, maxRequests: 2 });
      const blocked = mockRes();
      limiter2(req, blocked.res, () => {
        okCount++;
      });
      assert.equal(okCount, 2);
      assert.equal(blocked.getStatus(), 429);
      db2.close();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('prevents atomic wallet debit from ever producing a negative balance', () => {
    const db = new DatabaseSync(':memory:');
    db.exec(`
      CREATE TABLE wallets (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER UNIQUE, balance_paise INTEGER NOT NULL);
      INSERT INTO wallets (user_id, balance_paise) VALUES (1, 5000);
    `);

    const debit1 = db
      .prepare('UPDATE wallets SET balance_paise = balance_paise - ? WHERE user_id = ? AND balance_paise >= ?')
      .run(4000, 1, 4000);
    assert.equal(Number(debit1.changes), 1);

    const debit2 = db
      .prepare('UPDATE wallets SET balance_paise = balance_paise - ? WHERE user_id = ? AND balance_paise >= ?')
      .run(2000, 1, 2000);
    assert.equal(Number(debit2.changes), 0);

    const row = db.prepare('SELECT balance_paise FROM wallets WHERE user_id = 1').get() as { balance_paise: number };
    assert.equal(row.balance_paise, 1000);
    db.close();
  });

  it('blocks path traversal attempts in private PDF vault resolution', () => {
    assert.equal(resolveSafeVaultPath(PRIVATE_VAULT_ROOT, '../../etc/passwd'), null);
    assert.equal(resolveSafeVaultPath(PRIVATE_VAULT_ROOT, 'materials/../../../secret.env'), null);
    assert.equal(resolveSafeVaultPath(PRIVATE_VAULT_ROOT, '/etc/shadow'), null);
    const ok = resolveSafeVaultPath(PRIVATE_VAULT_ROOT, 'materials/sample-handbook.pdf');
    assert.ok(ok && ok.startsWith(PRIVATE_VAULT_ROOT + path.sep));
  });

  it('rejects disguised executable files during magic-byte upload validation', () => {
    const fakePdf = Buffer.from('MZ\x90\x00not-a-real-pdf-file', 'binary');
    assert.equal(detectMediaMagicBytes(fakePdf, ['pdf']).ok, false);

    const svgPayload = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    assert.equal(detectMediaMagicBytes(svgPayload, ['image']).ok, false);

    const validPdf = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n');
    assert.equal(detectMediaMagicBytes(validPdf, ['pdf']).ok, true);
  });

  it('verifies Razorpay webhook HMAC signatures, payment amount equality, and constant-time secret checks', () => {
    const secret = crypto.randomBytes(16).toString('hex');
    const rawBody = Buffer.from('{"event":"payment.captured","payload":{"payment":{"entity":{"id":"pay_123","amount":49900}}}}');
    const validSig = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');

    assert.equal(verifyRazorpayWebhookSignature({ rawBody, signatureHeader: validSig, webhookSecret: secret }), true);
    assert.equal(verifyRazorpayWebhookSignature({ rawBody, signatureHeader: 'bad_sig', webhookSecret: secret }), false);

    const orderSig = computeRazorpayPaymentSignature('order_1', 'pay_1', secret);
    assert.ok(orderSig.length === 64);
    assert.equal(verifyPaymentAmountPaise(49900, 49900), true);
    assert.equal(verifyPaymentAmountPaise(49900, 49899), false);
    assert.equal(verifySecretTimingSafe('secret-token-value', 'secret-token-value'), true);
    assert.equal(verifySecretTimingSafe('secret-token-wrong', 'secret-token-value'), false);
  });

  it('enforces RBAC least-privilege checks and CSV formula-injection neutralization', () => {
    assert.equal(hasPermission(['student'], ['student.portal'], 'users.manage'), false);
    assert.equal(hasPermission(['instructor'], ['courses.manage'], 'payments.manage'), false);
    assert.equal(hasPermission(['admin'], ['users.manage', 'cms.manage'], 'users.manage'), true);
    assert.equal(hasPermission(['super_admin'], [], 'settings.manage'), true);

    assert.equal(sanitizeCsvCell('=CMD|"/C calc"!A0'), `"'=CMD|""/C calc""!A0"`);
    assert.equal(sanitizeCsvCell('+SUM(A1:A2)'), `"'` + `+SUM(A1:A2)"`);
  });
});
