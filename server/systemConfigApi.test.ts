import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';

// Isolated temp SQLite DB (leave ADMIN_BOOTSTRAP_PASSWORD unset so admin claim + rotation works cleanly)
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'taiyaridesk-sys-'));
process.env.DATABASE_PATH = path.join(tmpDir, 'sysconfig-test.db');
delete process.env.ADMIN_BOOTSTRAP_PASSWORD;
delete process.env.ADMIN_BOOTSTRAP_EMAIL;
delete process.env.RAZORPAY_KEY_ID;
delete process.env.RAZORPAY_KEY_SECRET;
delete process.env.RAZORPAY_WEBHOOK_SECRET;
delete process.env.MAIL_HOST;
delete process.env.MAIL_PORT;
delete process.env.MAIL_USERNAME;
delete process.env.MAIL_PASSWORD;
delete process.env.MAIL_FROM_ADDRESS;

const { getDb, resolveSafeDatabasePath } = await import('./db.ts');
const { createApiRouter } = await import('./routes.ts');
const { createPhase4Router } = await import('./phase4Routes.ts');

test('resolveSafeDatabasePath enforces ./data/ directory confinement and .db extension', () => {
  const safe = resolveSafeDatabasePath('./data/custom_portal.db');
  assert.ok(safe.endsWith(path.join('data', 'custom_portal.db')));

  assert.throws(() => resolveSafeDatabasePath('../escape.db'), /inside \.\/data\//);
  assert.throws(() => resolveSafeDatabasePath('/tmp/outside.db'), /inside \.\/data\//);
  assert.throws(() => resolveSafeDatabasePath('./data/not-a-db.txt'), /end with \.db/);
});

test('Admin System Config & Frontend Customization API: write-only secrets, RBAC gating, Super Admin rotation, Mail, Razorpay & Frontend toggles', async () => {
  getDb();

  const app = express();
  app.use(express.json({ limit: '4mb' }));
  app.use('/api', createApiRouter());
  app.use('/api', createPhase4Router());

  const server = await new Promise<import('node:http').Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const addr = server.address() as { port: number };
  const base = `http://127.0.0.1:${addr.port}`;

  async function reqJson(method: string, urlPath: string, opts?: { token?: string; body?: unknown }) {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (opts?.token) headers.Authorization = `Bearer ${opts.token}`;
    const res = await fetch(`${base}${urlPath}`, {
      method,
      headers,
      body: opts?.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
    const text = await res.text();
    let data: any = null;
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
    return { status: res.status, data, text };
  }

  try {
    // 1. Unauthenticated caller rejected
    const anonGet = await reqJson('GET', '/api/admin/system-config');
    assert.equal(anonGet.status, 401);

    // 2. Claim Super Admin cleanly via one-time route
    const claim = await reqJson('POST', '/api/auth/setup-admin', {
      body: {
        name: 'Primary Super Admin',
        email: 'super@taiyaridesk.in',
        password: 'InitialSuperPass@2027!',
      },
    });
    assert.equal(claim.status, 201);
    const superToken = claim.data.token as string;

    // 3. Create regular Admin (has settings.manage, NOT super_admin) and verify super-admin-only gate
    const createRegAdmin = await reqJson('POST', '/api/admin/users', {
      token: superToken,
      body: {
        name: 'Regular Admin',
        email: 'regadmin@taiyaridesk.in',
        password: 'RegAdminPass@2027!',
        roleSlugs: ['admin'],
      },
    });
    assert.equal(createRegAdmin.status, 201);

    const regLogin = await reqJson('POST', '/api/auth/login', {
      body: { email: 'regadmin@taiyaridesk.in', password: 'RegAdminPass@2027!' },
    });
    assert.equal(regLogin.status, 200);
    const regToken = regLogin.data.token as string;

    const regAttemptSuperChange = await reqJson('PUT', '/api/admin/system-config', {
      token: regToken,
      body: {
        admin_bootstrap_email: 'hijack@example.com',
        admin_bootstrap_password: 'NewHackPassword123',
      },
    });
    assert.equal(regAttemptSuperChange.status, 403);

    // 4. Super Admin reads GET /api/admin/system-config -> never leaks secret values
    const sysSnap = await reqJson('GET', '/api/admin/system-config', { token: superToken });
    assert.equal(sysSnap.status, 200);
    assert.equal(sysSnap.data.admin.bootstrap_email, 'super@taiyaridesk.in');
    assert.equal(sysSnap.data.admin.password_configured, true);
    assert.equal(sysSnap.data.mail.has_password, false);
    assert.equal(sysSnap.data.razorpay.has_key_secret, false);
    assert.equal(sysSnap.data.razorpay.has_webhook_secret, false);

    // 5. Super Admin configures all runtime variables (Admin email/pass, Mail, Razorpay)
    const mailPassSecret = 'SmtpSecretVal_98765!';
    const rzpKeySecret = 'rzp_sec_secret_123456';
    const rzpWebhookSecret = 'whsec_secret_abcdef';
    const rotatedAdminPass = 'RotatedSuperPass@2028!';

    const saveSys = await reqJson('PUT', '/api/admin/system-config', {
      token: superToken,
      body: {
        admin_bootstrap_email: 'owner@taiyaridesk.in',
        admin_bootstrap_password: rotatedAdminPass,
        mail_host: 'smtp.mailgun.org',
        mail_port: '587',
        mail_username: 'postmaster@mg.taiyaridesk.in',
        mail_password: mailPassSecret,
        mail_from_address: 'support@taiyaridesk.in',
        mail_from_name: 'TaiyariDesk Support',
        razorpay_enabled: true,
        razorpay_mode: 'live',
        razorpay_key_id: 'rzp_live_ABCDEF123456',
        razorpay_key_secret: rzpKeySecret,
        razorpay_webhook_secret: rzpWebhookSecret,
      },
    });
    assert.equal(saveSys.status, 200);
    assert.equal(saveSys.data.ok, true);

    // Secrets must NEVER appear in response JSON
    assert.equal(saveSys.text.includes(mailPassSecret), false);
    assert.equal(saveSys.text.includes(rzpKeySecret), false);
    assert.equal(saveSys.text.includes(rzpWebhookSecret), false);
    assert.equal(saveSys.text.includes(rotatedAdminPass), false);

    assert.equal(saveSys.data.config.admin.bootstrap_email, 'owner@taiyaridesk.in');
    assert.equal(saveSys.data.config.mail.host, 'smtp.mailgun.org');
    assert.equal(saveSys.data.config.mail.port, '587');
    assert.equal(saveSys.data.config.mail.username, 'postmaster@mg.taiyaridesk.in');
    assert.equal(saveSys.data.config.mail.from_address, 'support@taiyaridesk.in');
    assert.equal(saveSys.data.config.mail.has_password, true);
    assert.equal(saveSys.data.config.razorpay.mode, 'live');
    assert.equal(saveSys.data.config.razorpay.enabled, true);
    assert.equal(saveSys.data.config.razorpay.key_id, 'rzp_live_ABCDEF123456');
    assert.equal(saveSys.data.config.razorpay.has_key_secret, true);
    assert.equal(saveSys.data.config.razorpay.has_webhook_secret, true);
    assert.equal(saveSys.data.config.razorpay.has_real_keys, true);
    assert.equal(saveSys.data.config.razorpay.simulator_available, false);

    // 6. Verify login works with newly rotated Super Admin email & password
    const rotatedLogin = await reqJson('POST', '/api/auth/login', {
      body: { email: 'owner@taiyaridesk.in', password: rotatedAdminPass },
    });
    assert.equal(rotatedLogin.status, 200);

    // 7. Verify public payment-config reflects live mode + keyId without exposing keySecret
    const pubPay = await reqJson('GET', '/api/public/payment-config');
    assert.equal(pubPay.status, 200);
    assert.equal(pubPay.data.gateway.mode, 'live');
    assert.equal(pubPay.data.gateway.keyId, 'rzp_live_ABCDEF123456');
    assert.equal(pubPay.data.gateway.hasRealKeys, true);
    assert.equal(pubPay.text.includes(rzpKeySecret), false);
    assert.equal(pubPay.text.includes(rzpWebhookSecret), false);

    // 8. Verify Admin Settings strips private secrets while saving & serving new frontend toggles publicly
    const adminSettings = await reqJson('GET', '/api/admin/settings', { token: superToken });
    assert.equal(adminSettings.status, 200);
    assert.equal(adminSettings.text.includes(mailPassSecret), false);
    assert.equal(adminSettings.text.includes(rzpKeySecret), false);

    const updateFrontend = await reqJson('PUT', '/api/admin/settings', {
      token: superToken,
      body: {
        settings: {
          show_header_language_switcher: '0',
          default_locale: 'hi',
          enable_hover_animations: '0',
          enable_page_loading_animation: '1',
          enable_number_countup: '1',
          number_countup_speed: 'cinematic',
          card_palette_mode: 'green',
          show_card_images: '0',
          show_section_bg_image: '1',
          catalog_bg_image_url: '/assets/bg_study.jpg',
        },
      },
    });
    assert.equal(updateFrontend.status, 200);

    const bootstrap = await reqJson('GET', '/api/public/bootstrap');
    assert.equal(bootstrap.status, 200);
    assert.equal(bootstrap.data.settings.show_header_language_switcher, '0');
    assert.equal(bootstrap.data.settings.default_locale, 'hi');
    assert.equal(bootstrap.data.settings.enable_hover_animations, '0');
    assert.equal(bootstrap.data.settings.number_countup_speed, 'cinematic');
    assert.equal(bootstrap.data.settings.card_palette_mode, 'green');
    assert.equal(bootstrap.data.settings.show_card_images, '0');
    assert.equal(bootstrap.data.settings.catalog_bg_image_url, '/assets/bg_study.jpg');
    // Private mail/admin/gateway secrets/hosts never appear in public bootstrap
    assert.equal('smtp_host' in bootstrap.data.settings, false);
    assert.equal('smtp_username' in bootstrap.data.settings, false);
    assert.equal('razorpay_key_secret' in bootstrap.data.settings, false);
    assert.equal('admin_bootstrap_email' in bootstrap.data.settings, false);
  } finally {
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
