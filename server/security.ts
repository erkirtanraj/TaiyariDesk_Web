import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';

const SCRYPT_KEYLEN = 64;

function scryptAsync(password: string, salt: string, keylen: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, keylen, (err, derivedKey) => {
      if (err) reject(err);
      else resolve(derivedKey);
    });
  });
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, SCRYPT_KEYLEN).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export async function hashPasswordAsync(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = (await scryptAsync(password, salt, SCRYPT_KEYLEN)).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') {
    return false;
  }
  const [, salt, originalHex] = parts;
  if (!salt || !originalHex) return false;
  const derivedBuf = crypto.scryptSync(password, salt, SCRYPT_KEYLEN);
  const originalBuf = Buffer.from(originalHex, 'hex');
  if (derivedBuf.length !== originalBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(derivedBuf, originalBuf);
}

export async function verifyPasswordAsync(password: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') {
    return false;
  }
  const [, salt, originalHex] = parts;
  if (!salt || !originalHex) return false;
  const derivedBuf = await scryptAsync(password, salt, SCRYPT_KEYLEN);
  const originalBuf = Buffer.from(originalHex, 'hex');
  if (derivedBuf.length !== originalBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(derivedBuf, originalBuf);
}

export function generateOpaqueToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('hex');
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function verifySecretTimingSafe(candidate: string, expected: string): boolean {
  if (typeof candidate !== 'string' || typeof expected !== 'string' || !expected) {
    return false;
  }
  const candDigest = crypto.createHash('sha256').update(candidate).digest();
  const expDigest = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(candDigest, expDigest);
}

export function validateEmail(email: string): boolean {
  if (typeof email !== 'string') return false;
  const trimmed = email.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed) && trimmed.length <= 190;
}

export function validatePasswordStrength(password: string): { valid: boolean; message?: string } {
  if (typeof password !== 'string' || password.length < 8) {
    return { valid: false, message: 'Password must be at least 8 characters long.' };
  }
  if (password.length > 128) {
    return { valid: false, message: 'Password must be 128 characters or fewer.' };
  }
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    return { valid: false, message: 'Password must contain at least one letter and one number.' };
  }
  return { valid: true };
}

export function sanitizeSlug(value: string): string {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 100);
}

export function sanitizeUrl(url: string): string {
  const trimmed = String(url || '').trim();
  if (!trimmed) return '';
  // Allow root-relative paths but block protocol-relative URLs (e.g. //evil.com)
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    return '';
  }
  return '';
}

export function sanitizeHexColor(value: string, fallback: string): string {
  const trimmed = String(value || '').trim();
  return /^#[0-9a-fA-F]{6}$/.test(trimmed) ? trimmed : fallback;
}

export function hasPermission(
  userRoles: string[],
  userPermissions: string[],
  required: string | string[]
): boolean {
  if (userRoles.includes('super_admin')) {
    return true;
  }
  const reqList = Array.isArray(required) ? required : [required];
  return reqList.some((perm) => userPermissions.includes(perm));
}

/**
 * Rely on Express's configured `trust proxy` (req.ip) instead of parsing raw
 * X-Forwarded-For headers directly, which would allow IP spoofing bypasses.
 */
export function getSafeClientIp(req: Request): string {
  const raw = req.ip || req.socket?.remoteAddress || '127.0.0.1';
  return String(raw).replace(/^::ffff:/, '').slice(0, 64);
}

export function createRateLimiter(windowMs: number, maxRequests: number, maxKeys = 5000) {
  const buckets = new Map<string, { count: number; resetAt: number }>();

  const prune = (now: number) => {
    for (const [k, v] of buckets.entries()) {
      if (v.resetAt <= now) buckets.delete(k);
    }
    if (buckets.size >= maxKeys) {
      // Drop oldest entries to prevent unbounded memory growth
      let removed = 0;
      const toRemove = Math.max(1, Math.floor(maxKeys * 0.2));
      for (const k of buckets.keys()) {
        buckets.delete(k);
        removed += 1;
        if (removed >= toRemove) break;
      }
    }
  };

  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now();
    if (buckets.size >= maxKeys) prune(now);
    const ip = getSafeClientIp(req);
    const key = `${ip}:${req.path}`;
    const current = buckets.get(key);

    if (!current || current.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }

    if (current.count >= maxRequests) {
      const retryAfter = Math.max(1, Math.ceil((current.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfter));
      return res.status(429).json({
        error: 'Too many requests. Please wait a moment and try again.',
      });
    }

    current.count += 1;
    return next();
  };
}

export interface RateLimitStore {
  consume: (bucketKey: string, windowMs: number, maxRequests: number, nowMs?: number) => {
    allowed: boolean;
    remaining: number;
    retryAfterSec: number;
  };
}

export function createPersistentRateLimiter(
  store: RateLimitStore,
  options: {
    prefix: string;
    windowMs: number;
    maxRequests: number;
    keyFn?: (req: Request) => string;
    message?: string;
  }
) {
  return (req: Request, res: Response, next: NextFunction) => {
    const rawKey = options.keyFn ? options.keyFn(req) : `${getSafeClientIp(req)}:${req.baseUrl || ''}${req.path}`;
    const bucketKey = `${options.prefix}:${rawKey}`.slice(0, 220);
    const result = store.consume(bucketKey, options.windowMs, options.maxRequests);
    res.setHeader('X-RateLimit-Limit', String(options.maxRequests));
    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, result.remaining)));
    if (!result.allowed) {
      res.setHeader('Retry-After', String(result.retryAfterSec));
      return res.status(429).json({
        error: options.message || 'Too many requests. Please wait a moment and try again.',
      });
    }
    return next();
  };
}
