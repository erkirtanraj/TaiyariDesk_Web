import fs from 'node:fs';
import path from 'node:path';
import express, { type Request, type Response, type NextFunction } from 'express';
import {
  getActiveDatabasePathInfo,
  getDb,
  logAudit,
  sqliteRateLimitStore,
  switchDatabasePath,
} from './db.ts';
import { fireAndForgetSmtpEmail } from './smtpService.ts';
import { getAsyncDb } from './database/runtime.ts';
import { withAuthTransaction } from './database/authTransaction.ts';
import {
  createPersistentRateLimiter,
  generateOpaqueToken,
  getSafeClientIp,
  hashPassword,
  hashPasswordAsync,
  hashToken,
  hasPermission,
  sanitizeHexColor,
  sanitizeSlug,
  sanitizeUrl,
  validateEmail,
  validatePasswordStrength,
  verifyPasswordAsync,
  verifySecretTimingSafe,
} from './security.ts';
import { attributeReferralOnRegistration, getGatewayRuntimeConfig } from './phase4Routes.ts';
import {
  DEFAULT_NAV_ITEMS,
  sanitizeNavIcon,
  sanitizeNavItems,
  serializeNavItems,
} from '../src/lib/navConfig.ts';
import { buildExamJsonLd, buildSitemapXml, buildSubjectJsonLd } from './lmsEngine.ts';

export interface AuthUser {
  id: number;
  name: string;
  email: string;
  phone: string;
  preferred_locale: 'en' | 'hi';
  status: string;
  email_verified_at: string | null;
  roles: string[];
  roleLabels: Array<{ slug: string; name_en: string; name_hi: string }>;
  permissions: string[];
}

export interface AuthedRequest extends Request {
  user?: AuthUser;
  sessionTokenHash?: string;
}

export function getClientIp(req: Request): string {
  return getSafeClientIp(req);
}

function loadUserWithRbac(userId: number): AuthUser | null {
  const db = getDb();
  const user = db
    .prepare(
      `SELECT id, name, email, phone, preferred_locale, status, email_verified_at
       FROM users WHERE id = ?`
    )
    .get(userId) as
    | {
        id: number;
        name: string;
        email: string;
        phone: string;
        preferred_locale: string;
        status: string;
        email_verified_at: string | null;
      }
    | undefined;

  if (!user) return null;

  const rolesRows = db
    .prepare(
      `SELECT r.slug, r.name_en, r.name_hi
       FROM roles r
       INNER JOIN user_roles ur ON ur.role_id = r.id
       WHERE ur.user_id = ?`
    )
    .all(userId) as Array<{ slug: string; name_en: string; name_hi: string }>;

  const permRows = db
    .prepare(
      `SELECT DISTINCT p.slug
       FROM permissions p
       INNER JOIN role_permissions rp ON rp.permission_id = p.id
       INNER JOIN user_roles ur ON ur.role_id = rp.role_id
       WHERE ur.user_id = ?`
    )
    .all(userId) as Array<{ slug: string }>;

  return {
    id: user.id,
    name: user.name,
    email: user.email,
    phone: user.phone || '',
    preferred_locale: user.preferred_locale === 'hi' ? 'hi' : 'en',
    status: user.status,
    email_verified_at: user.email_verified_at,
    roles: rolesRows.map((r) => r.slug),
    roleLabels: rolesRows,
    permissions: permRows.map((p) => p.slug),
  };
}

function createSessionForUser(userId: number, req: Request): string {
  const db = getDb();
  const rawToken = generateOpaqueToken(32);
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  db.prepare(
    `INSERT INTO user_sessions (user_id, token_hash, ip_address, user_agent, expires_at)
     VALUES (?, ?, ?, ?, ?)`
  ).run(userId, tokenHash, getClientIp(req), String(req.headers['user-agent'] || '').slice(0, 200), expiresAt);
  return rawToken;
}

async function loadUserWithRbacAsync(userId: number): Promise<AuthUser | null> {
  const db = getAsyncDb();
  const users = await db.query<{
    id: number; name: string; email: string; phone: string; preferred_locale: string;
    status: string; email_verified_at: string | null;
  }>(
    `SELECT id, name, email, phone, preferred_locale, status, email_verified_at
     FROM users WHERE id = ?`,
    [userId]
  );
  const user = users[0];
  if (!user) return null;

  const rolesRows = await db.query<{ slug: string; name_en: string; name_hi: string }>(
    `SELECT r.slug, r.name_en, r.name_hi
     FROM roles r
     INNER JOIN user_roles ur ON ur.role_id = r.id
     WHERE ur.user_id = ?`,
    [userId]
  );
  const permRows = await db.query<{ slug: string }>(
    `SELECT DISTINCT p.slug
     FROM permissions p
     INNER JOIN role_permissions rp ON rp.permission_id = p.id
     INNER JOIN user_roles ur ON ur.role_id = rp.role_id
     WHERE ur.user_id = ?`,
    [userId]
  );

  return {
    id: user.id, name: user.name, email: user.email, phone: user.phone || '',
    preferred_locale: user.preferred_locale === 'hi' ? 'hi' : 'en',
    status: user.status, email_verified_at: user.email_verified_at,
    roles: rolesRows.map((role) => role.slug), roleLabels: rolesRows,
    permissions: permRows.map((permission) => permission.slug),
  };
}

async function writeAuthAudit(
  transaction: import('./database/types.ts').DatabaseExecutor,
  params: {
    actorUserId?: number | null; actorEmail?: string; action: string; entityType: string;
    entityId?: string | number; details?: string; ipAddress?: string;
  }
): Promise<void> {
  await transaction.execute(
    `INSERT INTO audit_logs (actor_user_id, actor_email, action, entity_type, entity_id, details, ip_address)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      params.actorUserId ?? null, params.actorEmail ?? 'system', params.action,
      params.entityType, params.entityId !== undefined ? String(params.entityId) : '',
      params.details ?? '', params.ipAddress ?? '',
    ]
  );
}

async function createSessionInTransaction(
  transaction: import('./database/types.ts').DatabaseExecutor,
  userId: number,
  req: Request
): Promise<string> {
  const rawToken = generateOpaqueToken(32);
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  await transaction.execute(
    `INSERT INTO user_sessions (user_id, token_hash, ip_address, user_agent, expires_at)
     VALUES (?, ?, ?, ?, ?)`,
    [userId, tokenHash, getClientIp(req), String(req.headers['user-agent'] || '').slice(0, 200), expiresAt]
  );
  return rawToken;
}

async function writeAuditLogAsync(params: {
  actorUserId?: number | null; actorEmail?: string; action: string; entityType: string;
  entityId?: string | number; details?: string; ipAddress?: string;
}): Promise<void> {
  await getAsyncDb().execute(
    `INSERT INTO audit_logs (actor_user_id, actor_email, action, entity_type, entity_id, details, ip_address)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      params.actorUserId ?? null, params.actorEmail ?? 'system', params.action,
      params.entityType, params.entityId !== undefined ? String(params.entityId) : '',
      params.details ?? '', params.ipAddress ?? '',
    ]
  );
}

export async function resolveBearerUserAsync(req: AuthedRequest): Promise<AuthUser | null> {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) return null;
  const rawToken = authHeader.slice(7).trim();
  if (!rawToken) return null;
  const tokenHash = hashToken(rawToken);
  const db = getAsyncDb();
  const sessions = await db.query<{ user_id: number; expires_at: string }>(
    `SELECT user_id, expires_at FROM user_sessions WHERE token_hash = ?`, [tokenHash]
  );
  const session = sessions[0];

  if (!session) return null;
  if (new Date(session.expires_at).getTime() <= Date.now()) {
    await db.execute('DELETE FROM user_sessions WHERE token_hash = ?', [tokenHash]);
    return null;
  }

  const user = await loadUserWithRbacAsync(session.user_id);
  if (!user || user.status !== 'active') return null;
  req.user = user;
  req.sessionTokenHash = tokenHash;
  return user;
}

/**
 * Synchronous compatibility resolver for legacy route handlers.
 * New middleware and async routes must use resolveBearerUserAsync().
 * This remains until all direct synchronous route consumers are migrated.
 */
export function resolveBearerUser(req: AuthedRequest): AuthUser | null {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) return null;
  const rawToken = authHeader.slice(7).trim();
  if (!rawToken) return null;
  const tokenHash = hashToken(rawToken);
  const db = getDb();
  const session = db.prepare(
    'SELECT user_id, expires_at FROM user_sessions WHERE token_hash = ?'
  ).get(tokenHash) as { user_id: number; expires_at: string } | undefined;
  if (!session) return null;
  if (new Date(session.expires_at).getTime() <= Date.now()) {
    db.prepare('DELETE FROM user_sessions WHERE token_hash = ?').run(tokenHash);
    return null;
  }
  const user = loadUserWithRbac(session.user_id);
  if (!user || user.status !== 'active') return null;
  req.user = user;
  req.sessionTokenHash = tokenHash;
  return user;
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  void resolveBearerUserAsync(req).then((user) => {
    if (!user) return res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return next();
  }).catch(next);
}

export function requirePermission(required: string | string[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    void resolveBearerUserAsync(req).then(async (user) => {
    if (!user) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    if (!hasPermission(user.roles, user.permissions, required)) {
      await writeAuditLogAsync({
        actorUserId: user.id,
        actorEmail: user.email,
        action: 'authorization.denied',
        entityType: 'route',
        entityId: req.originalUrl,
        details: `Missing permission: ${Array.isArray(required) ? required.join(' | ') : required}`,
        ipAddress: getClientIp(req),
      });
      return res.status(403).json({
        error: 'Access denied. Your role does not have permission for this operation.',
      });
    }
    return next();
    }).catch(next);
  };
}

function getEnvBootstrapAdmin(): { email: string; password: string } | null {
  const password = (process.env.ADMIN_BOOTSTRAP_PASSWORD || '').trim();
  if (password.length < 8) return null;
  const rawEmail = (process.env.ADMIN_BOOTSTRAP_EMAIL || 'admin@taiyaridesk.in').trim().toLowerCase();
  const email = validateEmail(rawEmail) ? rawEmail : 'admin@taiyaridesk.in';
  return { email, password };
}

function isAdminSetupRequired(): boolean {
  if (getEnvBootstrapAdmin()) {
    return false;
  }
  const db = getDb();
  const row = db
    .prepare(
      `SELECT COUNT(*) as c
       FROM user_roles ur
       INNER JOIN roles r ON r.id = ur.role_id
       WHERE r.slug = 'super_admin'`
    )
    .get() as { c: number };
  return row.c === 0;
}

const SECRET_SETTING_KEYS = new Set([
  'smtp_password',
  'razorpay_key_secret',
  'razorpay_webhook_secret',
]);

function getRawSettingsMap(): Record<string, string> {
  const db = getDb();
  const rows = db.prepare('SELECT setting_key, setting_value FROM settings').all() as Array<{
    setting_key: string;
    setting_value: string;
  }>;
  const out: Record<string, string> = {};
  for (const r of rows) out[r.setting_key] = r.setting_value;
  return out;
}

function getSettingsMap(): Record<string, string> {
  const all = getRawSettingsMap();
  const safe: Record<string, string> = {};
  for (const [k, v] of Object.entries(all)) {
    if (!SECRET_SETTING_KEYS.has(k)) {
      safe[k] = v;
    }
  }
  return safe;
}

const PRIVATE_SETTING_KEYS = new Set([
  'admin_bootstrap_email',
  'database_path',
  'smtp_host',
  'smtp_port',
  'smtp_username',
  'smtp_password',
  'smtp_from_name',
  'smtp_from_email',
  'razorpay_mode',
  'razorpay_enabled',
  'razorpay_key_id',
  'razorpay_key_secret',
  'razorpay_webhook_secret',
]);

function getPublicSettingsMap(): Record<string, string> {
  const all = getRawSettingsMap();
  const pub: Record<string, string> = {};
  for (const [k, v] of Object.entries(all)) {
    if (!PRIVATE_SETTING_KEYS.has(k)) {
      pub[k] = v;
    }
  }
  return pub;
}

function isMailConfigured(): boolean {
  if ((process.env.MAIL_HOST || '').trim()) return true;
  const raw = getRawSettingsMap();
  return Boolean((raw.smtp_host || '').trim()) && Boolean((raw.smtp_password || '').trim());
}

export function createApiRouter() {
  const router = express.Router();
  const authRateLimit = createPersistentRateLimiter(sqliteRateLimitStore, {
    prefix: 'auth',
    windowMs: 60_000,
    maxRequests: 30,
  });
  const contactRateLimit = createPersistentRateLimiter(sqliteRateLimitStore, {
    prefix: 'contact',
    windowMs: 60_000,
    maxRequests: 15,
  });

  router.get('/health', (_req, res) => {
    try {
      const db = getDb();
      const ok = db.prepare('SELECT 1 as ok').get() as { ok: number };
      return res.json({
        status: ok.ok === 1 ? 'ok' : 'degraded',
        database: ok.ok === 1 ? 'connected' : 'error',
        uptimeSeconds: Math.round(process.uptime()),
        timestamp: new Date().toISOString(),
      });
    } catch {
      return res.status(503).json({
        status: 'error',
        database: 'unavailable',
        timestamp: new Date().toISOString(),
      });
    }
  });

  // ---------------------------------------------------------------------------
  // AUTHENTICATION & SECURITY ROUTES
  // ---------------------------------------------------------------------------
  router.get('/auth/status', (req: AuthedRequest, res, next) => {
    void resolveBearerUserAsync(req).then((user) => res.json({
      adminSetupRequired: isAdminSetupRequired(),
      user,
    })).catch(next);
  });

  router.post('/auth/setup-admin', authRateLimit, async (req, res) => {
    const { name, email, password } = req.body || {};
    const cleanName = String(name || '').trim();
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanPass = String(password || '');

    if (cleanName.length < 2 || cleanName.length > 100) {
      return res.status(400).json({ error: 'Please enter a valid full name (2–100 characters).' });
    }
    if (!validateEmail(cleanEmail)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    const passCheck = validatePasswordStrength(cleanPass);
    if (!passCheck.valid) return res.status(400).json({ error: passCheck.message });

    const passwordHash = await hashPasswordAsync(cleanPass);
    try {
      const result = await withAuthTransaction(async (tx) => {
        const role = (await tx.query<{ id: number }>('SELECT id FROM roles WHERE slug = ?', ['super_admin']))[0];
        if (!role) return { kind: 'missing_role' as const };
        const claimed = await tx.query<{ c: number }>(
          `SELECT COUNT(*) as c FROM user_roles ur
           INNER JOIN roles r ON r.id = ur.role_id WHERE r.slug = 'super_admin'`
        );
        if (Number(claimed[0]?.c || 0) > 0) return { kind: 'claimed' as const };
        const duplicate = await tx.query<{ id: number }>('SELECT id FROM users WHERE email = ?', [cleanEmail]);
        if (duplicate.length) return { kind: 'duplicate' as const };

        const inserted = await tx.execute(
          `INSERT INTO users (name, email, phone, password_hash, preferred_locale, status, email_verified_at)
           VALUES (?, ?, '', ?, 'en', 'active', ?)`,
          [cleanName, cleanEmail, passwordHash, new Date().toISOString()]
        );
        const userId = inserted.insertId;
        await tx.execute('INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)', [userId, role.id]);
        const token = await createSessionInTransaction(tx, userId, req);
        await writeAuthAudit(tx, {
          actorUserId: userId, actorEmail: cleanEmail, action: 'auth.super_admin_initialized',
          entityType: 'user', entityId: userId, details: 'First-run Super Admin claimed securely.',
          ipAddress: getClientIp(req),
        });
        return { kind: 'created' as const, userId, token };
      });

      if (result.kind === 'missing_role') return res.status(500).json({ error: 'System roles not initialized.' });
      if (result.kind === 'claimed') return res.status(403).json({ error: 'Super Admin account already claimed.' });
      if (result.kind === 'duplicate') return res.status(409).json({ error: 'An account with this email already exists.' });
      const user = await loadUserWithRbacAsync(result.userId);
      if (!user) return res.status(500).json({ error: 'Super Admin account was created but could not be loaded.' });
      return res.status(201).json({ token: result.token, user });
    } catch {
      return res.status(500).json({ error: 'Unable to initialize Super Admin account.' });
    }
  });

  router.post('/auth/register', authRateLimit, async (req, res) => {
    const { name, email, phone, password, preferred_locale, target_exam_id, referral_code } = req.body || {};
    const cleanName = String(name || '').trim();
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanPhone = String(phone || '').trim().slice(0, 20);
    const cleanPass = String(password || '');
    const locale = preferred_locale === 'hi' ? 'hi' : 'en';

    if (cleanName.length < 2 || cleanName.length > 100) {
      return res.status(400).json({ error: 'Full name must be between 2 and 100 characters.' });
    }
    if (!validateEmail(cleanEmail)) return res.status(400).json({ error: 'Please provide a valid email address.' });
    const passCheck = validatePasswordStrength(cleanPass);
    if (!passCheck.valid) return res.status(400).json({ error: passCheck.message });

    const rawVerifyToken = generateOpaqueToken(24);
    const verifyExpires = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    const passwordHash = await hashPasswordAsync(cleanPass);
    try {
      const result = await withAuthTransaction(async (tx) => {
        const existing = await tx.query<{ id: number }>('SELECT id FROM users WHERE email = ?', [cleanEmail]);
        if (existing.length) return { kind: 'duplicate' as const };
        const role = (await tx.query<{ id: number }>('SELECT id FROM roles WHERE slug = ?', ['student']))[0];
        if (!role) return { kind: 'missing_role' as const };

        let targetExamId: number | null = null;
        const requestedExamId = Number(target_exam_id);
        if (target_exam_id !== undefined && target_exam_id !== null && target_exam_id !== '') {
          if (Number.isSafeInteger(requestedExamId) && requestedExamId > 0) {
            const exam = (await tx.query<{ id: number }>('SELECT id FROM exams WHERE id = ?', [requestedExamId]))[0];
            if (exam) targetExamId = exam.id;
          }
        }

        const inserted = await tx.execute(
          `INSERT INTO users (name, email, phone, password_hash, preferred_locale, status)
           VALUES (?, ?, ?, ?, ?, 'active')`,
          [cleanName, cleanEmail, cleanPhone, passwordHash, locale]
        );
        const userId = inserted.insertId;
        await tx.execute('INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)', [userId, role.id]);
        await tx.execute('INSERT INTO student_profiles (user_id, target_exam_id) VALUES (?, ?)', [userId, targetExamId]);
        await tx.execute(
          'INSERT INTO email_verifications (user_id, token_hash, expires_at) VALUES (?, ?, ?)',
          [userId, hashToken(rawVerifyToken), verifyExpires]
        );
        await tx.execute(
          `INSERT INTO notifications (user_id, title_en, title_hi, body_en, body_hi)
           VALUES (?, ?, ?, ?, ?)`,
          [
            userId, 'Welcome to TaiyariDesk!', 'तैयारीडेस्क में आपका स्वागत है!',
            'Verify your email address and choose your target exam syllabus to personalize your preparation dashboard.',
            'अपना ईमेल पता सत्यापित करें और अपनी तैयारी को व्यवस्थित करने के लिए लक्षित परीक्षा चुनें।',
          ]
        );
        const token = await createSessionInTransaction(tx, userId, req);
        await writeAuthAudit(tx, {
          actorUserId: userId, actorEmail: cleanEmail, action: 'auth.registered',
          entityType: 'user', entityId: userId, details: 'New student account registered.',
          ipAddress: getClientIp(req),
        });
        return { kind: 'created' as const, userId, token };
      });

      if (result.kind === 'duplicate') {
        return res.status(409).json({ error: 'This email is already registered. Please sign in instead.' });
      }
      if (result.kind === 'missing_role') return res.status(500).json({ error: 'Student role missing in database.' });

      if (referral_code) {
        try { attributeReferralOnRegistration(result.userId, String(referral_code)); } catch { /* referral attribution is non-critical */ }
      }
      const user = await loadUserWithRbacAsync(result.userId);
      if (!user) return res.status(500).json({ error: 'Registration completed but account could not be loaded.' });
      return res.status(201).json({
        token: result.token, user,
        verificationToken: !isMailConfigured() ? rawVerifyToken : undefined,
      });
    } catch {
      return res.status(500).json({ error: 'Registration failed. Please try again.' });
    }
  });

  router.post('/auth/login', authRateLimit, async (req, res) => {
    const { email, password } = req.body || {};
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanPass = String(password || '');
    const ip = getClientIp(req);
    if (!validateEmail(cleanEmail) || !cleanPass) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const envAdmin = getEnvBootstrapAdmin();
    const isEnvAdminLogin = Boolean(envAdmin && cleanEmail === envAdmin.email);
    if (isEnvAdminLogin && !verifySecretTimingSafe(cleanPass, envAdmin!.password)) {
      const failures = await withAuthTransaction(async (tx) => {
        const cutoff = new Date(Date.now() - 15 * 60 * 1000).toISOString().slice(0, 19).replace('T', ' ');
        const recent = await tx.query<{ c: number }>(
          'SELECT COUNT(*) as c FROM login_attempts WHERE email = ? AND succeeded = 0 AND attempted_at >= ?',
          [cleanEmail, cutoff]
        );
        await tx.execute('INSERT INTO login_attempts (email, ip_address, succeeded) VALUES (?, ?, 0)', [cleanEmail, ip]);
        return Number(recent[0]?.c || 0);
      });
      if (failures >= 8) {
        res.setHeader('Retry-After', '900');
        return res.status(429).json({ error: 'Too many failed sign-in attempts for this account. Please try again in 15 minutes.' });
      }
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    if (isEnvAdminLogin) {
      const adminHash = await hashPasswordAsync(envAdmin!.password);
      const result = await withAuthTransaction(async (tx) => {
        const cutoff = new Date(Date.now() - 15 * 60 * 1000).toISOString().slice(0, 19).replace('T', ' ');
        const recent = await tx.query<{ c: number }>(
          'SELECT COUNT(*) as c FROM login_attempts WHERE email = ? AND succeeded = 0 AND attempted_at >= ?',
          [cleanEmail, cutoff]
        );
        if (Number(recent[0]?.c || 0) >= 8) return { kind: 'throttled' as const };
        const existing = (await tx.query<{ id: number; status: string }>(
          'SELECT id, status FROM users WHERE email = ?', [cleanEmail]
        ))[0];
        const role = (await tx.query<{ id: number }>('SELECT id FROM roles WHERE slug = ?', ['super_admin']))[0];
        if (!role) return { kind: 'missing_role' as const };

        let userId: number;
        if (!existing) {
          const inserted = await tx.execute(
            `INSERT INTO users (name, email, phone, password_hash, preferred_locale, status, email_verified_at)
             VALUES (?, ?, '', ?, 'en', 'active', ?)`,
            ['TaiyariDesk Super Admin', cleanEmail, adminHash, new Date().toISOString()]
          );
          userId = inserted.insertId;
          await tx.execute('INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)', [userId, role.id]);
        } else {
          if (existing.status !== 'active') return { kind: 'suspended' as const };
          const hasAdminRole = (await tx.query<{ user_id: number }>(
            'SELECT user_id FROM user_roles WHERE user_id = ? AND role_id = ?', [existing.id, role.id]
          )).length > 0;
          if (!hasAdminRole) return { kind: 'role_conflict' as const };
          userId = existing.id;
        }

        await tx.execute('INSERT INTO login_attempts (email, ip_address, succeeded) VALUES (?, ?, 1)', [cleanEmail, ip]);
        const token = await createSessionInTransaction(tx, userId, req);
        await writeAuthAudit(tx, {
          actorUserId: userId, actorEmail: cleanEmail, action: 'auth.login', entityType: 'user',
          entityId: userId, details: 'Super Admin signed in via environment bootstrap credential.', ipAddress: ip,
        });
        return { kind: 'success' as const, userId, token };
      });
      if (result.kind === 'throttled') {
        res.setHeader('Retry-After', '900');
        return res.status(429).json({ error: 'Too many failed sign-in attempts for this account. Please try again in 15 minutes.' });
      }
      if (result.kind === 'missing_role') return res.status(500).json({ error: 'System roles not initialized.' });
      if (result.kind === 'suspended') return res.status(403).json({ error: 'This account is currently suspended. Contact support.' });
      if (result.kind === 'role_conflict') return res.status(409).json({ error: 'The configured bootstrap email belongs to a non-admin account. Use a dedicated admin email.' });
      const user = await loadUserWithRbacAsync(result.userId);
      if (!user) return res.status(500).json({ error: 'Unable to load administrator account.' });
      return res.json({ token: result.token, user });
    }

    const initial = (await getAsyncDb().query<{ id: number; password_hash: string; status: string }>(
      'SELECT id, password_hash, status FROM users WHERE email = ?', [cleanEmail]
    ))[0];
    const passwordValid = initial ? await verifyPasswordAsync(cleanPass, initial.password_hash) : false;
    if (!initial || !passwordValid) {
      const outcome = await withAuthTransaction(async (tx) => {
        const cutoff = new Date(Date.now() - 15 * 60 * 1000).toISOString().slice(0, 19).replace('T', ' ');
        const recent = await tx.query<{ c: number }>(
          'SELECT COUNT(*) as c FROM login_attempts WHERE email = ? AND succeeded = 0 AND attempted_at >= ?',
          [cleanEmail, cutoff]
        );
        await tx.execute('INSERT INTO login_attempts (email, ip_address, succeeded) VALUES (?, ?, 0)', [cleanEmail, ip]);
        return Number(recent[0]?.c || 0);
      });
      if (outcome >= 8) {
        res.setHeader('Retry-After', '900');
        return res.status(429).json({ error: 'Too many failed sign-in attempts for this account. Please try again in 15 minutes.' });
      }
      return res.status(401).json({ error: 'Invalid email or password.' });
    }
    if (initial.status !== 'active') {
      return res.status(403).json({ error: 'This account is currently suspended. Contact support.' });
    }

    const result = await withAuthTransaction(async (tx) => {
      const cutoff = new Date(Date.now() - 15 * 60 * 1000).toISOString().slice(0, 19).replace('T', ' ');
      const recent = await tx.query<{ c: number }>(
        'SELECT COUNT(*) as c FROM login_attempts WHERE email = ? AND succeeded = 0 AND attempted_at >= ?',
        [cleanEmail, cutoff]
      );
      if (Number(recent[0]?.c || 0) >= 8) return { kind: 'throttled' as const };
      const current = (await tx.query<{ id: number; password_hash: string; status: string }>(
        'SELECT id, password_hash, status FROM users WHERE id = ?', [initial.id]
      ))[0];
      if (!current || current.status !== 'active' || current.password_hash !== initial.password_hash) {
        return { kind: 'credentials_changed' as const };
      }
      await tx.execute('INSERT INTO login_attempts (email, ip_address, succeeded) VALUES (?, ?, 1)', [cleanEmail, ip]);
      const token = await createSessionInTransaction(tx, current.id, req);
      await writeAuthAudit(tx, {
        actorUserId: current.id, actorEmail: cleanEmail, action: 'auth.login', entityType: 'user',
        entityId: current.id, details: 'User signed in.', ipAddress: ip,
      });
      return { kind: 'success' as const, userId: current.id, token };
    });
    if (result.kind === 'throttled') {
      res.setHeader('Retry-After', '900');
      return res.status(429).json({ error: 'Too many failed sign-in attempts for this account. Please try again in 15 minutes.' });
    }
    if (result.kind === 'credentials_changed') return res.status(401).json({ error: 'Invalid email or password.' });
    const user = await loadUserWithRbacAsync(result.userId);
    if (!user) return res.status(500).json({ error: 'Unable to load account after sign in.' });
    return res.json({ token: result.token, user });
  });

  router.post('/auth/logout', requireAuth, async (req: AuthedRequest, res) => {
    const db = getAsyncDb();
    if (req.sessionTokenHash) {
      await db.execute('DELETE FROM user_sessions WHERE token_hash = ?', [req.sessionTokenHash]);
    }
    if (req.user) {
      await writeAuditLogAsync({
        actorUserId: req.user.id,
        actorEmail: req.user.email,
        action: 'auth.logout',
        entityType: 'user',
        entityId: req.user.id,
        details: 'Session terminated.',
        ipAddress: getClientIp(req),
      });
    }
    return res.json({ ok: true });
  });

  router.post('/auth/verify-email', async (req, res) => {
    const rawToken = String(req.body?.token || '').trim();
    if (!rawToken) return res.status(400).json({ error: 'Verification token is required.' });
    const tokenHash = hashToken(rawToken);
    const result = await withAuthTransaction(async (tx) => {
      const record = (await tx.query<{ id: number; user_id: number; expires_at: string }>(
        'SELECT id, user_id, expires_at FROM email_verifications WHERE token_hash = ?', [tokenHash]
      ))[0];
      if (!record || new Date(record.expires_at).getTime() <= Date.now()) return { kind: 'invalid' as const };
      const user = (await tx.query<{ email: string }>('SELECT email FROM users WHERE id = ?', [record.user_id]))[0];
      if (!user) return { kind: 'invalid' as const };
      await tx.execute(
        "UPDATE users SET email_verified_at = ?, updated_at = ? WHERE id = ?",
        [new Date().toISOString(), new Date().toISOString(), record.user_id]
      );
      await tx.execute('DELETE FROM email_verifications WHERE id = ?', [record.id]);
      await writeAuthAudit(tx, {
        actorUserId: record.user_id, actorEmail: user.email, action: 'auth.email_verified',
        entityType: 'user', entityId: record.user_id, details: 'Email verified via single-use token.',
        ipAddress: getClientIp(req),
      });
      return { kind: 'verified' as const, userId: record.user_id };
    });
    if (result.kind === 'invalid') return res.status(400).json({ error: 'Verification token is invalid or has expired.' });
    const user = await loadUserWithRbacAsync(result.userId);
    return res.json({ ok: true, user });
  });

  router.post('/auth/resend-verification', requireAuth, async (req: AuthedRequest, res) => {
    const userId = req.user!.id;
    const rawVerifyToken = generateOpaqueToken(24);
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    await withAuthTransaction(async (tx) => {
      await tx.execute('DELETE FROM email_verifications WHERE user_id = ?', [userId]);
      await tx.execute(
        'INSERT INTO email_verifications (user_id, token_hash, expires_at) VALUES (?, ?, ?)',
        [userId, hashToken(rawVerifyToken), expiresAt]
      );
      await writeAuthAudit(tx, {
        actorUserId: userId, actorEmail: req.user!.email, action: 'auth.email_verification_resent',
        entityType: 'user', entityId: userId, ipAddress: getClientIp(req),
      });
    });
    return res.json({ ok: true, verificationToken: !isMailConfigured() ? rawVerifyToken : undefined });
  });

  router.post('/auth/forgot-password', authRateLimit, async (req, res) => {
    const cleanEmail = String(req.body?.email || '').trim().toLowerCase();
    if (!validateEmail(cleanEmail)) return res.status(400).json({ error: 'Please enter a valid email address.' });

    const rawToken = generateOpaqueToken(24);
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    const result = await withAuthTransaction(async (tx) => {
      const user = (await tx.query<{ id: number }>('SELECT id FROM users WHERE email = ?', [cleanEmail]))[0];
      if (!user) return { userId: null as number | null };
      await tx.execute('DELETE FROM password_resets WHERE user_id = ?', [user.id]);
      await tx.execute(
        'INSERT INTO password_resets (user_id, token_hash, expires_at) VALUES (?, ?, ?)',
        [user.id, hashToken(rawToken), expiresAt]
      );
      await writeAuthAudit(tx, {
        actorUserId: user.id, actorEmail: cleanEmail, action: 'auth.password_reset_requested',
        entityType: 'user', entityId: user.id, ipAddress: getClientIp(req),
      });
      return { userId: user.id };
    });

    let previewResetToken: string | undefined;
    if (result.userId !== null) {
      if (!isMailConfigured()) previewResetToken = rawToken;
      else fireAndForgetSmtpEmail({
        to: cleanEmail, category: 'password_reset', subject: 'TaiyariDesk Password Reset Code',
        text: `Your TaiyariDesk password reset code is: ${rawToken}\n\nThis code expires in 60 minutes.`,
        html: `<p>Your TaiyariDesk password reset code is:</p><p style="font-size:18px;font-weight:700;letter-spacing:1px;color:#1d4ed8;">${rawToken}</p><p>This code expires in 60 minutes. If you did not request this, you can safely ignore this email.</p>`,
      });
    }
    return res.json({
      ok: true, message: 'If an account matches that email, a password reset code has been issued.',
      resetToken: previewResetToken,
    });
  });

  router.post('/auth/reset-password', authRateLimit, async (req, res) => {
    const rawToken = String(req.body?.token || '').trim();
    const newPassword = String(req.body?.password || '');
    const passCheck = validatePasswordStrength(newPassword);
    if (!passCheck.valid) return res.status(400).json({ error: passCheck.message });
    if (!rawToken) return res.status(400).json({ error: 'Reset token is required.' });

    const newHash = await hashPasswordAsync(newPassword);
    const tokenHash = hashToken(rawToken);
    const result = await withAuthTransaction(async (tx) => {
      const record = (await tx.query<{ id: number; user_id: number; expires_at: string; used_at: string | null }>(
        'SELECT id, user_id, expires_at, used_at FROM password_resets WHERE token_hash = ?', [tokenHash]
      ))[0];
      if (!record || record.used_at || new Date(record.expires_at).getTime() <= Date.now()) return { kind: 'invalid' as const };
      const updated = await tx.execute(
        'UPDATE password_resets SET used_at = ? WHERE id = ? AND used_at IS NULL',
        [new Date().toISOString(), record.id]
      );
      if (updated.affectedRows !== 1) return { kind: 'invalid' as const };
      await tx.execute('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?', [newHash, new Date().toISOString(), record.user_id]);
      await tx.execute('DELETE FROM user_sessions WHERE user_id = ?', [record.user_id]);
      await writeAuthAudit(tx, {
        actorUserId: record.user_id, actorEmail: 'password-reset', action: 'auth.password_reset_completed',
        entityType: 'user', entityId: record.user_id, ipAddress: getClientIp(req),
      });
      return { kind: 'success' as const };
    });
    if (result.kind === 'invalid') return res.status(400).json({ error: 'Reset code is invalid or expired.' });
    return res.json({ ok: true });
  });

  router.post('/auth/change-password', requireAuth, async (req: AuthedRequest, res) => {
    const currentPassword = String(req.body?.currentPassword || '');
    const newPassword = String(req.body?.newPassword || '');
    const passCheck = validatePasswordStrength(newPassword);
    if (!passCheck.valid) return res.status(400).json({ error: passCheck.message });

    const initial = (await getAsyncDb().query<{ password_hash: string }>(
      'SELECT password_hash FROM users WHERE id = ?', [req.user!.id]
    ))[0];
    if (!initial || !(await verifyPasswordAsync(currentPassword, initial.password_hash))) {
      return res.status(400).json({ error: 'Current password is incorrect.' });
    }
    const nextHash = await hashPasswordAsync(newPassword);
    const result = await withAuthTransaction(async (tx) => {
      const current = (await tx.query<{ password_hash: string }>(
        'SELECT password_hash FROM users WHERE id = ?', [req.user!.id]
      ))[0];
      if (!current || current.password_hash !== initial.password_hash) return false;
      await tx.execute('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?', [nextHash, new Date().toISOString(), req.user!.id]);
      await tx.execute('DELETE FROM user_sessions WHERE user_id = ? AND token_hash <> ?', [req.user!.id, req.sessionTokenHash || '']);
      await writeAuthAudit(tx, {
        actorUserId: req.user!.id, actorEmail: req.user!.email, action: 'auth.password_changed',
        entityType: 'user', entityId: req.user!.id, ipAddress: getClientIp(req),
      });
      return true;
    });
    if (!result) return res.status(409).json({ error: 'Password changed in another session. Please sign in again.' });
    return res.json({ ok: true });
  });

  router.delete('/auth/account', requireAuth, async (req: AuthedRequest, res) => {
    if (req.user!.roles.includes('super_admin')) {
      return res.status(403).json({ error: 'Super Admin accounts cannot be self-deleted.' });
    }
    const password = String(req.body?.password || '');
    const initial = (await getAsyncDb().query<{ password_hash: string }>(
      'SELECT password_hash FROM users WHERE id = ?', [req.user!.id]
    ))[0];
    if (!initial || !(await verifyPasswordAsync(password, initial.password_hash))) {
      return res.status(400).json({ error: 'Please confirm your current password to delete your account.' });
    }

    const result = await withAuthTransaction(async (tx) => {
      const current = (await tx.query<{ password_hash: string }>(
        'SELECT password_hash FROM users WHERE id = ?', [req.user!.id]
      ))[0];
      if (!current || current.password_hash !== initial.password_hash) return false;
      await writeAuthAudit(tx, {
        actorUserId: req.user!.id, actorEmail: req.user!.email, action: 'auth.account_deleted',
        entityType: 'user', entityId: req.user!.id, details: 'Student requested account deletion.',
        ipAddress: getClientIp(req),
      });
      await tx.execute('DELETE FROM users WHERE id = ?', [req.user!.id]);
      return true;
    });
    if (!result) return res.status(409).json({ error: 'Account changed in another session. Please sign in again.' });
    return res.json({ ok: true });
  });

  // PUBLIC PORTAL ROUTES (DATABASE-DRIVEN)
  // ---------------------------------------------------------------------------
  router.get('/public/bootstrap', (_req, res) => {
    const db = getDb();
    const settings = getPublicSettingsMap();
    const sections = db
      .prepare('SELECT * FROM homepage_sections WHERE is_active = 1 ORDER BY sort_order ASC')
      .all();

    const categories = db
      .prepare(
        `SELECT c.*,
          (SELECT COUNT(*) FROM exams e WHERE e.category_id = c.id AND e.is_active = 1) as exam_count
         FROM exam_categories c
         WHERE c.is_active = 1
         ORDER BY c.sort_order ASC, c.id ASC`
      )
      .all();

    const popularExams = db
      .prepare(
        `SELECT e.*, c.slug as category_slug, c.name_en as category_name_en, c.name_hi as category_name_hi,
          (SELECT COUNT(*) FROM subjects s WHERE s.exam_id = e.id AND s.is_active = 1) as subject_count,
          (SELECT COUNT(*) FROM topics t INNER JOIN subjects s ON s.id = t.subject_id WHERE s.exam_id = e.id AND t.is_active = 1) as topic_count
         FROM exams e
         INNER JOIN exam_categories c ON c.id = e.category_id
         WHERE e.is_active = 1 AND e.is_popular = 1
         ORDER BY e.id ASC
         LIMIT 9`
      )
      .all();

    const upcomingExams = db
      .prepare(
        `SELECT e.*, c.name_en as category_name_en, c.name_hi as category_name_hi
         FROM exams e
         INNER JOIN exam_categories c ON c.id = e.category_id
         WHERE e.is_active = 1 AND e.upcoming_date IS NOT NULL
         ORDER BY e.upcoming_date ASC
         LIMIT 6`
      )
      .all();

    const instructors = db
      .prepare('SELECT * FROM instructors WHERE is_featured = 1 ORDER BY sort_order ASC')
      .all();
    const rawTestimonials = db
      .prepare('SELECT * FROM testimonials WHERE is_active = 1 ORDER BY sort_order ASC, id ASC')
      .all() as Array<Record<string, unknown>>;

    let courseLookup = new Map<string, { title_en: string; title_hi: string; thumbnail_url: string }>();
    try {
      const hasCoursesTable = db
        .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='courses'")
        .get();
      if (hasCoursesTable) {
        const courseRows = db
          .prepare("SELECT slug, title_en, title_hi, thumbnail_url FROM courses WHERE status = 'published'")
          .all() as Array<{ slug: string; title_en: string; title_hi: string; thumbnail_url: string }>;
        courseLookup = new Map(courseRows.map((c) => [c.slug, c]));
      }
    } catch {
      courseLookup = new Map();
    }

    const testimonials = rawTestimonials.map((row) => {
      const slug = typeof row.course_slug === 'string' ? row.course_slug.trim() : '';
      const matched = slug ? courseLookup.get(slug) : undefined;
      return {
        ...row,
        course_title_en:
          (typeof row.course_title_en === 'string' && row.course_title_en.trim()) ||
          matched?.title_en ||
          '',
        course_title_hi:
          (typeof row.course_title_hi === 'string' && row.course_title_hi.trim()) ||
          matched?.title_hi ||
          '',
        course_image_url:
          (typeof row.course_image_url === 'string' && row.course_image_url.trim()) ||
          matched?.thumbnail_url ||
          '',
      };
    });
    const faqs = db.prepare('SELECT * FROM faqs WHERE is_active = 1 ORDER BY sort_order ASC').all();
    const catalogPreviews = db
      .prepare('SELECT * FROM catalog_previews WHERE is_active = 1 ORDER BY sort_order ASC, id ASC')
      .all();
    const pages = db
      .prepare(
        `SELECT slug, page_type, title_en, title_hi, excerpt_en, excerpt_hi
         FROM pages WHERE is_published = 1 ORDER BY id ASC`
      )
      .all();

    const stats = {
      categories: (db.prepare('SELECT COUNT(*) as c FROM exam_categories WHERE is_active = 1').get() as { c: number }).c,
      exams: (db.prepare('SELECT COUNT(*) as c FROM exams WHERE is_active = 1').get() as { c: number }).c,
      subjects: (db.prepare('SELECT COUNT(*) as c FROM subjects WHERE is_active = 1').get() as { c: number }).c,
      topics: (db.prepare('SELECT COUNT(*) as c FROM topics WHERE is_active = 1').get() as { c: number }).c,
      instructors: (db.prepare('SELECT COUNT(*) as c FROM instructors').get() as { c: number }).c,
      students: (
        db
          .prepare(
            `SELECT COUNT(DISTINCT u.id) as c FROM users u
             INNER JOIN user_roles ur ON ur.user_id = u.id
             INNER JOIN roles r ON r.id = ur.role_id
             WHERE r.slug = 'student'`
          )
          .get() as { c: number }
      ).c,
    };

    res.json({
      settings,
      sections,
      categories,
      popularExams,
      upcomingExams,
      instructors,
      testimonials,
      faqs,
      catalogPreviews,
      pages,
      stats,
    });
  });

  router.get('/public/exams', (req, res) => {
    const db = getDb();
    const q = String(req.query.q || '').trim().toLowerCase();
    const categorySlug = String(req.query.category || '').trim().toLowerCase();
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 12));
    const offset = (page - 1) * limit;

    const where: string[] = ['e.is_active = 1', 'c.is_active = 1'];
    const params: (string | number)[] = [];

    if (categorySlug && categorySlug !== 'all') {
      where.push('c.slug = ?');
      params.push(categorySlug);
    }
    if (q) {
      where.push(
        '(LOWER(e.name_en) LIKE ? OR LOWER(e.name_hi) LIKE ? OR LOWER(e.description_en) LIKE ? OR LOWER(c.name_en) LIKE ?)'
      );
      const pattern = `%${q}%`;
      params.push(pattern, pattern, pattern, pattern);
    }

    const whereSql = where.join(' AND ');
    const total = (
      db
        .prepare(
          `SELECT COUNT(*) as c FROM exams e INNER JOIN exam_categories c ON c.id = e.category_id WHERE ${whereSql}`
        )
        .get(...params) as { c: number }
    ).c;

    const items = db
      .prepare(
        `SELECT e.*, c.slug as category_slug, c.name_en as category_name_en, c.name_hi as category_name_hi,
          (SELECT COUNT(*) FROM subjects s WHERE s.exam_id = e.id AND s.is_active = 1) as subject_count,
          (SELECT COUNT(*) FROM topics t INNER JOIN subjects s ON s.id = t.subject_id WHERE s.exam_id = e.id AND t.is_active = 1) as topic_count
         FROM exams e
         INNER JOIN exam_categories c ON c.id = e.category_id
         WHERE ${whereSql}
         ORDER BY e.is_popular DESC, e.id ASC
         LIMIT ? OFFSET ?`
      )
      .all(...params, limit, offset);

    res.json({
      items,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  });

  router.get('/public/exams/:slug', (req, res) => {
    const db = getDb();
    const slug = sanitizeSlug(req.params.slug);
    const exam = db
      .prepare(
        `SELECT e.*, c.slug as category_slug, c.name_en as category_name_en, c.name_hi as category_name_hi
         FROM exams e
         INNER JOIN exam_categories c ON c.id = e.category_id
         WHERE e.slug = ? AND e.is_active = 1`
      )
      .get(slug) as Record<string, unknown> | undefined;

    if (!exam) {
      return res.status(404).json({ error: 'Examination not found.' });
    }

    const subjects = db
      .prepare('SELECT * FROM subjects WHERE exam_id = ? AND is_active = 1 ORDER BY sort_order ASC, id ASC')
      .all(exam.id as number) as Array<Record<string, unknown>>;

    const getTopics = db.prepare(
      'SELECT * FROM topics WHERE subject_id = ? AND is_active = 1 ORDER BY sort_order ASC, id ASC'
    );

    const syllabus = subjects.map((subj) => ({
      ...subj,
      topics: getTopics.all(subj.id as number),
    }));

    let linkedCourses: Array<Record<string, unknown>> = [];
    let linkedTestSeries: Array<Record<string, unknown>> = [];
    try {
      linkedCourses = db
        .prepare(
          `SELECT id, slug, title_en, title_hi, short_description_en, short_description_hi,
                  thumbnail_url, course_type, price_inr, discount_price_inr, duration_label, language, level
           FROM courses
           WHERE exam_id = ? AND status = 'published'
             AND (scheduled_publish_at IS NULL OR scheduled_publish_at <= datetime('now'))
           ORDER BY is_featured DESC, id ASC LIMIT 6`
        )
        .all(exam.id as number) as Array<Record<string, unknown>>;
    } catch {
      linkedCourses = [];
    }
    try {
      linkedTestSeries = db
        .prepare(
          `SELECT ts.id, ts.slug, ts.title_en, ts.title_hi, ts.is_paid, ts.price_inr, ts.discount_price_inr, ts.language,
                  (SELECT COUNT(*) FROM tests t WHERE t.test_series_id = ts.id AND t.is_published = 1) as test_count
           FROM test_series ts
           WHERE ts.exam_id = ? AND ts.status = 'published'
           ORDER BY ts.sort_order ASC, ts.id ASC LIMIT 6`
        )
        .all(exam.id as number) as Array<Record<string, unknown>>;
    } catch {
      linkedTestSeries = [];
    }

    const siteUrl = (process.env.APP_URL || 'https://taiyaridesk.in').replace(/\/+$/, '');
    const seo = {
      canonicalUrl: `${siteUrl}/exams/${slug}`,
      metaTitle: `${exam.name_en} Syllabus, Courses & Mock Tests | TaiyariDesk`,
      metaDescription: String(exam.description_en || ''),
      jsonLd: buildExamJsonLd({
        title: String(exam.name_en),
        description: String(exam.description_en || ''),
        slug,
        conductingBody: String(exam.conducting_body || ''),
        siteUrl,
      }),
      breadcrumbs: [
        { label: 'Home', path: '/' },
        { label: 'Exams', path: '/exams' },
        { label: String(exam.name_en), path: `/exams/${slug}` },
      ],
    };

    return res.json({ exam, syllabus, linkedCourses, linkedTestSeries, seo });
  });

  // Public canonical Subject Directory (deduplicated across exams by slug)
  router.get('/public/subjects', (_req, res) => {
    const db = getDb();
    const rows = db
      .prepare(
        `SELECT s.id, s.slug, s.subject_code, s.name_en, s.name_hi, s.description_en, s.description_hi,
                s.icon_name, s.image_url, s.exam_id, e.slug as exam_slug, e.name_en as exam_name_en,
                (SELECT COUNT(*) FROM topics t WHERE t.subject_id = s.id AND t.is_active = 1) as topic_count
         FROM subjects s
         INNER JOIN exams e ON e.id = s.exam_id
         WHERE s.is_active = 1 AND e.is_active = 1
         ORDER BY s.sort_order ASC, s.name_en ASC`
      )
      .all() as Array<Record<string, unknown>>;

    const bySlug = new Map<string, {
      id: number;
      slug: string;
      subject_code: string;
      name_en: string;
      name_hi: string;
      description_en: string;
      description_hi: string;
      icon_name: string;
      image_url: string;
      exam_count: number;
      topic_count: number;
      exams: Array<{ id: number; slug: string; name_en: string }>;
      course_count: number;
      test_series_count: number;
    }>();

    for (const r of rows) {
      const slug = String(r.slug);
      const existing = bySlug.get(slug);
      const examItem = { id: Number(r.exam_id), slug: String(r.exam_slug), name_en: String(r.exam_name_en) };
      if (!existing) {
        bySlug.set(slug, {
          id: Number(r.id),
          slug,
          subject_code: String(r.subject_code || ''),
          name_en: String(r.name_en),
          name_hi: String(r.name_hi),
          description_en: String(r.description_en || ''),
          description_hi: String(r.description_hi || ''),
          icon_name: String(r.icon_name || 'BookOpen'),
          image_url: String(r.image_url || ''),
          exam_count: 1,
          topic_count: Number(r.topic_count || 0),
          exams: [examItem],
          course_count: 0,
          test_series_count: 0,
        });
      } else {
        existing.topic_count += Number(r.topic_count || 0);
        if (!existing.exams.some((x) => x.id === examItem.id)) {
          existing.exams.push(examItem);
          existing.exam_count += 1;
        }
      }
    }

    // Count linked courses & test series per canonical slug
    for (const entry of bySlug.values()) {
      try {
        entry.course_count = (
          db
            .prepare(
              `SELECT COUNT(DISTINCT c.id) as c
               FROM courses c
               INNER JOIN course_subject_links csl ON csl.course_id = c.id
               INNER JOIN subjects s ON s.id = csl.subject_id
               WHERE s.slug = ? AND c.status = 'published'`
            )
            .get(entry.slug) as { c: number }
        ).c;
      } catch {
        entry.course_count = 0;
      }
      try {
        entry.test_series_count = (
          db
            .prepare(
              `SELECT COUNT(DISTINCT ts.id) as c
               FROM test_series ts
               INNER JOIN subjects s ON s.id = ts.subject_id
               WHERE s.slug = ? AND ts.status = 'published'`
            )
            .get(entry.slug) as { c: number }
        ).c;
      } catch {
        entry.test_series_count = 0;
      }
    }

    return res.json({ subjects: Array.from(bySlug.values()) });
  });

  router.get('/public/subjects/:slug', (req, res) => {
    const db = getDb();
    const slug = sanitizeSlug(req.params.slug);
    const matchingRows = db
      .prepare(
        `SELECT s.*, e.slug as exam_slug, e.name_en as exam_name_en, e.name_hi as exam_name_hi
         FROM subjects s
         INNER JOIN exams e ON e.id = s.exam_id
         WHERE s.slug = ? AND s.is_active = 1
         ORDER BY s.sort_order ASC, s.id ASC`
      )
      .all(slug) as Array<Record<string, unknown>>;

    if (matchingRows.length === 0) {
      return res.status(404).json({ error: 'Subject not found.' });
    }

    const primary = matchingRows[0];
    const subjectIds = matchingRows.map((r) => Number(r.id));
    const placeholders = subjectIds.map(() => '?').join(',');

    const topics = db
      .prepare(
        `SELECT t.*, s.exam_id, e.name_en as exam_name_en, e.slug as exam_slug
         FROM topics t
         INNER JOIN subjects s ON s.id = t.subject_id
         INNER JOIN exams e ON e.id = s.exam_id
         WHERE t.subject_id IN (${placeholders}) AND t.is_active = 1
         ORDER BY t.sort_order ASC, t.id ASC`
      )
      .all(...subjectIds);

    let courses: Array<Record<string, unknown>> = [];
    let testSeries: Array<Record<string, unknown>> = [];
    try {
      courses = db
        .prepare(
          `SELECT DISTINCT c.id, c.slug, c.title_en, c.title_hi, c.short_description_en, c.short_description_hi,
                  c.thumbnail_url, c.course_type, c.price_inr, c.discount_price_inr, c.duration_label, c.language, c.level,
                  (SELECT COUNT(*) FROM lessons l WHERE l.course_id = c.id AND l.status = 'published') as lesson_count
           FROM courses c
           LEFT JOIN course_subject_links csl ON csl.course_id = c.id
           WHERE c.status = 'published'
             AND (c.scheduled_publish_at IS NULL OR c.scheduled_publish_at <= datetime('now'))
             AND (csl.subject_id IN (${placeholders}) OR c.exam_id IN (SELECT exam_id FROM subjects WHERE id IN (${placeholders})))
           ORDER BY c.is_featured DESC, c.id ASC LIMIT 12`
        )
        .all(...subjectIds, ...subjectIds) as Array<Record<string, unknown>>;
    } catch {
      courses = [];
    }
    try {
      testSeries = db
        .prepare(
          `SELECT DISTINCT ts.*, e.name_en as exam_name_en, e.name_hi as exam_name_hi,
                  (SELECT COUNT(*) FROM tests t WHERE t.test_series_id = ts.id AND t.is_published = 1) as test_count
           FROM test_series ts
           INNER JOIN exams e ON e.id = ts.exam_id
           WHERE ts.status = 'published'
             AND (ts.subject_id IN (${placeholders}) OR ts.exam_id IN (SELECT exam_id FROM subjects WHERE id IN (${placeholders})))
           ORDER BY ts.sort_order ASC, ts.id ASC LIMIT 12`
        )
        .all(...subjectIds, ...subjectIds) as Array<Record<string, unknown>>;
    } catch {
      testSeries = [];
    }

    const siteUrl = (process.env.APP_URL || 'https://taiyaridesk.in').replace(/\/+$/, '');
    const seo = {
      canonicalUrl: `${siteUrl}/subjects/${slug}`,
      metaTitle: `${primary.name_en} Notes, Courses & Test Series | TaiyariDesk`,
      metaDescription: String(primary.description_en || ''),
      jsonLd: buildSubjectJsonLd({
        title: String(primary.name_en),
        description: String(primary.description_en || ''),
        slug,
        siteUrl,
      }),
      breadcrumbs: [
        { label: 'Home', path: '/' },
        { label: 'Subjects', path: '/exams' },
        { label: String(primary.name_en), path: `/subjects/${slug}` },
      ],
    };

    return res.json({
      subject: primary,
      exams: matchingRows.map((r) => ({
        id: Number(r.exam_id),
        slug: String(r.exam_slug),
        name_en: String(r.exam_name_en),
        name_hi: String(r.exam_name_hi),
      })),
      topics,
      courses,
      testSeries,
      seo,
    });
  });

  // Unified XML Sitemap covering published courses, test series, active exams & subjects
  router.get('/public/sitemap.xml', (_req, res) => {
    const db = getDb();
    const base = (process.env.APP_URL || 'https://taiyaridesk.in').replace(/\/+$/, '');
    const entries: Array<{ loc: string; lastmod?: string; changefreq?: string; priority?: string }> = [
      { loc: `${base}/`, changefreq: 'daily', priority: '1.0' },
      { loc: `${base}/courses`, changefreq: 'daily', priority: '0.9' },
      { loc: `${base}/test-series`, changefreq: 'daily', priority: '0.9' },
      { loc: `${base}/exams`, changefreq: 'weekly', priority: '0.9' },
      { loc: `${base}/store`, changefreq: 'weekly', priority: '0.8' },
    ];
    try {
      const courses = db
        .prepare(
          `SELECT slug, updated_at FROM courses
           WHERE status = 'published' AND (scheduled_publish_at IS NULL OR scheduled_publish_at <= datetime('now'))`
        )
        .all() as Array<{ slug: string; updated_at: string }>;
      for (const c of courses) {
        entries.push({ loc: `${base}/courses/${c.slug}`, lastmod: (c.updated_at || '').slice(0, 10) || undefined, changefreq: 'weekly', priority: '0.8' });
      }
    } catch { /* ignore */ }
    try {
      const series = db
        .prepare("SELECT slug, COALESCE(NULLIF(updated_at, ''), created_at) as lastmod FROM test_series WHERE status = 'published'")
        .all() as Array<{ slug: string; lastmod: string }>;
      for (const ts of series) {
        entries.push({ loc: `${base}/test-series/${ts.slug}`, lastmod: (ts.lastmod || '').slice(0, 10) || undefined, changefreq: 'weekly', priority: '0.8' });
      }
    } catch { /* ignore */ }
    try {
      const exams = db.prepare('SELECT slug, updated_at FROM exams WHERE is_active = 1').all() as Array<{ slug: string; updated_at: string }>;
      for (const e of exams) {
        entries.push({ loc: `${base}/exams/${e.slug}`, lastmod: (e.updated_at || '').slice(0, 10) || undefined, changefreq: 'monthly', priority: '0.7' });
      }
    } catch { /* ignore */ }
    try {
      const subjects = db.prepare('SELECT DISTINCT slug FROM subjects WHERE is_active = 1').all() as Array<{ slug: string }>;
      for (const s of subjects) {
        entries.push({ loc: `${base}/subjects/${s.slug}`, changefreq: 'monthly', priority: '0.6' });
      }
    } catch { /* ignore */ }
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.send(buildSitemapXml(entries));
  });

  router.get('/public/pages/:slug', (req, res) => {
    const db = getDb();
    const slug = sanitizeSlug(req.params.slug);
    const page = db
      .prepare('SELECT * FROM pages WHERE slug = ? AND is_published = 1')
      .get(slug);
    if (!page) {
      return res.status(404).json({ error: 'Page not found.' });
    }
    return res.json({ page });
  });

  router.post('/public/contact', contactRateLimit, (req, res) => {
    const name = String(req.body?.name || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const phone = String(req.body?.phone || '').trim().slice(0, 20);
    const examInterest = String(req.body?.exam_interest || '').trim().slice(0, 100);
    const message = String(req.body?.message || '').trim();

    if (name.length < 2 || !validateEmail(email) || message.length < 10) {
      return res.status(400).json({
        error: 'Please enter your name, a valid email address, and a message of at least 10 characters.',
      });
    }

    const db = getDb();
    db.prepare(
      `INSERT INTO contact_messages (name, email, phone, exam_interest, message) VALUES (?, ?, ?, ?, ?)`
    ).run(name.slice(0, 100), email, phone, examInterest, message.slice(0, 2000));

    return res.status(201).json({ ok: true });
  });

  // ---------------------------------------------------------------------------
  // STUDENT DASHBOARD ROUTES
  // ---------------------------------------------------------------------------
  router.get('/student/dashboard', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const userId = req.user!.id;

    let profile = db
      .prepare('SELECT * FROM student_profiles WHERE user_id = ?')
      .get(userId) as Record<string, unknown> | undefined;
    if (!profile) {
      db.prepare('INSERT INTO student_profiles (user_id) VALUES (?)').run(userId);
      profile = db.prepare('SELECT * FROM student_profiles WHERE user_id = ?').get(userId) as Record<
        string,
        unknown
      >;
    }

    let targetExam = null;
    if (profile.target_exam_id) {
      targetExam = db
        .prepare(
          `SELECT e.*, c.name_en as category_name_en, c.name_hi as category_name_hi,
            (SELECT COUNT(*) FROM subjects s WHERE s.exam_id = e.id AND s.is_active = 1) as subject_count,
            (SELECT COUNT(*) FROM topics t INNER JOIN subjects s ON s.id = t.subject_id WHERE s.exam_id = e.id AND t.is_active = 1) as topic_count
           FROM exams e
           INNER JOIN exam_categories c ON c.id = e.category_id
           WHERE e.id = ?`
        )
        .get(profile.target_exam_id as number);
    }

    const allExams = db
      .prepare('SELECT id, slug, name_en, name_hi FROM exams WHERE is_active = 1 ORDER BY name_en ASC')
      .all();
    const upcomingExams = db
      .prepare(
        `SELECT e.id, e.slug, e.name_en, e.name_hi, e.upcoming_date, e.conducting_body
         FROM exams e WHERE e.is_active = 1 AND e.upcoming_date IS NOT NULL
         ORDER BY e.upcoming_date ASC LIMIT 5`
      )
      .all();
    const notifications = db
      .prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 15')
      .all(userId);
    const tickets = db
      .prepare('SELECT * FROM support_tickets WHERE user_id = ? ORDER BY id DESC LIMIT 20')
      .all(userId);

    res.json({
      user: req.user,
      profile,
      targetExam,
      allExams,
      upcomingExams,
      notifications,
      tickets,
      phaseModules: {
        enrolledCoursesCount: 0,
        attemptedTestsCount: 0,
        purchasedPdfsCount: 0,
        certificatesCount: 0,
      },
    });
  });

  router.put('/student/profile', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const userId = req.user!.id;
    const name = String(req.body?.name || '').trim();
    const phone = String(req.body?.phone || '').trim().slice(0, 20);
    const preferredLocale = req.body?.preferred_locale === 'hi' ? 'hi' : 'en';
    const city = String(req.body?.city || '').trim().slice(0, 80);
    const state = String(req.body?.state || '').trim().slice(0, 80);
    const qualification = String(req.body?.qualification || '').trim().slice(0, 100);
    const bio = String(req.body?.bio || '').trim().slice(0, 400);
    const rawExamId = req.body?.target_exam_id ? Number(req.body.target_exam_id) : null;

    if (name.length < 2 || name.length > 100) {
      return res.status(400).json({ error: 'Name must be between 2 and 100 characters.' });
    }

    let targetExamId: number | null = null;
    if (rawExamId) {
      const ex = db.prepare('SELECT id FROM exams WHERE id = ?').get(rawExamId) as { id: number } | undefined;
      if (ex) targetExamId = ex.id;
    }

    db.exec('BEGIN');
    try {
      db.prepare(
        `UPDATE users SET name = ?, phone = ?, preferred_locale = ?, updated_at = datetime('now') WHERE id = ?`
      ).run(name, phone, preferredLocale, userId);

      db.prepare(
        `INSERT INTO student_profiles (user_id, target_exam_id, city, state, qualification, bio, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
         ON CONFLICT(user_id) DO UPDATE SET
           target_exam_id = excluded.target_exam_id,
           city = excluded.city,
           state = excluded.state,
           qualification = excluded.qualification,
           bio = excluded.bio,
           updated_at = datetime('now')`
      ).run(userId, targetExamId, city, state, qualification, bio);

      db.exec('COMMIT');
      return res.json({ ok: true, user: loadUserWithRbac(userId) });
    } catch {
      db.exec('ROLLBACK');
      return res.status(500).json({ error: 'Failed to update profile.' });
    }
  });

  router.post('/student/tickets', requireAuth, (req: AuthedRequest, res) => {
    const subject = String(req.body?.subject || '').trim();
    const category = String(req.body?.category || 'General').trim().slice(0, 40);
    const message = String(req.body?.message || '').trim();

    if (subject.length < 4 || message.length < 10) {
      return res.status(400).json({ error: 'Please provide a subject and detailed message (min 10 chars).' });
    }

    const db = getDb();
    const ins = db
      .prepare(
        `INSERT INTO support_tickets (user_id, subject, category, message, status)
         VALUES (?, ?, ?, ?, 'Open')`
      )
      .run(req.user!.id, subject.slice(0, 150), category, message.slice(0, 2000));

    const ticket = db.prepare('SELECT * FROM support_tickets WHERE id = ?').get(Number(ins.lastInsertRowid));
    return res.status(201).json({ ticket });
  });

  router.post('/student/notifications/:id/read', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?').run(id, req.user!.id);
    return res.json({ ok: true });
  });

  // ---------------------------------------------------------------------------
  // ADMIN DASHBOARD ROUTES (SERVER-SIDE RBAC ENFORCED)
  // ---------------------------------------------------------------------------
  router.get('/admin/overview', requirePermission('dashboard.view'), (_req, res) => {
    const db = getDb();
    const metrics = {
      totalUsers: (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c,
      activeUsers: (db.prepare(`SELECT COUNT(*) as c FROM users WHERE status = 'active'`).get() as { c: number }).c,
      totalStudents: (
        db
          .prepare(
            `SELECT COUNT(DISTINCT ur.user_id) as c FROM user_roles ur INNER JOIN roles r ON r.id = ur.role_id WHERE r.slug = 'student'`
          )
          .get() as { c: number }
      ).c,
      totalInstructors: (db.prepare('SELECT COUNT(*) as c FROM instructors').get() as { c: number }).c,
      totalCategories: (db.prepare('SELECT COUNT(*) as c FROM exam_categories').get() as { c: number }).c,
      totalExams: (db.prepare('SELECT COUNT(*) as c FROM exams').get() as { c: number }).c,
      totalSubjects: (db.prepare('SELECT COUNT(*) as c FROM subjects').get() as { c: number }).c,
      totalTopics: (db.prepare('SELECT COUNT(*) as c FROM topics').get() as { c: number }).c,
      totalPages: (db.prepare('SELECT COUNT(*) as c FROM pages').get() as { c: number }).c,
      openTickets: (db.prepare(`SELECT COUNT(*) as c FROM support_tickets WHERE status = 'Open'`).get() as { c: number }).c,
      contactMessages: (db.prepare('SELECT COUNT(*) as c FROM contact_messages').get() as { c: number }).c,
      auditLogsCount: (db.prepare('SELECT COUNT(*) as c FROM audit_logs').get() as { c: number }).c,
    };

    const roleBreakdown = db
      .prepare(
        `SELECT r.slug, r.name_en, r.name_hi, COUNT(ur.user_id) as user_count
         FROM roles r
         LEFT JOIN user_roles ur ON ur.role_id = r.id
         GROUP BY r.id
         ORDER BY r.id ASC`
      )
      .all();

    const recentAuditLogs = db
      .prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 8')
      .all();

    const recentTickets = db
      .prepare(
        `SELECT t.*, u.name as user_name, u.email as user_email
         FROM support_tickets t
         INNER JOIN users u ON u.id = t.user_id
         ORDER BY t.id DESC LIMIT 6`
      )
      .all();

    res.json({ metrics, roleBreakdown, recentAuditLogs, recentTickets });
  });

  // Users CRUD
  router.get('/admin/users', requirePermission(['users.view', 'users.manage']), (req, res) => {
    const db = getDb();
    const q = String(req.query.q || '').trim().toLowerCase();
    const roleSlug = String(req.query.role || '').trim();
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 10));
    const offset = (page - 1) * limit;

    const where: string[] = ['1=1'];
    const params: (string | number)[] = [];

    if (q) {
      where.push('(LOWER(u.name) LIKE ? OR LOWER(u.email) LIKE ? OR LOWER(u.phone) LIKE ?)');
      const pat = `%${q}%`;
      params.push(pat, pat, pat);
    }
    if (roleSlug && roleSlug !== 'all') {
      where.push(
        'EXISTS (SELECT 1 FROM user_roles ur2 INNER JOIN roles r2 ON r2.id = ur2.role_id WHERE ur2.user_id = u.id AND r2.slug = ?)'
      );
      params.push(roleSlug);
    }

    const whereSql = where.join(' AND ');
    const total = (db.prepare(`SELECT COUNT(*) as c FROM users u WHERE ${whereSql}`).get(...params) as { c: number }).c;

    const rows = db
      .prepare(
        `SELECT u.id, u.name, u.email, u.phone, u.preferred_locale, u.status, u.email_verified_at, u.created_at
         FROM users u
         WHERE ${whereSql}
         ORDER BY u.id DESC
         LIMIT ? OFFSET ?`
      )
      .all(...params, limit, offset) as Array<Record<string, unknown>>;

    const getUserRoles = db.prepare(
      `SELECT r.id, r.slug, r.name_en, r.name_hi FROM roles r INNER JOIN user_roles ur ON ur.role_id = r.id WHERE ur.user_id = ?`
    );

    const items = rows.map((u) => ({
      ...u,
      roles: getUserRoles.all(u.id as number),
    }));

    res.json({
      items,
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    });
  });

  router.post('/admin/users', requirePermission('users.manage'), (req: AuthedRequest, res) => {
    const { name, email, phone, password, roleSlugs } = req.body || {};
    const cleanName = String(name || '').trim();
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanPhone = String(phone || '').trim().slice(0, 20);
    const cleanPass = String(password || '');
    const rolesList: string[] = Array.isArray(roleSlugs) && roleSlugs.length > 0 ? roleSlugs : ['student'];

    if (cleanName.length < 2 || !validateEmail(cleanEmail)) {
      return res.status(400).json({ error: 'Valid name and email are required.' });
    }
    const passCheck = validatePasswordStrength(cleanPass);
    if (!passCheck.valid) {
      return res.status(400).json({ error: passCheck.message });
    }
    if (rolesList.includes('super_admin') && !req.user!.roles.includes('super_admin')) {
      return res.status(403).json({ error: 'Only Super Admin can assign the Super Admin role.' });
    }

    const db = getDb();
    if (db.prepare('SELECT id FROM users WHERE email = ?').get(cleanEmail)) {
      return res.status(409).json({ error: 'Email already exists.' });
    }

    try {
      db.exec('BEGIN IMMEDIATE');
      const ins = db
        .prepare(
          `INSERT INTO users (name, email, phone, password_hash, status, email_verified_at)
           VALUES (?, ?, ?, ?, 'active', datetime('now'))`
        )
        .run(cleanName, cleanEmail, cleanPhone, hashPassword(cleanPass));
      const userId = Number(ins.lastInsertRowid);

      const getRole = db.prepare('SELECT id FROM roles WHERE slug = ?');
      const addRole = db.prepare('INSERT OR IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)');
      for (const slug of rolesList) {
        const r = getRole.get(String(slug)) as { id: number } | undefined;
        if (r) addRole.run(userId, r.id);
      }

      logAudit(db, {
        actorUserId: req.user!.id,
        actorEmail: req.user!.email,
        action: 'user.created',
        entityType: 'user',
        entityId: userId,
        details: `Created ${cleanEmail} with roles: ${rolesList.join(', ')}`,
        ipAddress: getClientIp(req),
      });
      db.exec('COMMIT');
      return res.status(201).json({ id: userId });
    } catch {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore
      }
      return res.status(500).json({ error: 'Failed to create user.' });
    }
  });

  router.put('/admin/users/:id', requirePermission('users.manage'), (req: AuthedRequest, res) => {
    const targetId = Number(req.params.id);
    const { status, roleSlugs, verifyEmail } = req.body || {};
    const db = getDb();
    const target = loadUserWithRbac(targetId);
    if (!target) {
      return res.status(404).json({ error: 'User not found.' });
    }
    if (target.roles.includes('super_admin') && !req.user!.roles.includes('super_admin')) {
      return res.status(403).json({ error: 'Only Super Admin can modify a Super Admin account.' });
    }

    db.exec('BEGIN IMMEDIATE');
    try {
      if (status === 'active' || status === 'suspended') {
        if (targetId === req.user!.id && status === 'suspended') {
          db.exec('ROLLBACK');
          return res.status(400).json({ error: 'You cannot suspend your own active account.' });
        }
        db.prepare(`UPDATE users SET status = ?, updated_at = datetime('now') WHERE id = ?`).run(status, targetId);
      }
      if (verifyEmail === true) {
        db.prepare(`UPDATE users SET email_verified_at = datetime('now') WHERE id = ?`).run(targetId);
      }
      if (Array.isArray(roleSlugs) && roleSlugs.length > 0) {
        if (roleSlugs.includes('super_admin') && !req.user!.roles.includes('super_admin')) {
          db.exec('ROLLBACK');
          return res.status(403).json({ error: 'Only Super Admin can grant Super Admin privileges.' });
        }
        if (targetId === req.user!.id && target.roles.includes('super_admin') && !roleSlugs.includes('super_admin')) {
          db.exec('ROLLBACK');
          return res.status(400).json({ error: 'You cannot remove your own Super Admin role.' });
        }
        db.prepare('DELETE FROM user_roles WHERE user_id = ?').run(targetId);
        const getRole = db.prepare('SELECT id FROM roles WHERE slug = ?');
        const addRole = db.prepare('INSERT OR IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)');
        for (const s of roleSlugs) {
          const r = getRole.get(String(s)) as { id: number } | undefined;
          if (r) addRole.run(targetId, r.id);
        }
      }

      logAudit(db, {
        actorUserId: req.user!.id,
        actorEmail: req.user!.email,
        action: 'user.updated',
        entityType: 'user',
        entityId: targetId,
        details: `Updated user ${target.email}`,
        ipAddress: getClientIp(req),
      });
      db.exec('COMMIT');
      return res.json({ ok: true });
    } catch {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore
      }
      return res.status(500).json({ error: 'Failed to update user.' });
    }
  });

  // Roles & Permissions CRUD
  router.get('/admin/roles', requirePermission(['roles.view', 'roles.manage']), (_req, res) => {
    const db = getDb();
    const roles = db.prepare('SELECT * FROM roles ORDER BY id ASC').all() as Array<Record<string, unknown>>;
    const permissions = db.prepare('SELECT * FROM permissions ORDER BY module ASC, id ASC').all();
    const getPerms = db.prepare(
      `SELECT p.slug FROM permissions p INNER JOIN role_permissions rp ON rp.permission_id = p.id WHERE rp.role_id = ?`
    );
    const getCount = db.prepare('SELECT COUNT(*) as c FROM user_roles WHERE role_id = ?');

    const enriched = roles.map((r) => ({
      ...r,
      permissions: (getPerms.all(r.id as number) as Array<{ slug: string }>).map((x) => x.slug),
      user_count: (getCount.get(r.id as number) as { c: number }).c,
    }));

    res.json({ roles: enriched, permissions });
  });

  router.post('/admin/roles', requirePermission('roles.manage'), (req: AuthedRequest, res) => {
    const nameEn = String(req.body?.name_en || '').trim();
    const nameHi = String(req.body?.name_hi || nameEn).trim();
    const description = String(req.body?.description || '').trim();
    const slug = sanitizeSlug(req.body?.slug || nameEn).replace(/-/g, '_');
    const permSlugs: string[] = Array.isArray(req.body?.permissions) ? req.body.permissions : [];

    if (nameEn.length < 2 || !slug) {
      return res.status(400).json({ error: 'Role name and valid slug are required.' });
    }
    const db = getDb();
    if (db.prepare('SELECT id FROM roles WHERE slug = ?').get(slug)) {
      return res.status(409).json({ error: 'A role with this slug already exists.' });
    }

    db.exec('BEGIN IMMEDIATE');
    try {
      const ins = db
        .prepare('INSERT INTO roles (slug, name_en, name_hi, description, is_system) VALUES (?, ?, ?, ?, 0)')
        .run(slug, nameEn, nameHi, description);
      const roleId = Number(ins.lastInsertRowid);
      const getPerm = db.prepare('SELECT id FROM permissions WHERE slug = ?');
      const addPerm = db.prepare('INSERT OR IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)');
      for (const ps of permSlugs) {
        const p = getPerm.get(String(ps)) as { id: number } | undefined;
        if (p) addPerm.run(roleId, p.id);
      }
      logAudit(db, {
        actorUserId: req.user!.id,
        actorEmail: req.user!.email,
        action: 'role.created',
        entityType: 'role',
        entityId: roleId,
        details: `Created role ${slug} (${permSlugs.length} permissions)`,
        ipAddress: getClientIp(req),
      });
      db.exec('COMMIT');
      return res.status(201).json({ id: roleId, slug });
    } catch {
      db.exec('ROLLBACK');
      return res.status(500).json({ error: 'Failed to create role.' });
    }
  });

  router.put('/admin/roles/:id/permissions', requirePermission('roles.manage'), (req: AuthedRequest, res) => {
    const roleId = Number(req.params.id);
    const permSlugs: string[] = Array.isArray(req.body?.permissions) ? req.body.permissions : [];
    const db = getDb();
    const role = db.prepare('SELECT id, slug FROM roles WHERE id = ?').get(roleId) as
      | { id: number; slug: string }
      | undefined;
    if (!role) return res.status(404).json({ error: 'Role not found.' });
    if (role.slug === 'super_admin') {
      return res.status(400).json({ error: 'Super Admin always retains all permissions.' });
    }

    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare('DELETE FROM role_permissions WHERE role_id = ?').run(roleId);
      const getPerm = db.prepare('SELECT id FROM permissions WHERE slug = ?');
      const addPerm = db.prepare('INSERT OR IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)');
      for (const ps of permSlugs) {
        const p = getPerm.get(String(ps)) as { id: number } | undefined;
        if (p) addPerm.run(roleId, p.id);
      }
      logAudit(db, {
        actorUserId: req.user!.id,
        actorEmail: req.user!.email,
        action: 'role.permissions_updated',
        entityType: 'role',
        entityId: roleId,
        details: `Updated permissions for ${role.slug}`,
        ipAddress: getClientIp(req),
      });
      db.exec('COMMIT');
      return res.json({ ok: true });
    } catch {
      db.exec('ROLLBACK');
      return res.status(500).json({ error: 'Failed to update permissions.' });
    }
  });

  // Academic Taxonomy CRUD (Categories, Exams, Subjects, Topics)
  router.get('/admin/academics', requirePermission(['academics.view', 'academics.manage']), (_req, res) => {
    const db = getDb();
    const categories = db
      .prepare(
        `SELECT c.*, (SELECT COUNT(*) FROM exams e WHERE e.category_id = c.id) as exam_count
         FROM exam_categories c ORDER BY c.sort_order ASC, c.id ASC`
      )
      .all();
    const exams = db
      .prepare(
        `SELECT e.*, c.name_en as category_name_en,
          (SELECT COUNT(*) FROM subjects s WHERE s.exam_id = e.id) as subject_count
         FROM exams e INNER JOIN exam_categories c ON c.id = e.category_id
         ORDER BY e.id DESC`
      )
      .all();
    const subjects = db
      .prepare(
        `SELECT s.*, e.name_en as exam_name_en,
          (SELECT COUNT(*) FROM topics t WHERE t.subject_id = s.id) as topic_count
         FROM subjects s INNER JOIN exams e ON e.id = s.exam_id
         ORDER BY s.id DESC`
      )
      .all();
    const topics = db
      .prepare(
        `SELECT t.*, s.name_en as subject_name_en, e.name_en as exam_name_en
         FROM topics t
         INNER JOIN subjects s ON s.id = t.subject_id
         INNER JOIN exams e ON e.id = s.exam_id
         ORDER BY t.id DESC`
      )
      .all();

    res.json({ categories, exams, subjects, topics });
  });

  router.post('/admin/categories', requirePermission('academics.manage'), (req: AuthedRequest, res) => {
    const nameEn = String(req.body?.name_en || '').trim();
    const nameHi = String(req.body?.name_hi || nameEn).trim();
    const descEn = String(req.body?.description_en || '').trim();
    const descHi = String(req.body?.description_hi || '').trim();
    const slug = sanitizeSlug(req.body?.slug || nameEn);
    const sortOrder = Number(req.body?.sort_order) || 10;

    if (nameEn.length < 2 || !slug) {
      return res.status(400).json({ error: 'Category English name and valid slug are required.' });
    }
    const db = getDb();
    if (db.prepare('SELECT id FROM exam_categories WHERE slug = ?').get(slug)) {
      return res.status(409).json({ error: 'Category slug already exists.' });
    }

    const ins = db
      .prepare(
        `INSERT INTO exam_categories (slug, name_en, name_hi, description_en, description_hi, sort_order, is_active)
         VALUES (?, ?, ?, ?, ?, ?, 1)`
      )
      .run(slug, nameEn, nameHi, descEn, descHi, sortOrder);

    logAudit(db, {
      actorUserId: req.user!.id,
      actorEmail: req.user!.email,
      action: 'category.created',
      entityType: 'exam_category',
      entityId: Number(ins.lastInsertRowid),
      details: nameEn,
      ipAddress: getClientIp(req),
    });
    return res.status(201).json({ id: Number(ins.lastInsertRowid) });
  });

  router.delete('/admin/categories/:id', requirePermission('academics.manage'), (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const db = getDb();
    db.prepare('DELETE FROM exam_categories WHERE id = ?').run(id);
    logAudit(db, {
      actorUserId: req.user!.id,
      actorEmail: req.user!.email,
      action: 'category.deleted',
      entityType: 'exam_category',
      entityId: id,
      ipAddress: getClientIp(req),
    });
    return res.json({ ok: true });
  });

  router.post('/admin/exams', requirePermission('academics.manage'), (req: AuthedRequest, res) => {
    const categoryId = Number(req.body?.category_id);
    const nameEn = String(req.body?.name_en || '').trim();
    const nameHi = String(req.body?.name_hi || nameEn).trim();
    const shortCode = String(req.body?.short_code || '').trim().toUpperCase().slice(0, 12);
    const descEn = String(req.body?.description_en || '').trim();
    const descHi = String(req.body?.description_hi || '').trim();
    const conductingBody = String(req.body?.conducting_body || '').trim();
    const upcomingDate = req.body?.upcoming_date ? String(req.body.upcoming_date).trim() : null;
    const isPopular = req.body?.is_popular ? 1 : 0;
    const rawThumb = String(req.body?.thumbnail_url || '').trim();
    const thumbnailUrl = rawThumb ? sanitizeUrl(rawThumb) || '' : '';
    const slug = sanitizeSlug(req.body?.slug || nameEn);

    if (!categoryId || nameEn.length < 2 || !slug) {
      return res.status(400).json({ error: 'Category and examination name are required.' });
    }
    const db = getDb();
    if (!db.prepare('SELECT id FROM exam_categories WHERE id = ?').get(categoryId)) {
      return res.status(400).json({ error: 'Invalid category selected.' });
    }
    if (db.prepare('SELECT id FROM exams WHERE slug = ?').get(slug)) {
      return res.status(409).json({ error: 'An examination with this slug already exists.' });
    }

    const ins = db
      .prepare(
        `INSERT INTO exams (category_id, slug, name_en, name_hi, short_code, description_en, description_hi, conducting_body, upcoming_date, is_popular, is_active, thumbnail_url)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
      )
      .run(
        categoryId,
        slug,
        nameEn,
        nameHi,
        shortCode,
        descEn,
        descHi,
        conductingBody,
        upcomingDate,
        isPopular,
        thumbnailUrl
      );

    logAudit(db, {
      actorUserId: req.user!.id,
      actorEmail: req.user!.email,
      action: 'exam.created',
      entityType: 'exam',
      entityId: Number(ins.lastInsertRowid),
      details: nameEn,
      ipAddress: getClientIp(req),
    });
    return res.status(201).json({ id: Number(ins.lastInsertRowid) });
  });

  router.delete('/admin/exams/:id', requirePermission('academics.manage'), (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const db = getDb();
    db.prepare('DELETE FROM exams WHERE id = ?').run(id);
    logAudit(db, {
      actorUserId: req.user!.id,
      actorEmail: req.user!.email,
      action: 'exam.deleted',
      entityType: 'exam',
      entityId: id,
      ipAddress: getClientIp(req),
    });
    return res.json({ ok: true });
  });

  router.post('/admin/subjects', requirePermission('academics.manage'), (req: AuthedRequest, res) => {
    const examId = Number(req.body?.exam_id);
    const nameEn = String(req.body?.name_en || '').trim();
    const nameHi = String(req.body?.name_hi || nameEn).trim();
    const descEn = String(req.body?.description_en || '').trim();
    const descHi = String(req.body?.description_hi || '').trim();
    const slug = sanitizeSlug(req.body?.slug || nameEn);
    const subjectCode = String(req.body?.subject_code || slug.replace(/-/g, '').slice(0, 8)).trim().toUpperCase().slice(0, 16);
    const iconName = String(req.body?.icon_name || 'BookOpen').trim().slice(0, 40);
    const rawImg = String(req.body?.image_url || '').trim();
    const imageUrl = rawImg ? sanitizeUrl(rawImg) || '' : '';
    const sortOrder = Number(req.body?.sort_order ?? 0) || 0;
    const isActive = req.body?.is_active === false || req.body?.is_active === 0 ? 0 : 1;

    if (!examId || nameEn.length < 2 || !slug) {
      return res.status(400).json({ error: 'Examination and subject name are required.' });
    }
    const db = getDb();
    if (!db.prepare('SELECT id FROM exams WHERE id = ?').get(examId)) {
      return res.status(400).json({ error: 'Invalid examination selected.' });
    }
    try {
      const ins = db
        .prepare(
          `INSERT INTO subjects (exam_id, slug, subject_code, name_en, name_hi, description_en, description_hi, icon_name, image_url, sort_order, is_active)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(examId, slug, subjectCode, nameEn, nameHi, descEn, descHi, iconName, imageUrl, sortOrder, isActive);

      logAudit(db, {
        actorUserId: req.user!.id,
        actorEmail: req.user!.email,
        action: 'subject.created',
        entityType: 'subject',
        entityId: Number(ins.lastInsertRowid),
        details: nameEn,
        ipAddress: getClientIp(req),
      });
      return res.status(201).json({ id: Number(ins.lastInsertRowid) });
    } catch {
      return res.status(409).json({ error: 'This subject slug already exists under the selected exam.' });
    }
  });

  router.put('/admin/subjects/:id', requirePermission('academics.manage'), (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const db = getDb();
    const existing = db.prepare('SELECT * FROM subjects WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existing) return res.status(404).json({ error: 'Subject not found.' });

    const nameEn = String(req.body?.name_en ?? existing.name_en).trim();
    const nameHi = String(req.body?.name_hi ?? existing.name_hi).trim();
    const descEn = String(req.body?.description_en ?? existing.description_en ?? '').trim();
    const descHi = String(req.body?.description_hi ?? existing.description_hi ?? '').trim();
    const subjectCode = String(req.body?.subject_code ?? existing.subject_code ?? '').trim().toUpperCase().slice(0, 16);
    const iconName = String(req.body?.icon_name ?? existing.icon_name ?? 'BookOpen').trim().slice(0, 40);
    const rawImg = req.body?.image_url !== undefined ? String(req.body.image_url || '').trim() : String(existing.image_url || '');
    const imageUrl = rawImg ? sanitizeUrl(rawImg) || '' : '';
    const sortOrder = req.body?.sort_order !== undefined ? Number(req.body.sort_order) : Number(existing.sort_order || 0);
    const isActive = req.body?.is_active !== undefined ? (req.body.is_active ? 1 : 0) : Number(existing.is_active);

    db.prepare(
      `UPDATE subjects
       SET subject_code = ?, name_en = ?, name_hi = ?, description_en = ?, description_hi = ?,
           icon_name = ?, image_url = ?, sort_order = ?, is_active = ?
       WHERE id = ?`
    ).run(subjectCode, nameEn, nameHi, descEn, descHi, iconName, imageUrl, sortOrder, isActive, id);

    logAudit(db, {
      actorUserId: req.user!.id,
      actorEmail: req.user!.email,
      action: 'subject.updated',
      entityType: 'subject',
      entityId: id,
      details: `${nameEn} (${subjectCode})`,
      ipAddress: getClientIp(req),
    });
    return res.json({ ok: true });
  });

  router.delete('/admin/subjects/:id', requirePermission('academics.manage'), (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const db = getDb();
    let qCount = 0;
    let cLinkCount = 0;
    try {
      qCount = (db.prepare('SELECT COUNT(*) as c FROM questions WHERE subject_id = ?').get(id) as { c: number }).c;
    } catch { /* ignore */ }
    try {
      cLinkCount = (db.prepare('SELECT COUNT(*) as c FROM course_subject_links WHERE subject_id = ?').get(id) as { c: number }).c;
    } catch { /* ignore */ }
    if (qCount > 0 || cLinkCount > 0) {
      return res.status(409).json({
        error: `Cannot delete subject while linked to ${qCount} question(s) and ${cLinkCount} course(s). Deactivate it instead.`,
      });
    }
    db.prepare('DELETE FROM subjects WHERE id = ?').run(id);
    logAudit(db, {
      actorUserId: req.user!.id,
      actorEmail: req.user!.email,
      action: 'subject.deleted',
      entityType: 'subject',
      entityId: id,
      ipAddress: getClientIp(req),
    });
    return res.json({ ok: true });
  });

  router.post('/admin/topics', requirePermission('academics.manage'), (req: AuthedRequest, res) => {
    const subjectId = Number(req.body?.subject_id);
    const nameEn = String(req.body?.name_en || '').trim();
    const nameHi = String(req.body?.name_hi || nameEn).trim();
    const weightageNote = String(req.body?.weightage_note || '').trim();
    const difficulty = ['Easy', 'Medium', 'Hard'].includes(req.body?.difficulty)
      ? req.body.difficulty
      : 'Medium';
    const slug = sanitizeSlug(req.body?.slug || nameEn);

    if (!subjectId || nameEn.length < 2 || !slug) {
      return res.status(400).json({ error: 'Subject and topic name are required.' });
    }
    const db = getDb();
    if (!db.prepare('SELECT id FROM subjects WHERE id = ?').get(subjectId)) {
      return res.status(400).json({ error: 'Invalid subject selected.' });
    }
    try {
      const ins = db
        .prepare(
          `INSERT INTO topics (subject_id, slug, name_en, name_hi, weightage_note, difficulty, is_active)
           VALUES (?, ?, ?, ?, ?, ?, 1)`
        )
        .run(subjectId, slug, nameEn, nameHi, weightageNote, difficulty);

      logAudit(db, {
        actorUserId: req.user!.id,
        actorEmail: req.user!.email,
        action: 'topic.created',
        entityType: 'topic',
        entityId: Number(ins.lastInsertRowid),
        details: nameEn,
        ipAddress: getClientIp(req),
      });
      return res.status(201).json({ id: Number(ins.lastInsertRowid) });
    } catch {
      return res.status(409).json({ error: 'This topic slug already exists under the selected subject.' });
    }
  });

  router.delete('/admin/topics/:id', requirePermission('academics.manage'), (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const db = getDb();
    db.prepare('DELETE FROM topics WHERE id = ?').run(id);
    logAudit(db, {
      actorUserId: req.user!.id,
      actorEmail: req.user!.email,
      action: 'topic.deleted',
      entityType: 'topic',
      entityId: id,
      ipAddress: getClientIp(req),
    });
    return res.json({ ok: true });
  });

  // CMS & Homepage Builder
  router.get('/admin/cms', requirePermission(['cms.view', 'cms.manage']), (_req, res) => {
    const db = getDb();
    const sections = db.prepare('SELECT * FROM homepage_sections ORDER BY sort_order ASC, id ASC').all();
    const pages = db.prepare('SELECT * FROM pages ORDER BY id ASC').all();
    res.json({ sections, pages });
  });

  router.put('/admin/homepage-sections/:id', requirePermission('cms.manage'), (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const db = getDb();
    const existing = db.prepare('SELECT * FROM homepage_sections WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) return res.status(404).json({ error: 'Section not found.' });

    const titleEn = String(req.body?.title_en ?? existing.title_en).trim();
    const titleHi = String(req.body?.title_hi ?? existing.title_hi).trim();
    const subtitleEn = String(req.body?.subtitle_en ?? existing.subtitle_en).trim();
    const subtitleHi = String(req.body?.subtitle_hi ?? existing.subtitle_hi).trim();
    const sortOrder = Number(req.body?.sort_order ?? existing.sort_order);
    const isActive = req.body?.is_active !== undefined ? (req.body.is_active ? 1 : 0) : existing.is_active;

    db.prepare(
      `UPDATE homepage_sections
       SET title_en = ?, title_hi = ?, subtitle_en = ?, subtitle_hi = ?, sort_order = ?, is_active = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(titleEn, titleHi, subtitleEn, subtitleHi, sortOrder, isActive as number, id);

    logAudit(db, {
      actorUserId: req.user!.id,
      actorEmail: req.user!.email,
      action: 'cms.section_updated',
      entityType: 'homepage_section',
      entityId: id,
      details: `${existing.section_key} (active=${isActive}, order=${sortOrder})`,
      ipAddress: getClientIp(req),
    });
    return res.json({ ok: true });
  });

  router.post('/admin/pages', requirePermission('cms.manage'), (req: AuthedRequest, res) => {
    const titleEn = String(req.body?.title_en || '').trim();
    const titleHi = String(req.body?.title_hi || titleEn).trim();
    const slug = sanitizeSlug(req.body?.slug || titleEn);
    const pageType = ['cms', 'article', 'legal'].includes(req.body?.page_type) ? req.body.page_type : 'cms';
    const excerptEn = String(req.body?.excerpt_en || '').trim();
    const excerptHi = String(req.body?.excerpt_hi || '').trim();
    const bodyEn = String(req.body?.body_en || '').trim();
    const bodyHi = String(req.body?.body_hi || bodyEn).trim();

    if (titleEn.length < 2 || !slug || bodyEn.length < 10) {
      return res.status(400).json({ error: 'Title, slug, and body content are required.' });
    }
    const db = getDb();
    if (db.prepare('SELECT id FROM pages WHERE slug = ?').get(slug)) {
      return res.status(409).json({ error: 'Page slug already exists.' });
    }

    const ins = db
      .prepare(
        `INSERT INTO pages (slug, page_type, title_en, title_hi, excerpt_en, excerpt_hi, body_en, body_hi, is_published)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)`
      )
      .run(slug, pageType, titleEn, titleHi, excerptEn, excerptHi, bodyEn, bodyHi);

    logAudit(db, {
      actorUserId: req.user!.id,
      actorEmail: req.user!.email,
      action: 'cms.page_created',
      entityType: 'page',
      entityId: Number(ins.lastInsertRowid),
      details: slug,
      ipAddress: getClientIp(req),
    });
    return res.status(201).json({ id: Number(ins.lastInsertRowid) });
  });

  router.put('/admin/pages/:id', requirePermission('cms.manage'), (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const db = getDb();
    const existing = db.prepare('SELECT * FROM pages WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) return res.status(404).json({ error: 'Page not found.' });

    const titleEn = String(req.body?.title_en ?? existing.title_en).trim();
    const titleHi = String(req.body?.title_hi ?? existing.title_hi).trim();
    const bodyEn = String(req.body?.body_en ?? existing.body_en).trim();
    const bodyHi = String(req.body?.body_hi ?? existing.body_hi).trim();
    const isPublished = req.body?.is_published !== undefined ? (req.body.is_published ? 1 : 0) : existing.is_published;

    db.prepare(
      `UPDATE pages SET title_en = ?, title_hi = ?, body_en = ?, body_hi = ?, is_published = ?, updated_at = datetime('now') WHERE id = ?`
    ).run(titleEn, titleHi, bodyEn, bodyHi, isPublished as number, id);

    logAudit(db, {
      actorUserId: req.user!.id,
      actorEmail: req.user!.email,
      action: 'cms.page_updated',
      entityType: 'page',
      entityId: id,
      details: String(existing.slug),
      ipAddress: getClientIp(req),
    });
    return res.json({ ok: true });
  });

  // Student Success Stories (Testimonials with Student Photo, Exam Score, State Rank & Specific Course Link)
  router.get('/admin/testimonials', requirePermission(['cms.view', 'cms.manage']), (_req, res) => {
    const db = getDb();
    const items = db
      .prepare('SELECT * FROM testimonials ORDER BY sort_order ASC, id ASC')
      .all();
    let courses: Array<{ slug: string; title_en: string; title_hi: string; thumbnail_url: string }> = [];
    try {
      const hasCoursesTable = db
        .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='courses'")
        .get();
      if (hasCoursesTable) {
        courses = db
          .prepare("SELECT slug, title_en, title_hi, thumbnail_url FROM courses WHERE status = 'published' ORDER BY id ASC")
          .all() as typeof courses;
      }
    } catch {
      courses = [];
    }
    return res.json({ items, courses });
  });

  router.post('/admin/testimonials', requirePermission('cms.manage'), (req: AuthedRequest, res) => {
    const db = getDb();
    const studentName = String(req.body?.student_name || '').trim();
    const examCleared = String(req.body?.exam_cleared || '').trim();
    const quoteEn = String(req.body?.quote_en || '').trim();
    if (!studentName || !examCleared || !quoteEn) {
      return res.status(400).json({ error: 'Student name, exam cleared, and English quote are required.' });
    }

    const rankOrResult = String(req.body?.rank_or_result || '').trim();
    const examScore = String(req.body?.exam_score || '').trim();
    const stateRanking = String(req.body?.state_ranking || '').trim();
    const location = String(req.body?.location || '').trim();
    const photoUrl = sanitizeUrl(String(req.body?.photo_url || ''));
    const quoteHi = String(req.body?.quote_hi || quoteEn).trim();
    const batchYear = String(req.body?.batch_year || '2026').trim().slice(0, 16) || '2026';
    const rawOrder = Number(req.body?.sort_order ?? 0);
    const sortOrder = Number.isFinite(rawOrder) ? Math.max(0, Math.min(999, Math.trunc(rawOrder))) : 0;
    const isActive = req.body?.is_active === false || req.body?.is_active === 0 ? 0 : 1;

    const rawCourseSlug = String(req.body?.course_slug || '').trim();
    const courseSlug = rawCourseSlug ? sanitizeSlug(rawCourseSlug) : '';
    let courseTitleEn = String(req.body?.course_title_en || '').trim();
    let courseTitleHi = String(req.body?.course_title_hi || '').trim();
    let courseImageUrl = sanitizeUrl(String(req.body?.course_image_url || ''));

    if (courseSlug) {
      try {
        const hasCoursesTable = db
          .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='courses'")
          .get();
        if (hasCoursesTable) {
          const courseRow = db
            .prepare('SELECT title_en, title_hi, thumbnail_url FROM courses WHERE slug = ?')
            .get(courseSlug) as
            | { title_en: string; title_hi: string; thumbnail_url: string }
            | undefined;
          if (courseRow) {
            if (!courseTitleEn) courseTitleEn = courseRow.title_en;
            if (!courseTitleHi) courseTitleHi = courseRow.title_hi;
            if (!courseImageUrl) courseImageUrl = sanitizeUrl(courseRow.thumbnail_url || '');
          }
        }
      } catch {
        // ignore if courses table absent
      }
    }

    const ins = db
      .prepare(
        `INSERT INTO testimonials (
           student_name, exam_cleared, rank_or_result, exam_score, state_ranking,
           location, photo_url, course_slug, course_title_en, course_title_hi,
           course_image_url, batch_year, quote_en, quote_hi, sort_order, is_active
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        studentName.slice(0, 120),
        examCleared.slice(0, 120),
        rankOrResult.slice(0, 160),
        examScore.slice(0, 120),
        stateRanking.slice(0, 160),
        location.slice(0, 120),
        photoUrl,
        courseSlug,
        courseTitleEn.slice(0, 180),
        courseTitleHi.slice(0, 180),
        courseImageUrl,
        batchYear,
        quoteEn.slice(0, 1200),
        quoteHi.slice(0, 1200),
        sortOrder,
        isActive
      );

    logAudit(db, {
      actorUserId: req.user!.id,
      actorEmail: req.user!.email,
      action: 'cms.testimonial_created',
      entityType: 'testimonial',
      entityId: Number(ins.lastInsertRowid),
      details: `${studentName} (${examCleared})`,
      ipAddress: getClientIp(req),
    });
    return res.status(201).json({ id: Number(ins.lastInsertRowid) });
  });

  router.put('/admin/testimonials/:id', requirePermission('cms.manage'), (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const db = getDb();
    const existing = db.prepare('SELECT * FROM testimonials WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) return res.status(404).json({ error: 'Student story not found.' });

    const studentName = String(req.body?.student_name ?? existing.student_name ?? '').trim();
    const examCleared = String(req.body?.exam_cleared ?? existing.exam_cleared ?? '').trim();
    const quoteEn = String(req.body?.quote_en ?? existing.quote_en ?? '').trim();
    if (!studentName || !examCleared || !quoteEn) {
      return res.status(400).json({ error: 'Student name, exam cleared, and English quote are required.' });
    }

    const rankOrResult = String(req.body?.rank_or_result ?? existing.rank_or_result ?? '').trim();
    const examScore = String(req.body?.exam_score ?? existing.exam_score ?? '').trim();
    const stateRanking = String(req.body?.state_ranking ?? existing.state_ranking ?? '').trim();
    const location = String(req.body?.location ?? existing.location ?? '').trim();
    const photoUrl =
      req.body?.photo_url !== undefined
        ? sanitizeUrl(String(req.body.photo_url || ''))
        : String(existing.photo_url || '');
    const quoteHi = String(req.body?.quote_hi ?? existing.quote_hi ?? quoteEn).trim();
    const batchYear =
      String(req.body?.batch_year ?? existing.batch_year ?? '2026').trim().slice(0, 16) || '2026';
    const rawOrder = Number(req.body?.sort_order ?? existing.sort_order ?? 0);
    const sortOrder = Number.isFinite(rawOrder) ? Math.max(0, Math.min(999, Math.trunc(rawOrder))) : 0;
    const isActive =
      req.body?.is_active !== undefined
        ? req.body.is_active
          ? 1
          : 0
        : Number(existing.is_active ?? 1);

    const courseSlug =
      req.body?.course_slug !== undefined
        ? req.body.course_slug
          ? sanitizeSlug(String(req.body.course_slug))
          : ''
        : String(existing.course_slug || '');

    let courseTitleEn = String(req.body?.course_title_en ?? existing.course_title_en ?? '').trim();
    let courseTitleHi = String(req.body?.course_title_hi ?? existing.course_title_hi ?? '').trim();
    let courseImageUrl =
      req.body?.course_image_url !== undefined
        ? sanitizeUrl(String(req.body.course_image_url || ''))
        : String(existing.course_image_url || '');

    if (courseSlug && req.body?.course_slug !== undefined) {
      try {
        const hasCoursesTable = db
          .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='courses'")
          .get();
        if (hasCoursesTable) {
          const courseRow = db
            .prepare('SELECT title_en, title_hi, thumbnail_url FROM courses WHERE slug = ?')
            .get(courseSlug) as
            | { title_en: string; title_hi: string; thumbnail_url: string }
            | undefined;
          if (courseRow) {
            if (!req.body?.course_title_en) courseTitleEn = courseRow.title_en;
            if (!req.body?.course_title_hi) courseTitleHi = courseRow.title_hi;
            if (!req.body?.course_image_url) courseImageUrl = sanitizeUrl(courseRow.thumbnail_url || '');
          }
        }
      } catch {
        // ignore if courses table absent
      }
    }

    db.prepare(
      `UPDATE testimonials
       SET student_name = ?, exam_cleared = ?, rank_or_result = ?, exam_score = ?, state_ranking = ?,
           location = ?, photo_url = ?, course_slug = ?, course_title_en = ?, course_title_hi = ?,
           course_image_url = ?, batch_year = ?, quote_en = ?, quote_hi = ?, sort_order = ?, is_active = ?
       WHERE id = ?`
    ).run(
      studentName.slice(0, 120),
      examCleared.slice(0, 120),
      rankOrResult.slice(0, 160),
      examScore.slice(0, 120),
      stateRanking.slice(0, 160),
      location.slice(0, 120),
      photoUrl,
      courseSlug,
      courseTitleEn.slice(0, 180),
      courseTitleHi.slice(0, 180),
      courseImageUrl,
      batchYear,
      quoteEn.slice(0, 1200),
      quoteHi.slice(0, 1200),
      sortOrder,
      isActive,
      id
    );

    logAudit(db, {
      actorUserId: req.user!.id,
      actorEmail: req.user!.email,
      action: 'cms.testimonial_updated',
      entityType: 'testimonial',
      entityId: id,
      details: `${studentName} (${examCleared})`,
      ipAddress: getClientIp(req),
    });
    return res.json({ ok: true });
  });

  router.delete('/admin/testimonials/:id', requirePermission('cms.manage'), (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const db = getDb();
    const existing = db.prepare('SELECT id, student_name FROM testimonials WHERE id = ?').get(id) as
      | { id: number; student_name: string }
      | undefined;
    if (!existing) return res.status(404).json({ error: 'Student story not found.' });

    db.prepare('DELETE FROM testimonials WHERE id = ?').run(id);
    logAudit(db, {
      actorUserId: req.user!.id,
      actorEmail: req.user!.email,
      action: 'cms.testimonial_deleted',
      entityType: 'testimonial',
      entityId: id,
      details: existing.student_name,
      ipAddress: getClientIp(req),
    });
    return res.json({ ok: true });
  });

  // Brand, Header Appearance & System Settings
  router.get('/admin/settings', requirePermission(['settings.view', 'settings.manage']), (_req, res) => {
    res.json({ settings: getSettingsMap() });
  });

  const HEX_COLOR_DEFAULTS: Record<string, string> = {
    primary_color: '#1d4ed8',
    secondary_color: '#0f172a',
    accent_color: '#15803d',
    rgb_red_color: '#dc2626',
    rgb_green_color: '#15803d',
    rgb_blue_color: '#1d4ed8',
    canvas_bg_color: '#f8fafc',
    header_bg_color: '#1e3a8a',
    header_text_color: '#ffffff',
    header_active_color: '#fde047',
    header_cta_bg_color: '#15803d',
    header_cta_text_color: '#ffffff',
    announcement_bg_color: '#0f172a',
    announcement_text_color: '#ffffff',
    footer_bg_color: '#020617',
    footer_text_color: '#cbd5e1',
    admin_sidebar_bg_color: '#0f172a',
    admin_sidebar_text_color: '#e2e8f0',
    admin_sidebar_active_color: '#1d4ed8',
  };

  router.put('/admin/settings', requirePermission('settings.manage'), (req: AuthedRequest, res) => {
    const allowedKeys = [
      'brand_name',
      'brand_tagline_en',
      'brand_tagline_hi',
      'website_title',
      'domain_name',
      'logo_url',
      'brand_icon',
      'brand_icon_style',
      'primary_color',
      'secondary_color',
      'accent_color',
      'rgb_red_color',
      'rgb_green_color',
      'rgb_blue_color',
      'canvas_bg_color',
      'header_bg_color',
      'header_text_color',
      'header_active_color',
      'header_cta_bg_color',
      'header_cta_text_color',
      'header_sticky',
      'show_rgb_bar',
      'show_nav_icons',
      'nav_icon_position',
      'nav_layout',
      'nav_items_json',
      'show_header_language_switcher',
      'default_locale',
      'enable_hover_animations',
      'enable_page_loading_animation',
      'enable_number_countup',
      'number_countup_speed',
      'card_palette_mode',
      'show_card_images',
      'show_section_bg_image',
      'catalog_bg_image_url',
      'announcement_enabled',
      'announcement_text_en',
      'announcement_text_hi',
      'announcement_bg_color',
      'announcement_text_color',
      'footer_bg_color',
      'footer_text_color',
      'admin_sidebar_bg_color',
      'admin_sidebar_text_color',
      'admin_sidebar_active_color',
      'body_text_align',
      'font_scale',
      'ui_radius',
      'contact_email',
      'contact_phone',
      'contact_address_en',
      'contact_address_hi',
      'smtp_host',
      'smtp_port',
      'smtp_from_name',
      'smtp_from_email',
      'seo_meta_description_en',
      'seo_meta_description_hi',
    ];
    const updates = req.body?.settings && typeof req.body.settings === 'object' ? req.body.settings : {};
    const db = getDb();
    const upsert = db.prepare(
      `INSERT INTO settings (setting_key, setting_group, setting_value, updated_at)
       VALUES (?, 'general', ?, datetime('now'))
       ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value, updated_at = datetime('now')`
    );

    db.exec('BEGIN');
    try {
      for (const key of allowedKeys) {
        if (updates[key] === undefined) continue;
        const maxLen = key === 'nav_items_json' ? 4000 : 400;
        let val = String(updates[key]).trim().slice(0, maxLen);

        if (key in HEX_COLOR_DEFAULTS) {
          val = sanitizeHexColor(val, HEX_COLOR_DEFAULTS[key]);
        } else if (key === 'logo_url' || key === 'catalog_bg_image_url') {
          val = val ? sanitizeUrl(val) || '' : '';
        } else if (key === 'brand_icon') {
          val = sanitizeNavIcon(val, 'graduation-cap');
        } else if (key === 'brand_icon_style') {
          val = val === 'plain' ? 'plain' : 'badge';
        } else if (
          key === 'header_sticky' ||
          key === 'show_rgb_bar' ||
          key === 'show_nav_icons' ||
          key === 'show_header_language_switcher' ||
          key === 'enable_hover_animations' ||
          key === 'enable_page_loading_animation' ||
          key === 'enable_number_countup' ||
          key === 'show_card_images' ||
          key === 'show_section_bg_image' ||
          key === 'announcement_enabled'
        ) {
          val = val === '1' || val === 'true' ? '1' : '0';
        } else if (key === 'default_locale') {
          val = val === 'hi' ? 'hi' : 'en';
        } else if (key === 'number_countup_speed') {
          val = val === 'normal' || val === 'cinematic' ? val : 'fast';
        } else if (key === 'card_palette_mode') {
          val = val === 'blue' || val === 'green' || val === 'red' || val === 'neutral' ? val : 'rgb_cycle';
        } else if (key === 'nav_icon_position') {
          val = val === 'top' ? 'top' : 'left';
        } else if (key === 'nav_layout') {
          val = val === 'left' || val === 'right' ? val : 'center';
        } else if (key === 'nav_items_json') {
          val = serializeNavItems(sanitizeNavItems(val));
        } else if (key === 'body_text_align') {
          val = val === 'left' ? 'left' : 'justify';
        } else if (key === 'font_scale') {
          val = val === 'compact' || val === 'comfortable' ? val : 'normal';
        } else if (key === 'ui_radius') {
          val = val === 'sharp' || val === 'soft' ? val : 'rounded';
        } else if (key === 'smtp_port') {
          const parsedPort = Number(val);
          val = Number.isInteger(parsedPort) && parsedPort >= 1 && parsedPort <= 65535 ? String(parsedPort) : '587';
        }

        upsert.run(key, val);
      }
      logAudit(db, {
        actorUserId: req.user!.id,
        actorEmail: req.user!.email,
        action: 'settings.updated',
        entityType: 'settings',
        entityId: 'system',
        details: 'Updated appearance, animations, nav bar, icons, and system settings.',
        ipAddress: getClientIp(req),
      });
      db.exec('COMMIT');
      return res.json({ ok: true, settings: getSettingsMap() });
    } catch {
      db.exec('ROLLBACK');
      return res.status(500).json({ error: 'Failed to save settings.' });
    }
  });

  router.post('/admin/settings/reset-theme', requirePermission('settings.manage'), (req: AuthedRequest, res) => {
    const db = getDb();
    const themeDefaults: Record<string, string> = {
      ...HEX_COLOR_DEFAULTS,
      header_sticky: '1',
      show_rgb_bar: '1',
      brand_icon: 'graduation-cap',
      brand_icon_style: 'badge',
      show_nav_icons: '1',
      nav_icon_position: 'left',
      nav_layout: 'center',
      nav_items_json: serializeNavItems(DEFAULT_NAV_ITEMS),
      show_header_language_switcher: '1',
      default_locale: 'en',
      enable_hover_animations: '1',
      enable_page_loading_animation: '1',
      enable_number_countup: '1',
      number_countup_speed: 'fast',
      card_palette_mode: 'rgb_cycle',
      show_card_images: '1',
      show_section_bg_image: '1',
      catalog_bg_image_url: '',
      announcement_enabled: '0',
      body_text_align: 'justify',
      font_scale: 'normal',
      ui_radius: 'rounded',
    };
    const upsert = db.prepare(
      `INSERT INTO settings (setting_key, setting_group, setting_value, updated_at)
       VALUES (?, 'appearance', ?, datetime('now'))
       ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value, updated_at = datetime('now')`
    );
    db.exec('BEGIN');
    try {
      for (const [k, v] of Object.entries(themeDefaults)) {
        upsert.run(k, v);
      }
      logAudit(db, {
        actorUserId: req.user!.id,
        actorEmail: req.user!.email,
        action: 'settings.theme_reset',
        entityType: 'settings',
        entityId: 'appearance',
        details: 'Reset header menu & appearance theme settings to defaults.',
        ipAddress: getClientIp(req),
      });
      db.exec('COMMIT');
      return res.json({ ok: true, settings: getSettingsMap() });
    } catch {
      db.exec('ROLLBACK');
      return res.status(500).json({ error: 'Failed to reset theme settings.' });
    }
  });

  function buildSystemConfigSnapshot() {
    const db = getDb();
    const raw = getRawSettingsMap();
    const envAdmin = getEnvBootstrapAdmin();
    const superAdminRow = db
      .prepare(
        `SELECT u.id, u.email
         FROM users u
         INNER JOIN user_roles ur ON ur.user_id = u.id
         INNER JOIN roles r ON r.id = ur.role_id
         WHERE r.slug = 'super_admin'
         ORDER BY u.id ASC LIMIT 1`
      )
      .get() as { id: number; email: string } | undefined;

    const dbInfo = getActiveDatabasePathInfo();
    let dbSizeBytes = 0;
    try {
      if (fs.existsSync(dbInfo.path)) {
        dbSizeBytes = fs.statSync(dbInfo.path).size;
      }
    } catch {
      dbSizeBytes = 0;
    }

    const gw = getGatewayRuntimeConfig();

    return {
      admin: {
        bootstrap_email: envAdmin?.email || raw.admin_bootstrap_email || superAdminRow?.email || 'admin@taiyaridesk.in',
        super_admin_email: superAdminRow?.email || '',
        password_configured: Boolean(envAdmin) || Boolean(superAdminRow),
        env_locked: Boolean(envAdmin),
      },
      database: {
        path: dbInfo.displayPath,
        active_resolved_path: dbInfo.path,
        source: dbInfo.source,
        env_locked: Boolean((process.env.DATABASE_PATH || '').trim()),
        size_bytes: dbSizeBytes,
      },
      mail: {
        host: (process.env.MAIL_HOST || '').trim() || raw.smtp_host || 'mail.taiyaridesk.in',
        port: (process.env.MAIL_PORT || '').trim() || raw.smtp_port || '587',
        username: (process.env.MAIL_USERNAME || '').trim() || raw.smtp_username || '',
        from_address: (process.env.MAIL_FROM_ADDRESS || '').trim() || raw.smtp_from_email || 'noreply@taiyaridesk.in',
        from_name: raw.smtp_from_name || 'TaiyariDesk',
        has_password: Boolean((process.env.MAIL_PASSWORD || '').trim() || (raw.smtp_password || '').trim()),
        configured: isMailConfigured(),
        source: (process.env.MAIL_HOST || '').trim() ? 'env' : 'database',
      },
      razorpay: {
        mode: gw.mode,
        enabled: gw.enabled,
        key_id: gw.keyId,
        has_key_secret: gw.hasRealKeys || Boolean((raw.razorpay_key_secret || '').trim() || (process.env.RAZORPAY_KEY_SECRET || '').trim()),
        has_webhook_secret: Boolean((raw.razorpay_webhook_secret || '').trim() || (process.env.RAZORPAY_WEBHOOK_SECRET || '').trim()),
        has_real_keys: gw.hasRealKeys,
        simulator_available: gw.simulatorAvailable,
        source: (process.env.RAZORPAY_KEY_ID || '').trim() && !(raw.razorpay_key_id || '').trim() ? 'env' : 'database',
      },
    };
  }

  // Admin Runtime Environment, Credentials, Database, SMTP & Razorpay Config (write-only secrets)
  router.get('/admin/system-config', requirePermission('settings.manage'), (_req, res) => {
    return res.json(buildSystemConfigSnapshot());
  });

  router.put('/admin/system-config', requirePermission('settings.manage'), (req: AuthedRequest, res) => {
    const b = req.body || {};
    const db = getDb();
    const isSuperAdmin = req.user!.roles.includes('super_admin');

    const wantsAdminUpdate =
      b.admin_bootstrap_email !== undefined || (typeof b.admin_bootstrap_password === 'string' && b.admin_bootstrap_password.length > 0);
    const wantsDbUpdate = typeof b.database_path === 'string' && b.database_path.trim().length > 0;

    if ((wantsAdminUpdate || wantsDbUpdate) && !isSuperAdmin) {
      return res.status(403).json({
        error: 'Only a Super Admin can modify Super Admin credentials or database storage path.',
      });
    }

    // Validate before mutating
    if (b.admin_bootstrap_email !== undefined) {
      const cleanAdminEmail = String(b.admin_bootstrap_email).trim().toLowerCase();
      if (!validateEmail(cleanAdminEmail)) {
        return res.status(400).json({ error: 'Please enter a valid Super Admin email address.' });
      }
    }
    if (typeof b.admin_bootstrap_password === 'string' && b.admin_bootstrap_password.length > 0) {
      const passCheck = validatePasswordStrength(b.admin_bootstrap_password);
      if (!passCheck.valid) {
        return res.status(400).json({ error: passCheck.message });
      }
    }
    if (b.mail_from_address !== undefined && String(b.mail_from_address).trim() !== '') {
      if (!validateEmail(String(b.mail_from_address).trim().toLowerCase())) {
        return res.status(400).json({ error: 'Please enter a valid Mail From Email address.' });
      }
    }
    if (b.mail_port !== undefined && String(b.mail_port).trim() !== '') {
      const p = Number(b.mail_port);
      if (!Number.isInteger(p) || p < 1 || p > 65535) {
        return res.status(400).json({ error: 'Mail port must be an integer between 1 and 65535.' });
      }
    }

    if (wantsDbUpdate) {
      try {
        switchDatabasePath(String(b.database_path).trim());
      } catch (err) {
        return res.status(400).json({
          error: err instanceof Error ? err.message : 'Unable to switch database storage path.',
        });
      }
    }

    const activeDb = getDb();
    const upsert = activeDb.prepare(
      `INSERT INTO settings (setting_key, setting_group, setting_value, updated_at)
       VALUES (?, ?, ?, datetime('now'))
       ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value, setting_group = excluded.setting_group, updated_at = datetime('now')`
    );

    activeDb.exec('BEGIN IMMEDIATE');
    try {
      // 1. Admin Credentials
      if (wantsAdminUpdate) {
        const superAdminUser = activeDb
          .prepare(
            `SELECT u.id, u.email
             FROM users u
             INNER JOIN user_roles ur ON ur.user_id = u.id
             INNER JOIN roles r ON r.id = ur.role_id
             WHERE r.slug = 'super_admin'
             ORDER BY u.id ASC LIMIT 1`
          )
          .get() as { id: number; email: string } | undefined;

        const nextEmail =
          b.admin_bootstrap_email !== undefined
            ? String(b.admin_bootstrap_email).trim().toLowerCase()
            : superAdminUser?.email || 'admin@taiyaridesk.in';

        if (b.admin_bootstrap_email !== undefined) {
          const conflict = activeDb
            .prepare('SELECT id FROM users WHERE email = ? AND id != ?')
            .get(nextEmail, superAdminUser?.id || 0);
          if (conflict) {
            activeDb.exec('ROLLBACK');
            return res.status(409).json({ error: 'Another user account already uses that Super Admin email.' });
          }
          upsert.run('admin_bootstrap_email', 'system', nextEmail);
        }

        if (superAdminUser) {
          if (typeof b.admin_bootstrap_password === 'string' && b.admin_bootstrap_password.length > 0) {
            activeDb
              .prepare(`UPDATE users SET email = ?, password_hash = ?, updated_at = datetime('now') WHERE id = ?`)
              .run(nextEmail, hashPassword(b.admin_bootstrap_password), superAdminUser.id);
          } else if (b.admin_bootstrap_email !== undefined) {
            activeDb
              .prepare(`UPDATE users SET email = ?, updated_at = datetime('now') WHERE id = ?`)
              .run(nextEmail, superAdminUser.id);
          }
        } else if (typeof b.admin_bootstrap_password === 'string' && b.admin_bootstrap_password.length > 0) {
          const superRole = activeDb.prepare('SELECT id FROM roles WHERE slug = ?').get('super_admin') as
            | { id: number }
            | undefined;
          if (superRole) {
            const ins = activeDb
              .prepare(
                `INSERT INTO users (name, email, phone, password_hash, preferred_locale, status, email_verified_at)
                 VALUES (?, ?, '+91 80024 19000', ?, 'en', 'active', datetime('now'))`
              )
              .run('TaiyariDesk Super Admin', nextEmail, hashPassword(b.admin_bootstrap_password));
            activeDb.prepare('INSERT OR IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)').run(
              Number(ins.lastInsertRowid),
              superRole.id
            );
          }
        }
      }

      if (wantsDbUpdate) {
        upsert.run('database_path', 'system', getActiveDatabasePathInfo().displayPath);
      }

      // 2. Mail / SMTP settings
      if (b.mail_host !== undefined) {
        upsert.run('smtp_host', 'smtp', String(b.mail_host).trim().slice(0, 200));
      }
      if (b.mail_port !== undefined) {
        upsert.run('smtp_port', 'smtp', String(Number(b.mail_port) || 587));
      }
      if (b.mail_username !== undefined) {
        upsert.run('smtp_username', 'smtp', String(b.mail_username).trim().slice(0, 200));
      }
      if (b.clear_mail_password === true) {
        upsert.run('smtp_password', 'smtp', '');
      } else if (typeof b.mail_password === 'string' && b.mail_password.length > 0) {
        upsert.run('smtp_password', 'smtp', b.mail_password.slice(0, 250));
      }
      if (b.mail_from_address !== undefined) {
        upsert.run('smtp_from_email', 'smtp', String(b.mail_from_address).trim().toLowerCase().slice(0, 200));
      }
      if (b.mail_from_name !== undefined) {
        upsert.run('smtp_from_name', 'smtp', String(b.mail_from_name).trim().slice(0, 120));
      }

      // 3. Razorpay Gateway Settings
      if (b.razorpay_mode === 'test' || b.razorpay_mode === 'live') {
        upsert.run('razorpay_mode', 'payments', b.razorpay_mode);
      }
      if (b.razorpay_enabled !== undefined) {
        upsert.run('razorpay_enabled', 'payments', b.razorpay_enabled ? '1' : '0');
      }
      if (b.razorpay_key_id !== undefined) {
        upsert.run('razorpay_key_id', 'payments', String(b.razorpay_key_id).trim().slice(0, 160));
      }
      if (b.clear_razorpay_key_secret === true) {
        upsert.run('razorpay_key_secret', 'payments', '');
      } else if (typeof b.razorpay_key_secret === 'string' && b.razorpay_key_secret.trim().length > 0) {
        upsert.run('razorpay_key_secret', 'payments', b.razorpay_key_secret.trim().slice(0, 240));
      }
      if (b.clear_razorpay_webhook_secret === true) {
        upsert.run('razorpay_webhook_secret', 'payments', '');
      } else if (typeof b.razorpay_webhook_secret === 'string' && b.razorpay_webhook_secret.trim().length > 0) {
        upsert.run('razorpay_webhook_secret', 'payments', b.razorpay_webhook_secret.trim().slice(0, 240));
      }

      logAudit(activeDb, {
        actorUserId: req.user!.id,
        actorEmail: req.user!.email,
        action: 'system.config_updated',
        entityType: 'settings',
        entityId: 'system_config',
        details: 'Updated Admin runtime environment configuration (credentials/DB/SMTP/Razorpay).',
        ipAddress: getClientIp(req),
      });

      activeDb.exec('COMMIT');
      return res.json({ ok: true, config: buildSystemConfigSnapshot() });
    } catch {
      try {
        activeDb.exec('ROLLBACK');
      } catch {
        // ignore rollback error
      }
      return res.status(500).json({ error: 'Failed to update system configuration.' });
    }
  });

  // Audit Logs
  router.get('/admin/audit-logs', requirePermission('audit.view'), (req, res) => {
    const db = getDb();
    const q = String(req.query.q || '').trim().toLowerCase();
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 15));
    const offset = (page - 1) * limit;

    const whereSql = q
      ? '(LOWER(actor_email) LIKE ? OR LOWER(action) LIKE ? OR LOWER(entity_type) LIKE ? OR LOWER(details) LIKE ?)'
      : '1=1';
    const params = q ? [`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`] : [];

    const total = (db.prepare(`SELECT COUNT(*) as c FROM audit_logs WHERE ${whereSql}`).get(...params) as { c: number }).c;
    const items = db
      .prepare(`SELECT * FROM audit_logs WHERE ${whereSql} ORDER BY id DESC LIMIT ? OFFSET ?`)
      .all(...params, limit, offset);

    res.json({
      items,
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    });
  });

  // Downloadable MySQL database.sql & Laravel cPanel Package metadata
  router.get('/admin/deliverables/database-sql', requirePermission('dashboard.view'), (_req, res) => {
    const sqlPath = path.resolve(
      process.cwd(),
      'deliverables',
      'taiyaridesk-laravel-phase1',
      'database',
      'database.sql'
    );
    if (!fs.existsSync(sqlPath)) {
      return res.status(404).json({ error: 'MySQL database.sql deliverable not found.' });
    }
    res.setHeader('Content-Type', 'application/sql; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="taiyaridesk_phase1_mysql.sql"');
    return res.send(fs.readFileSync(sqlPath, 'utf-8'));
  });

  return router;
}
