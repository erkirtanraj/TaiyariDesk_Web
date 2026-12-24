import crypto from 'node:crypto';
import express, { type Response } from 'express';
import { getDb, logAudit, sqliteRateLimitStore } from './db.ts';
import { getAsyncDb } from './database/runtime.ts';
import { withAuthTransaction } from './database/authTransaction.ts';
import { createPersistentRateLimiter } from './security.ts';
import {
  checkReferralEligibility,
  computeCartTotals,
  computeRazorpayPaymentSignature,
  formatInrFromPaise,
  generateInvoiceNumber,
  generateInvoicePdf,
  generateOrderNumber,
  generateReferralCode,
  inrToPaise,
  isEntitlementActive,
  validateCouponForCart,
  verifyPaymentAmountPaise,
  verifyRazorpayPaymentSignature,
  verifyRazorpayWebhookSignature,
  type CartPricingInputItem,
  type CouponRule,
  type ProductType,
  type TaxConfig,
} from './paymentEngine.ts';
import { enrollStudentInCourse } from './phase3Routes.ts';
import { calculateInstructorRevenueSplit, isPayoutEligible, validatePayoutSettlement } from './instructorPayoutEngine.ts';
import {
  getClientIp,
  requireAuth,
  requirePermission,
  resolveBearerUser,
  type AuthUser,
  type AuthedRequest,
} from './routes.ts';

interface RawBodyRequest extends AuthedRequest {
  rawBody?: Buffer;
}

// Ephemeral in-memory fallback secret strictly for Test-Mode Simulator when RAZORPAY_KEY_SECRET is unset.
// Never used in live mode and never logged or sent to the client.
const EPHEMERAL_TEST_SIM_SECRET = crypto.randomBytes(32).toString('hex');
const EPHEMERAL_TEST_WEBHOOK_SECRET = crypto.randomBytes(32).toString('hex');

export function getTestSimulatorSecrets() {
  return {
    keySecret: process.env.RAZORPAY_KEY_SECRET || EPHEMERAL_TEST_SIM_SECRET,
    webhookSecret: process.env.RAZORPAY_WEBHOOK_SECRET || EPHEMERAL_TEST_WEBHOOK_SECRET,
  };
}

function getSetting(key: string, fallback = ''): string {
  const db = getDb();
  const row = db.prepare('SELECT setting_value FROM settings WHERE setting_key = ?').get(key) as
    | { setting_value: string }
    | undefined;
  return row ? String(row.setting_value) : fallback;
}

export function getGatewayRuntimeConfig() {
  const modeSetting = getSetting('razorpay_mode', (process.env.RAZORPAY_MODE || 'test').toLowerCase());
  const mode: 'test' | 'live' = modeSetting === 'live' ? 'live' : 'test';
  const enabled = getSetting('razorpay_enabled', process.env.RAZORPAY_ENABLED === 'false' ? '0' : '1') === '1';
  const keyId = (getSetting('razorpay_key_id') || process.env.RAZORPAY_KEY_ID || '').trim();
  const keySecret = (getSetting('razorpay_key_secret') || process.env.RAZORPAY_KEY_SECRET || '').trim();
  const webhookSecret = (getSetting('razorpay_webhook_secret') || process.env.RAZORPAY_WEBHOOK_SECRET || '').trim();
  const hasRealKeys = Boolean(keyId && keySecret);
  // Test simulator is strictly disabled in live mode
  const simulatorAvailable = mode === 'test' && !hasRealKeys;

  return {
    enabled,
    mode,
    keyId,
    hasRealKeys,
    simulatorAvailable,
    effectiveKeySecret: hasRealKeys ? keySecret : mode === 'test' ? EPHEMERAL_TEST_SIM_SECRET : '',
    effectiveWebhookSecret: webhookSecret || (mode === 'test' ? EPHEMERAL_TEST_WEBHOOK_SECRET : ''),
  };
}

function getTaxConfig(): TaxConfig {
  return {
    gstEnabled: getSetting('gst_enabled', '0') === '1',
    pricingMode: getSetting('gst_pricing_mode', 'exclusive') === 'inclusive' ? 'inclusive' : 'exclusive',
    sellerStateCode: getSetting('seller_state_code', 'JH').toUpperCase(),
    defaultGstRateBps: Math.max(0, Number(getSetting('gst_default_rate_bps', '0')) || 0),
  };
}

function isWalletEnabled(): boolean {
  return getSetting('wallet_enabled', '0') === '1';
}

function isFinanceAdmin(user: AuthUser | null | undefined): boolean {
  if (!user) return false;
  return (
    user.roles.includes('super_admin') ||
    user.roles.includes('admin') ||
    user.permissions.includes('payments.manage')
  );
}

function pushFinanceNotification(
  userId: number,
  titleEn: string,
  titleHi: string,
  bodyEn: string,
  bodyHi: string
): void {
  const db = getDb();
  db.prepare(
    `INSERT INTO notifications (user_id, title_en, title_hi, body_en, body_hi, is_read)
     VALUES (?, ?, ?, ?, ?, 0)`
  ).run(userId, titleEn, titleHi, bodyEn, bodyHi);
}

/**
 * Shared immutable Wallet Ledger credit/debit helper. Never mutates balance without a ledger row.
 */
function postWalletLedgerEntry(params: {
  userId: number;
  txnType: 'credit' | 'debit';
  sourceType: 'refund' | 'referral' | 'promo' | 'order_debit' | 'admin_adjustment';
  amountPaise: number;
  referenceId: string;
  description: string;
  actorUserId?: number | null;
}): { walletId: number; balanceAfterPaise: number } {
  const db = getDb();
  const amt = Math.max(0, Math.round(params.amountPaise));
  if (amt <= 0) throw new Error('Wallet transaction amount must be positive.');

  db.prepare('INSERT OR IGNORE INTO wallets (user_id, balance_paise) VALUES (?, 0)').run(params.userId);
  const wallet = db.prepare('SELECT id, balance_paise FROM wallets WHERE user_id = ?').get(params.userId) as {
    id: number;
    balance_paise: number;
  };

  let nextBalance: number;
  if (params.txnType === 'debit') {
    const debitRes = db
      .prepare(
        "UPDATE wallets SET balance_paise = balance_paise - ?, updated_at = datetime('now') WHERE id = ? AND balance_paise >= ?"
      )
      .run(amt, wallet.id, amt);
    if (Number(debitRes.changes || 0) !== 1) {
      throw new Error('Insufficient wallet balance for this debit.');
    }
    nextBalance = (
      db.prepare('SELECT balance_paise FROM wallets WHERE id = ?').get(wallet.id) as { balance_paise: number }
    ).balance_paise;
  } else {
    db.prepare(
      "UPDATE wallets SET balance_paise = balance_paise + ?, updated_at = datetime('now') WHERE id = ?"
    ).run(amt, wallet.id);
    nextBalance = (
      db.prepare('SELECT balance_paise FROM wallets WHERE id = ?').get(wallet.id) as { balance_paise: number }
    ).balance_paise;
  }
  db.prepare(
    `INSERT INTO wallet_transactions
     (wallet_id, user_id, txn_type, source_type, amount_paise, balance_after_paise, reference_id, description, actor_user_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    wallet.id,
    params.userId,
    params.txnType,
    params.sourceType,
    amt,
    nextBalance,
    params.referenceId,
    params.description,
    params.actorUserId ?? null
  );

  return { walletId: wallet.id, balanceAfterPaise: nextBalance };
}

/**
 * Shared Helper for Phase 2 CBT Engine: Checks if a user has paid access to a paid test / test series.
 */
export function checkPaidTestEntitlement(
  user: AuthUser,
  testId: number,
  testSeriesId: number | null
): { allowed: boolean; bonusAttempts: number; reason?: string } {
  if (
    user.roles.includes('super_admin') ||
    user.roles.includes('admin') ||
    user.roles.includes('content_manager') ||
    user.roles.includes('instructor')
  ) {
    return { allowed: true, bonusAttempts: 10 };
  }

  const db = getDb();
  // 1. Direct mock_test entitlement
  const directTest = db
    .prepare(
      `SELECT status, expires_at, attempt_limit_override FROM user_product_entitlements
       WHERE user_id = ? AND product_type = 'mock_test' AND product_id = ?`
    )
    .get(user.id, testId) as { status: string; expires_at: string | null; attempt_limit_override: number | null } | undefined;
  if (directTest && isEntitlementActive({ status: directTest.status, expiresAt: directTest.expires_at })) {
    return { allowed: true, bonusAttempts: Number(directTest.attempt_limit_override || 0) };
  }

  // 2. Test series entitlement
  if (testSeriesId) {
    const directSeries = db
      .prepare(
        `SELECT status, expires_at, attempt_limit_override FROM user_product_entitlements
         WHERE user_id = ? AND product_type = 'test_series' AND product_id = ?`
      )
      .get(user.id, testSeriesId) as
      | { status: string; expires_at: string | null; attempt_limit_override: number | null }
      | undefined;
    if (directSeries && isEntitlementActive({ status: directSeries.status, expiresAt: directSeries.expires_at })) {
      return { allowed: true, bonusAttempts: Number(directSeries.attempt_limit_override || 0) };
    }
  }

  // 3. Active subscription covering test series
  const activeSubs = db
    .prepare(
      `SELECT s.status, s.expires_at, p.includes_all_test_series, p.included_test_series_ids_json, p.attempt_limit_bonus
       FROM subscriptions s
       INNER JOIN subscription_plans p ON p.id = s.plan_id
       WHERE s.user_id = ? AND s.status = 'active'`
    )
    .all(user.id) as Array<{
    status: string;
    expires_at: string;
    includes_all_test_series: number;
    included_test_series_ids_json: string;
    attempt_limit_bonus: number;
  }>;

  for (const sub of activeSubs) {
    if (!isEntitlementActive({ status: sub.status, expiresAt: sub.expires_at })) continue;
    if (sub.includes_all_test_series === 1) {
      return { allowed: true, bonusAttempts: Number(sub.attempt_limit_bonus || 0) };
    }
    if (testSeriesId) {
      try {
        const ids = JSON.parse(sub.included_test_series_ids_json || '[]') as number[];
        if (Array.isArray(ids) && ids.includes(testSeriesId)) {
          return { allowed: true, bonusAttempts: Number(sub.attempt_limit_bonus || 0) };
        }
      } catch {
        // ignore malformed json
      }
    }
  }

  return {
    allowed: false,
    bonusAttempts: 0,
    reason: 'This is a paid examination. Purchase the Test Series, Individual Test, or an active Exam Pass to start.',
  };
}

/**
 * Shared Helper for Phase 3 Private PDF Vault: Checks paid standalone PDF / bundle / subscription access & enforces download limits.
 */
export function checkPaidMaterialEntitlement(
  userId: number,
  materialId: number
): { allowed: boolean; entitlementId?: number; reason?: string } {
  const db = getDb();

  // 1. Direct paid PDF entitlement (from standalone purchase or bundle purchase)
  const ent = db
    .prepare(
      `SELECT id, status, expires_at, max_downloads, downloads_used
       FROM user_product_entitlements
       WHERE user_id = ? AND product_type = 'pdf_material' AND product_id = ?`
    )
    .get(userId, materialId) as
    | {
        id: number;
        status: string;
        expires_at: string | null;
        max_downloads: number | null;
        downloads_used: number;
      }
    | undefined;

  if (ent) {
    if (ent.status !== 'active') {
      return { allowed: false, reason: 'Access to this paid study material has been suspended or refunded.' };
    }
    if (ent.expires_at && new Date(ent.expires_at) < new Date()) {
      return { allowed: false, reason: 'Your download validity for this paid study material has expired.' };
    }
    if (ent.max_downloads !== null && ent.max_downloads > 0 && ent.downloads_used >= ent.max_downloads) {
      return { allowed: false, reason: `Maximum download limit (${ent.max_downloads}) reached for this PDF.` };
    }
    return { allowed: true, entitlementId: ent.id };
  }

  // 2. Active subscription covering PDFs
  const sub = db
    .prepare(
      `SELECT s.status, s.expires_at
       FROM subscriptions s
       INNER JOIN subscription_plans p ON p.id = s.plan_id
       WHERE s.user_id = ? AND s.status = 'active' AND p.includes_all_pdfs = 1
       ORDER BY s.expires_at DESC LIMIT 1`
    )
    .get(userId) as { status: string; expires_at: string } | undefined;

  if (sub && isEntitlementActive({ status: sub.status, expiresAt: sub.expires_at })) {
    return { allowed: true };
  }

  return {
    allowed: false,
    reason: 'Purchase this protected PDF handbook, bundle, or an Exam Pass to download.',
  };
}

export function incrementMaterialEntitlementDownload(entitlementId: number): void {
  const db = getDb();
  db.prepare(
    "UPDATE user_product_entitlements SET downloads_used = downloads_used + 1, updated_at = datetime('now') WHERE id = ?"
  ).run(entitlementId);
}

/**
 * Shared Helper for Phase 1 Registration: Attributes referral cleanly without granting premature rewards.
 */
export function attributeReferralOnRegistration(referredUserId: number, rawReferralCode: string): void {
  const code = String(rawReferralCode || '').trim().toUpperCase();
  if (!code || getSetting('referral_enabled', '1') !== '1') return;

  const db = getDb();
  const users = db.prepare('SELECT id, name FROM users WHERE status = ?').all('active') as Array<{
    id: number;
    name: string;
  }>;
  const referrer = users.find((u) => generateReferralCode(u.name, u.id) === code);
  if (!referrer || referrer.id === referredUserId) return;

  db.prepare(
    `INSERT OR IGNORE INTO referrals (referrer_user_id, referred_user_id, referral_code, status)
     VALUES (?, ?, ?, 'registered')`
  ).run(referrer.id, referredUserId, code);
}

/**
 * Resolve authoritative product metadata & price in integer paise strictly from DB.
 */
function resolveAuthoritativeProduct(
  productType: ProductType,
  productId: number
): {
  title_en: string;
  title_hi: string;
  unit_price_paise: number;
  tax_rate_bps: number;
  validity_days: number | null;
  max_downloads: number | null;
} | null {
  const db = getDb();

  if (productType === 'course') {
    const c = db
      .prepare("SELECT id, title_en, title_hi, course_type, price_inr, discount_price_inr FROM courses WHERE id = ? AND status = 'published'")
      .get(productId) as
      | {
          id: number;
          title_en: string;
          title_hi: string;
          course_type: string;
          price_inr: number;
          discount_price_inr: number;
        }
      | undefined;
    if (!c || c.course_type === 'free') return null;
    const effectiveInr = c.discount_price_inr > 0 && c.discount_price_inr < c.price_inr ? c.discount_price_inr : c.price_inr;
    return {
      title_en: c.title_en,
      title_hi: c.title_hi,
      unit_price_paise: inrToPaise(effectiveInr),
      tax_rate_bps: Number(getSetting('gst_default_rate_bps', '0')) || 0,
      validity_days: c.course_type === 'subscription' ? 180 : 365,
      max_downloads: null,
    };
  }

  if (productType === 'test_series') {
    const ts = db
      .prepare("SELECT id, title_en, title_hi, is_paid, price_inr, discount_price_inr FROM test_series WHERE id = ? AND status = 'published'")
      .get(productId) as
      | {
          id: number;
          title_en: string;
          title_hi: string;
          is_paid: number;
          price_inr: number;
          discount_price_inr: number;
        }
      | undefined;
    if (!ts || !ts.is_paid) return null;
    const effectiveInr = ts.discount_price_inr > 0 && ts.discount_price_inr < ts.price_inr ? ts.discount_price_inr : ts.price_inr;
    return {
      title_en: ts.title_en,
      title_hi: ts.title_hi,
      unit_price_paise: inrToPaise(effectiveInr),
      tax_rate_bps: Number(getSetting('gst_default_rate_bps', '0')) || 0,
      validity_days: 365,
      max_downloads: null,
    };
  }

  if (productType === 'mock_test') {
    const t = db
      .prepare('SELECT id, title_en, title_hi, is_free, test_series_id FROM tests WHERE id = ? AND is_published = 1')
      .get(productId) as
      | { id: number; title_en: string; title_hi: string; is_free: number; test_series_id: number | null }
      | undefined;
    if (!t || t.is_free === 1) return null;
    return {
      title_en: t.title_en,
      title_hi: t.title_hi,
      unit_price_paise: 4900, // ₹49 standard single paid mock test unlock
      tax_rate_bps: Number(getSetting('gst_default_rate_bps', '0')) || 0,
      validity_days: 180,
      max_downloads: null,
    };
  }

  if (productType === 'pdf_material') {
    const m = db
      .prepare(
        `SELECT sm.id, sm.title_en, sm.title_hi, pmc.price_paise, pmc.discount_price_paise, pmc.tax_rate_bps, pmc.max_downloads, pmc.validity_days
         FROM study_materials sm
         INNER JOIN paid_material_catalog pmc ON pmc.material_id = sm.id
         WHERE sm.id = ? AND sm.is_active = 1 AND pmc.is_active = 1`
      )
      .get(productId) as
      | {
          id: number;
          title_en: string;
          title_hi: string;
          price_paise: number;
          discount_price_paise: number;
          tax_rate_bps: number;
          max_downloads: number | null;
          validity_days: number | null;
        }
      | undefined;
    if (!m) return null;
    const effective = m.discount_price_paise > 0 && m.discount_price_paise < m.price_paise ? m.discount_price_paise : m.price_paise;
    return {
      title_en: m.title_en,
      title_hi: m.title_hi,
      unit_price_paise: effective,
      tax_rate_bps: m.tax_rate_bps || Number(getSetting('gst_default_rate_bps', '0')) || 0,
      validity_days: m.validity_days ?? 365,
      max_downloads: m.max_downloads ?? 5,
    };
  }

  if (productType === 'material_bundle') {
    const b = db
      .prepare(
        `SELECT id, title_en, title_hi, price_paise, discount_price_paise, tax_rate_bps, max_downloads_per_pdf, validity_days
         FROM material_bundles WHERE id = ? AND is_active = 1`
      )
      .get(productId) as
      | {
          id: number;
          title_en: string;
          title_hi: string;
          price_paise: number;
          discount_price_paise: number;
          tax_rate_bps: number;
          max_downloads_per_pdf: number | null;
          validity_days: number | null;
        }
      | undefined;
    if (!b) return null;
    const effective = b.discount_price_paise > 0 && b.discount_price_paise < b.price_paise ? b.discount_price_paise : b.price_paise;
    return {
      title_en: b.title_en,
      title_hi: b.title_hi,
      unit_price_paise: effective,
      tax_rate_bps: b.tax_rate_bps || Number(getSetting('gst_default_rate_bps', '0')) || 0,
      validity_days: b.validity_days ?? 365,
      max_downloads: b.max_downloads_per_pdf ?? 8,
    };
  }

  if (productType === 'subscription_plan') {
    const p = db
      .prepare(
        `SELECT id, name_en, name_hi, price_paise, discount_price_paise, tax_rate_bps, duration_days
         FROM subscription_plans WHERE id = ? AND is_active = 1`
      )
      .get(productId) as
      | {
          id: number;
          name_en: string;
          name_hi: string;
          price_paise: number;
          discount_price_paise: number;
          tax_rate_bps: number;
          duration_days: number;
        }
      | undefined;
    if (!p) return null;
    const effective = p.discount_price_paise > 0 && p.discount_price_paise < p.price_paise ? p.discount_price_paise : p.price_paise;
    return {
      title_en: p.name_en,
      title_hi: p.name_hi,
      unit_price_paise: effective,
      tax_rate_bps: p.tax_rate_bps || Number(getSetting('gst_default_rate_bps', '0')) || 0,
      validity_days: p.duration_days,
      max_downloads: null,
    };
  }

  if (productType === 'course_bundle') {
    const cb = db
      .prepare(
        `SELECT id, title_en, title_hi, price_paise, discount_price_paise, tax_rate_bps, validity_days
         FROM course_bundles WHERE id = ? AND is_active = 1`
      )
      .get(productId) as
      | {
          id: number;
          title_en: string;
          title_hi: string;
          price_paise: number;
          discount_price_paise: number;
          tax_rate_bps: number;
          validity_days: number;
        }
      | undefined;
    if (!cb) return null;
    const effective = cb.discount_price_paise > 0 && cb.discount_price_paise < cb.price_paise ? cb.discount_price_paise : cb.price_paise;
    return {
      title_en: cb.title_en,
      title_hi: cb.title_hi,
      unit_price_paise: effective,
      tax_rate_bps: cb.tax_rate_bps || Number(getSetting('gst_default_rate_bps', '0')) || 0,
      validity_days: cb.validity_days ?? 365,
      max_downloads: null,
    };
  }

  return null;
}

function userAlreadyOwnsActiveProduct(userId: number, productType: ProductType, productId: number): boolean {
  const db = getDb();
  if (productType === 'course') {
    const row = db
      .prepare('SELECT status, expires_at FROM course_enrollments WHERE user_id = ? AND course_id = ?')
      .get(userId, productId) as { status: string; expires_at: string | null } | undefined;
    return Boolean(row && isEntitlementActive({ status: row.status, expiresAt: row.expires_at }));
  }
  if (productType === 'test_series' || productType === 'mock_test' || productType === 'pdf_material') {
    const row = db
      .prepare(
        'SELECT status, expires_at, downloads_used, max_downloads FROM user_product_entitlements WHERE user_id = ? AND product_type = ? AND product_id = ?'
      )
      .get(userId, productType, productId) as
      | { status: string; expires_at: string | null; downloads_used: number; max_downloads: number | null }
      | undefined;
    return Boolean(
      row &&
        isEntitlementActive({
          status: row.status,
          expiresAt: row.expires_at,
          downloadsUsed: row.downloads_used,
          maxDownloads: row.max_downloads,
        })
    );
  }
  // Subscriptions and bundles can be renewed/extended
  return false;
}

function buildCartStateForUser(
  userId: number,
  options?: { billingStateCode?: string; walletRequestedPaise?: number }
) {
  const db = getDb();
  db.prepare('INSERT OR IGNORE INTO carts (user_id) VALUES (?)').run(userId);
  const cart = db.prepare('SELECT * FROM carts WHERE user_id = ?').get(userId) as {
    id: number;
    coupon_code: string | null;
  };

  const rawItems = db
    .prepare('SELECT id, product_type, product_id, quantity FROM cart_items WHERE cart_id = ? ORDER BY id ASC')
    .all(cart.id) as Array<{ id: number; product_type: ProductType; product_id: number; quantity: number }>;

  const pricingInputs: Array<CartPricingInputItem & { cart_item_id: number }> = [];
  for (const row of rawItems) {
    const prod = resolveAuthoritativeProduct(row.product_type, row.product_id);
    if (!prod) continue;
    pricingInputs.push({
      cart_item_id: row.id,
      product_type: row.product_type,
      product_id: row.product_id,
      title_en: prod.title_en,
      title_hi: prod.title_hi,
      unit_price_paise: prod.unit_price_paise,
      quantity: row.product_type === 'material_bundle' ? Math.max(1, Math.min(5, row.quantity)) : 1,
      tax_rate_bps: prod.tax_rate_bps,
      validity_days: prod.validity_days,
    });
  }

  let couponContext: {
    coupon: CouponRule;
    totalRedemptions: number;
    userRedemptions: number;
    userPriorPaidOrders: number;
  } | null = null;
  let couponLookupError: string | null = null;

  if (cart.coupon_code) {
    const cRow = db
      .prepare('SELECT * FROM coupons WHERE UPPER(code) = UPPER(?)')
      .get(cart.coupon_code) as CouponRule | undefined;
    if (!cRow) {
      couponLookupError = 'Coupon code not found.';
    } else {
      const totalRedemptions = (
        db
          .prepare("SELECT COUNT(*) as c FROM coupon_redemptions WHERE coupon_id = ? AND status = 'applied'")
          .get(cRow.id) as { c: number }
      ).c;
      const userRedemptions = (
        db
          .prepare("SELECT COUNT(*) as c FROM coupon_redemptions WHERE coupon_id = ? AND user_id = ? AND status = 'applied'")
          .get(cRow.id, userId) as { c: number }
      ).c;
      const userPriorPaidOrders = (
        db
          .prepare("SELECT COUNT(*) as c FROM orders WHERE user_id = ? AND status IN ('paid', 'partially_refunded')")
          .get(userId) as { c: number }
      ).c;
      couponContext = {
        coupon: cRow,
        totalRedemptions,
        userRedemptions,
        userPriorPaidOrders,
      };
    }
  }

  const walletOn = isWalletEnabled();
  const walletRow = walletOn
    ? (db.prepare('SELECT balance_paise FROM wallets WHERE user_id = ?').get(userId) as
        | { balance_paise: number }
        | undefined)
    : undefined;
  const walletBalancePaise = walletRow?.balance_paise ?? 0;

  const summary = computeCartTotals({
    items: pricingInputs,
    taxConfig: getTaxConfig(),
    billingStateCode: options?.billingStateCode,
    couponContext,
    walletEnabled: walletOn,
    walletAvailablePaise: walletBalancePaise,
    walletRequestedPaise: options?.walletRequestedPaise ?? 0,
  });

  if (couponLookupError && !summary.coupon_error) {
    summary.coupon_error = couponLookupError;
  }

  // Evaluate active public coupons against the current cart so checkout can show real eligibility & savings
  const availableCoupons = evaluateAvailableCouponsForCart(userId, pricingInputs);

  return {
    cartId: cart.id,
    couponCode: cart.coupon_code,
    couponId: couponContext?.coupon.id ?? null,
    walletEnabled: walletOn,
    walletBalancePaise,
    itemsWithIds: summary.items.map((it, idx) => ({
      ...it,
      cart_item_id: pricingInputs[idx]?.cart_item_id,
    })),
    availableCoupons,
    summary: {
      ...summary,
      is_intra_state: summary.tax_type !== 'igst',
    },
  };
}

function evaluateAvailableCouponsForCart(userId: number, items: CartPricingInputItem[]) {
  const db = getDb();
  const userPriorPaidOrders = (
    db
      .prepare("SELECT COUNT(*) as c FROM orders WHERE user_id = ? AND status IN ('paid', 'partially_refunded')")
      .get(userId) as { c: number }
  ).c;

  // Include active general coupons + any personal referral reward coupons earned by this user
  const rows = db
    .prepare(
      `SELECT c.*
       FROM coupons c
       LEFT JOIN referral_rewards rr ON UPPER(rr.reward_coupon_code) = UPPER(c.code)
       WHERE c.is_active = 1
         AND (c.expires_at IS NULL OR c.expires_at >= datetime('now'))
         AND (rr.id IS NULL OR rr.referrer_user_id = ?)
       ORDER BY c.id ASC`
    )
    .all(userId) as unknown as Array<CouponRule & { title_en: string; title_hi: string }>;

  return rows.map((cRow) => {
    const totalRedemptions = (
      db
        .prepare("SELECT COUNT(*) as c FROM coupon_redemptions WHERE coupon_id = ? AND status = 'applied'")
        .get(cRow.id) as { c: number }
    ).c;
    const userRedemptions = (
      db
        .prepare("SELECT COUNT(*) as c FROM coupon_redemptions WHERE coupon_id = ? AND user_id = ? AND status = 'applied'")
        .get(cRow.id, userId) as { c: number }
    ).c;

    const evalRes =
      items.length === 0
        ? { valid: false, reason: 'Add an item to your cart to apply this coupon.', discountPaise: 0 }
        : validateCouponForCart({
            coupon: cRow,
            items,
            totalRedemptions,
            userRedemptions,
            userPriorPaidOrders,
          });

    return {
      id: cRow.id,
      code: cRow.code,
      title_en: cRow.title_en,
      title_hi: cRow.title_hi,
      discount_type: cRow.discount_type,
      discount_value: cRow.discount_value,
      min_order_paise: cRow.min_order_paise,
      max_discount_paise: cRow.max_discount_paise,
      first_purchase_only: cRow.first_purchase_only,
      applicable_product_type: cRow.applicable_product_type,
      expires_at: cRow.expires_at,
      eligible: evalRes.valid,
      ineligible_reason: evalRes.valid ? null : evalRes.reason || 'Not eligible for current cart.',
      estimated_discount_paise: evalRes.valid ? evalRes.discountPaise : 0,
    };
  });
}

/**
 * Transactional Settlement & Entitlement Activation.
 * Called ONLY after verified Razorpay signature OR verified Razorpay webhook.
 * Completely idempotent when called repeatedly for the same paid order.
 */
function settlePaidOrderTransactionally(params: {
  orderId: number;
  gatewayPaymentId: string;
  gatewaySignature: string;
  reportedAmountPaise: number;
  method: string;
  verifiedVia: 'checkout_signature' | 'webhook' | 'reconciliation';
  ipAddress: string;
}): {
  alreadySettled: boolean;
  orderNumber: string;
  invoiceNumber: string;
} {
  const db = getDb();

  db.exec('BEGIN IMMEDIATE');
  try {
    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(params.orderId) as Record<string, unknown> | undefined;
    if (!order) {
      throw new Error('Order not found.');
    }

    const expectedPaise = Number(order.final_paise);
    if (!verifyPaymentAmountPaise(expectedPaise, params.reportedAmountPaise)) {
      throw new Error(`Payment amount mismatch: expected ${expectedPaise} paise, got ${params.reportedAmountPaise} paise.`);
    }

    if (String(order.status) === 'paid') {
      const existingInv = db
        .prepare('SELECT invoice_number FROM invoices WHERE order_id = ?')
        .get(params.orderId) as { invoice_number: string } | undefined;
      db.exec('COMMIT');
      return {
        alreadySettled: true,
        orderNumber: String(order.order_number),
        invoiceNumber: existingInv?.invoice_number || '',
      };
    }

    const userId = Number(order.user_id);
    const userRow = db.prepare('SELECT id, name, email FROM users WHERE id = ?').get(userId) as {
      id: number;
      name: string;
      email: string;
    };

    // 1. Atomic coupon usage lock re-validation before finalizing
    if (order.coupon_id) {
      const coupon = db.prepare('SELECT * FROM coupons WHERE id = ?').get(Number(order.coupon_id)) as
        | CouponRule
        | undefined;
      if (coupon) {
        const totalUsed = (
          db
            .prepare("SELECT COUNT(*) as c FROM coupon_redemptions WHERE coupon_id = ? AND status = 'applied'")
            .get(coupon.id) as { c: number }
        ).c;
        const userUsed = (
          db
            .prepare("SELECT COUNT(*) as c FROM coupon_redemptions WHERE coupon_id = ? AND user_id = ? AND status = 'applied'")
            .get(coupon.id, userId) as { c: number }
        ).c;

        if (coupon.total_usage_limit && totalUsed >= coupon.total_usage_limit) {
          throw new Error('Coupon total usage limit was exhausted concurrently.');
        }
        if (coupon.per_user_limit && userUsed >= coupon.per_user_limit) {
          throw new Error('Per-user coupon usage limit exceeded.');
        }

        db.prepare(
          `INSERT OR IGNORE INTO coupon_redemptions (coupon_id, user_id, order_id, discount_paise, status)
           VALUES (?, ?, ?, ?, 'applied')`
        ).run(coupon.id, userId, params.orderId, Number(order.discount_paise || 0));
      }
    }

    // 2. Debit optional wallet credit through immutable ledger if applied
    const walletApplied = Number(order.wallet_applied_paise || 0);
    if (walletApplied > 0 && isWalletEnabled()) {
      postWalletLedgerEntry({
        userId,
        txnType: 'debit',
        sourceType: 'order_debit',
        amountPaise: walletApplied,
        referenceId: String(order.order_number),
        description: `Applied toward order ${order.order_number}`,
        actorUserId: userId,
      });
    }

    // 3. Update payment & order statuses
    const payment = db
      .prepare('SELECT * FROM payments WHERE order_id = ? ORDER BY id DESC LIMIT 1')
      .get(params.orderId) as { id: number; status: string } | undefined;

    if (payment) {
      db.prepare(
        `UPDATE payments
         SET gateway_payment_id = ?, gateway_signature = ?, status = 'captured', method = ?,
             signature_verified = 1, verified_via = ?, captured_at = datetime('now'), updated_at = datetime('now')
         WHERE id = ?`
      ).run(
        params.gatewayPaymentId,
        params.gatewaySignature,
        params.method || 'upi',
        params.verifiedVia,
        payment.id
      );

      db.prepare(
        `INSERT INTO payment_events (payment_id, order_id, event_type, from_status, to_status, details_json)
         VALUES (?, ?, 'payment.captured', ?, 'captured', ?)`
      ).run(
        payment.id,
        params.orderId,
        payment.status,
        JSON.stringify({ verified_via: params.verifiedVia, method: params.method || 'upi' })
      );
    }

    db.prepare(
      `UPDATE orders
       SET status = 'paid', payment_method = ?, gateway_payment_id = ?, paid_at = datetime('now'), updated_at = datetime('now')
       WHERE id = ?`
    ).run(params.method || 'upi', params.gatewayPaymentId, params.orderId);

    // 4. Grant entitlements for every order item
    const items = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(params.orderId) as Array<{
      id: number;
      product_type: ProductType;
      product_id: number;
      title_en: string;
      title_hi: string;
      final_paise: number;
      taxable_paise: number;
      validity_days: number | null;
    }>;

    for (const item of items) {
      const expiresAt = item.validity_days
        ? new Date(Date.now() + item.validity_days * 24 * 60 * 60 * 1000).toISOString()
        : null;

      if (item.product_type === 'course') {
        // Snapshot the instructor's revenue share exactly once at verified settlement.
        const courseOwner = db
          .prepare(
            `SELECT c.instructor_user_id, p.revenue_share_percent
             FROM courses c LEFT JOIN instructor_payout_profiles p ON p.user_id = c.instructor_user_id
             WHERE c.id = ?`
          )
          .get(item.product_id) as { instructor_user_id: number | null; revenue_share_percent: number | null } | undefined;
        if (courseOwner?.instructor_user_id) {
          const configuredShare = courseOwner.revenue_share_percent !== null && courseOwner.revenue_share_percent !== undefined
            ? Number(courseOwner.revenue_share_percent) * 100
            : Number(getSetting('instructor_revenue_share_bps', '7000'));
          const shareBpsRaw = configuredShare;
          const shareBps = Number.isSafeInteger(shareBpsRaw) && shareBpsRaw >= 0 && shareBpsRaw <= 10000 ? shareBpsRaw : 7000;
          const grossPaiseRaw = Number(item.taxable_paise ?? item.final_paise ?? 0);
          const grossPaise = Number.isSafeInteger(grossPaiseRaw) && grossPaiseRaw >= 0 ? grossPaiseRaw : 0;
          const split = calculateInstructorRevenueSplit(grossPaise, shareBps);
          db.prepare(
            `INSERT OR IGNORE INTO instructor_earnings
             (instructor_user_id, course_id, order_id, order_item_id, student_user_id, gross_paise,
              platform_fee_paise, net_earning_paise, revenue_share_bps, status)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')`
          ).run(
            courseOwner.instructor_user_id,
            item.product_id,
            params.orderId,
            item.id,
            userId,
            grossPaise,
            split.platformFeePaise,
            split.instructorNetPaise,
            shareBps
          );
        }
        enrollStudentInCourse({
          userId,
          courseId: item.product_id,
          enrollmentType: 'paid',
          paymentReference: params.gatewayPaymentId,
          amountPaidInr: item.final_paise / 100,
          expiresAt,
          notes: `Verified payment for order ${order.order_number}`,
        });
      } else if (item.product_type === 'test_series' || item.product_type === 'mock_test') {
        db.prepare(
          `INSERT INTO user_product_entitlements
           (user_id, order_id, product_type, product_id, status, starts_at, expires_at, updated_at)
           VALUES (?, ?, ?, ?, 'active', datetime('now'), ?, datetime('now'))
           ON CONFLICT(user_id, product_type, product_id) DO UPDATE SET
             order_id = excluded.order_id,
             status = 'active',
             expires_at = excluded.expires_at,
             updated_at = datetime('now')`
        ).run(userId, params.orderId, item.product_type, item.product_id, expiresAt);
      } else if (item.product_type === 'pdf_material') {
        const meta = resolveAuthoritativeProduct('pdf_material', item.product_id);
        db.prepare(
          `INSERT INTO user_product_entitlements
           (user_id, order_id, product_type, product_id, status, starts_at, expires_at, max_downloads, downloads_used, updated_at)
           VALUES (?, ?, 'pdf_material', ?, 'active', datetime('now'), ?, ?, 0, datetime('now'))
           ON CONFLICT(user_id, product_type, product_id) DO UPDATE SET
             order_id = excluded.order_id,
             status = 'active',
             expires_at = excluded.expires_at,
             max_downloads = excluded.max_downloads,
             downloads_used = 0,
             updated_at = datetime('now')`
        ).run(userId, params.orderId, item.product_id, expiresAt, meta?.max_downloads ?? 5);
      } else if (item.product_type === 'material_bundle') {
        const bundleMeta = resolveAuthoritativeProduct('material_bundle', item.product_id);
        db.prepare(
          `INSERT INTO user_product_entitlements
           (user_id, order_id, product_type, product_id, status, starts_at, expires_at, updated_at)
           VALUES (?, ?, 'material_bundle', ?, 'active', datetime('now'), ?, datetime('now'))
           ON CONFLICT(user_id, product_type, product_id) DO UPDATE SET
             order_id = excluded.order_id,
             status = 'active',
             expires_at = excluded.expires_at,
             updated_at = datetime('now')`
        ).run(userId, params.orderId, item.product_id, expiresAt);

        const bundleItems = db
          .prepare('SELECT material_id FROM material_bundle_items WHERE bundle_id = ?')
          .all(item.product_id) as Array<{ material_id: number }>;
        for (const bi of bundleItems) {
          db.prepare(
            `INSERT INTO user_product_entitlements
             (user_id, order_id, product_type, product_id, status, starts_at, expires_at, max_downloads, downloads_used, updated_at)
             VALUES (?, ?, 'pdf_material', ?, 'active', datetime('now'), ?, ?, 0, datetime('now'))
             ON CONFLICT(user_id, product_type, product_id) DO UPDATE SET
               order_id = excluded.order_id,
               status = 'active',
               expires_at = excluded.expires_at,
               max_downloads = excluded.max_downloads,
               downloads_used = 0,
               updated_at = datetime('now')`
          ).run(userId, params.orderId, bi.material_id, expiresAt, bundleMeta?.max_downloads ?? 8);
        }
      } else if (item.product_type === 'subscription_plan') {
        const plan = db.prepare('SELECT * FROM subscription_plans WHERE id = ?').get(item.product_id) as
          | Record<string, unknown>
          | undefined;
        if (plan) {
          // Extend from active expiry if renewing same plan, else start now
          const existingActive = db
            .prepare(
              `SELECT id, expires_at FROM subscriptions
               WHERE user_id = ? AND plan_id = ? AND status = 'active' AND expires_at > datetime('now')
               ORDER BY expires_at DESC LIMIT 1`
            )
            .get(userId, item.product_id) as { id: number; expires_at: string } | undefined;

          const baseMs = existingActive ? new Date(existingActive.expires_at).getTime() : Date.now();
          const subExpiresAt = new Date(
            baseMs + Number(plan.duration_days || 30) * 24 * 60 * 60 * 1000
          ).toISOString();

          const subRes = db
            .prepare(
              `INSERT INTO subscriptions (user_id, plan_id, order_id, status, starts_at, expires_at)
               VALUES (?, ?, ?, 'active', datetime('now'), ?)`
            )
            .run(userId, item.product_id, params.orderId, subExpiresAt);
          const subId = Number(subRes.lastInsertRowid);

          if (Number(plan.includes_all_courses) === 1) {
            db.prepare(
              `INSERT INTO subscription_entitlements (subscription_id, user_id, entitlement_scope, target_id, status, expires_at)
               VALUES (?, ?, 'all_courses', NULL, 'active', ?)`
            ).run(subId, userId, subExpiresAt);
            // Also enroll user in published courses for seamless LMS access
            const courses = db
              .prepare("SELECT id FROM courses WHERE status = 'published'")
              .all() as Array<{ id: number }>;
            for (const c of courses) {
              enrollStudentInCourse({
                userId,
                courseId: c.id,
                enrollmentType: 'subscription',
                paymentReference: params.gatewayPaymentId,
                amountPaidInr: 0,
                expiresAt: subExpiresAt,
                notes: `Included with subscription #${subId}`,
              });
            }
          }
          if (Number(plan.includes_all_test_series) === 1) {
            db.prepare(
              `INSERT INTO subscription_entitlements (subscription_id, user_id, entitlement_scope, target_id, status, expires_at)
               VALUES (?, ?, 'all_test_series', NULL, 'active', ?)`
            ).run(subId, userId, subExpiresAt);
          }
          if (Number(plan.includes_all_pdfs) === 1) {
            db.prepare(
              `INSERT INTO subscription_entitlements (subscription_id, user_id, entitlement_scope, target_id, status, expires_at)
               VALUES (?, ?, 'all_pdfs', NULL, 'active', ?)`
            ).run(subId, userId, subExpiresAt);
          }

          pushFinanceNotification(
            userId,
            `Subscription Activated: ${plan.name_en}`,
            `सदस्यता सक्रिय: ${plan.name_hi}`,
            `Your ${plan.name_en} is active until ${subExpiresAt.slice(0, 10)}.`,
            `आपकी ${plan.name_hi} योजना ${subExpiresAt.slice(0, 10)} तक सक्रिय है।`
          );
        }
      } else if (item.product_type === 'course_bundle') {
        const bundleCourses = db
          .prepare('SELECT course_id FROM course_bundle_courses WHERE bundle_id = ?')
          .all(item.product_id) as Array<{ course_id: number }>;
        for (const bc of bundleCourses) {
          enrollStudentInCourse({
            userId,
            courseId: bc.course_id,
            enrollmentType: 'paid',
            paymentReference: params.gatewayPaymentId,
            amountPaidInr: 0,
            expiresAt,
            notes: `Combo bundle #${item.product_id} (order ${order.order_number})`,
          });
        }

        const bundleSeries = db
          .prepare('SELECT test_series_id FROM course_bundle_test_series WHERE bundle_id = ?')
          .all(item.product_id) as Array<{ test_series_id: number }>;
        for (const bs of bundleSeries) {
          db.prepare(
            `INSERT INTO user_product_entitlements
             (user_id, order_id, product_type, product_id, status, starts_at, expires_at, updated_at)
             VALUES (?, ?, 'test_series', ?, 'active', datetime('now'), ?, datetime('now'))
             ON CONFLICT(user_id, product_type, product_id) DO UPDATE SET
               order_id = excluded.order_id,
               status = 'active',
               expires_at = excluded.expires_at,
               updated_at = datetime('now')`
          ).run(userId, params.orderId, bs.test_series_id, expiresAt);
        }

        db.prepare(
          `INSERT INTO user_product_entitlements
           (user_id, order_id, product_type, product_id, status, starts_at, expires_at, updated_at)
           VALUES (?, ?, 'course_bundle', ?, 'active', datetime('now'), ?, datetime('now'))
           ON CONFLICT(user_id, product_type, product_id) DO UPDATE SET
             order_id = excluded.order_id,
             status = 'active',
             expires_at = excluded.expires_at,
             updated_at = datetime('now')`
        ).run(userId, params.orderId, item.product_id, expiresAt);
      }
    }

    // 5. Generate sequential GST / Payment Invoice
    const invSeq = (db.prepare('SELECT COUNT(*) as c FROM invoices').get() as { c: number }).c + 1;
    const invoiceNumber = generateInvoiceNumber(invSeq);
    db.prepare(
      `INSERT OR IGNORE INTO invoices
       (invoice_number, order_id, user_id, billing_name, billing_email, billing_address, billing_state, billing_pin, billing_gstin,
        seller_name, seller_address, seller_gstin, original_paise, discount_paise, taxable_paise, cgst_paise, sgst_paise, igst_paise,
        tax_paise, wallet_applied_paise, final_paise)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      invoiceNumber,
      params.orderId,
      userId,
      String(order.billing_name || userRow.name),
      userRow.email,
      String(order.billing_address || ''),
      String(order.billing_state || ''),
      String(order.billing_pin || ''),
      String(order.billing_gstin || ''),
      getSetting('seller_legal_name', 'TaiyariDesk Education Services'),
      getSetting('seller_address', 'Kanke Road, Ranchi, Jharkhand 834008'),
      getSetting('seller_gstin', ''),
      Number(order.original_paise),
      Number(order.discount_paise),
      Number(order.taxable_paise),
      Number(order.cgst_paise),
      Number(order.sgst_paise),
      Number(order.igst_paise),
      Number(order.tax_paise),
      Number(order.wallet_applied_paise),
      Number(order.final_paise)
    );

    // 6. Evaluate Referral Eligibility (never on bare registration; strictly after first verified paid order >= min threshold)
    if (getSetting('referral_enabled', '1') === '1') {
      const refRow = db
        .prepare('SELECT * FROM referrals WHERE referred_user_id = ?')
        .get(userId) as
        | { id: number; referrer_user_id: number; status: string }
        | undefined;
      if (refRow) {
        const priorPaidCount = (
          db
            .prepare("SELECT COUNT(*) as c FROM orders WHERE user_id = ? AND status = 'paid' AND id != ?")
            .get(userId, params.orderId) as { c: number }
        ).c;
        const alreadyRewarded = Boolean(
          db.prepare('SELECT id FROM referral_rewards WHERE referral_id = ?').get(refRow.id)
        );
        const minPaise = Number(getSetting('referral_min_order_paise', '19900')) || 19900;
        const elig = checkReferralEligibility({
          referrerUserId: refRow.referrer_user_id,
          referredUserId: userId,
          orderFinalPaise: Number(order.final_paise),
          minOrderPaise: minPaise,
          alreadyRewarded,
          isFirstPaidOrder: priorPaidCount === 0,
        });
        if (elig.eligible) {
          const rewardType = getSetting('referral_reward_type', 'coupon');
          const rewardPaise = Number(getSetting('referral_reward_paise', '10000')) || 10000;
          db.prepare(
            "UPDATE referrals SET status = 'qualified', qualifying_order_id = ?, qualified_at = datetime('now') WHERE id = ?"
          ).run(params.orderId, refRow.id);
          db.prepare(
            `INSERT INTO referral_rewards (referral_id, referrer_user_id, reward_type, reward_paise, status)
             VALUES (?, ?, ?, ?, 'pending_approval')`
          ).run(refRow.id, refRow.referrer_user_id, rewardType, rewardPaise);

          pushFinanceNotification(
            refRow.referrer_user_id,
            'Referral Qualified for Reward Review!',
            'रेफरल पुरस्कार के लिए पात्र!',
            `Your invited friend completed a verified order (${formatInrFromPaise(Number(order.final_paise))}). Your ${formatInrFromPaise(rewardPaise)} reward is queued for approval.`,
            `आपके आमंत्रित मित्र ने सत्यापित ऑर्डर (${formatInrFromPaise(Number(order.final_paise))}) पूरा किया। आपका ${formatInrFromPaise(rewardPaise)} पुरस्कार समीक्षा हेतु दर्ज हो गया है।`
          );
        }
      }
    }

    // 7. Clear user's cart
    const userCart = db.prepare('SELECT id FROM carts WHERE user_id = ?').get(userId) as { id: number } | undefined;
    if (userCart) {
      db.prepare('DELETE FROM cart_items WHERE cart_id = ?').run(userCart.id);
      db.prepare("UPDATE carts SET coupon_code = NULL, updated_at = datetime('now') WHERE id = ?").run(userCart.id);
    }

    // 8. Notify student & audit log
    pushFinanceNotification(
      userId,
      `Payment Confirmed — ${order.order_number}`,
      `भुगतान सफल — ${order.order_number}`,
      `Payment of ${formatInrFromPaise(Number(order.final_paise))} verified. Invoice ${invoiceNumber} is ready and your entitlements are active.`,
      `${formatInrFromPaise(Number(order.final_paise))} का भुगतान सत्यापित हुआ। चालान ${invoiceNumber} तैयार है और आपकी सामग्री सक्रिय हो गई है।`
    );

    logAudit(db, {
      actorUserId: userId,
      actorEmail: userRow.email,
      action: 'payment.verified_settled',
      entityType: 'order',
      entityId: params.orderId,
      details: `Order ${order.order_number} settled (${params.verifiedVia}), invoice ${invoiceNumber}, ref ${params.gatewayPaymentId}`,
      ipAddress: params.ipAddress,
    });

    db.exec('COMMIT');
    return {
      alreadySettled: false,
      orderNumber: String(order.order_number),
      invoiceNumber,
    };
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function createPhase4Router() {
  const router = express.Router();

  // =========================================================================
  // 1. PUBLIC STOREFRONT & SAFE PAYMENT CONFIG (ZERO SECRETS EXPOSED)
  // =========================================================================

  router.get('/public/payment-config', (_req, res) => {
    const gw = getGatewayRuntimeConfig();
    const tax = getTaxConfig();
    return res.json({
      gateway: {
        provider: 'razorpay',
        enabled: gw.enabled,
        mode: gw.mode,
        keyId: gw.hasRealKeys ? gw.keyId : '',
        hasRealKeys: gw.hasRealKeys,
        simulatorAvailable: gw.simulatorAvailable,
      },
      tax: {
        gstEnabled: tax.gstEnabled,
        pricingMode: tax.pricingMode,
        defaultGstRateBps: tax.defaultGstRateBps,
        sellerStateCode: tax.sellerStateCode,
      },
      walletEnabled: isWalletEnabled(),
      referral: {
        enabled: getSetting('referral_enabled', '1') === '1',
        minOrderPaise: Number(getSetting('referral_min_order_paise', '19900')) || 19900,
        rewardType: getSetting('referral_reward_type', 'coupon'),
        rewardPaise: Number(getSetting('referral_reward_paise', '10000')) || 10000,
      },
    });
  });

  router.get('/public/plans', (req: AuthedRequest, res) => {
    const db = getDb();
    const user = resolveBearerUser(req);
    const plans = db
      .prepare('SELECT * FROM subscription_plans WHERE is_active = 1 ORDER BY sort_order ASC, id ASC')
      .all() as Array<Record<string, unknown>>;

    let activePlanIds = new Set<number>();
    if (user) {
      const subs = db
        .prepare("SELECT plan_id FROM subscriptions WHERE user_id = ? AND status = 'active' AND expires_at > datetime('now')")
        .all(user.id) as Array<{ plan_id: number }>;
      activePlanIds = new Set(subs.map((s) => s.plan_id));
    }

    return res.json({
      plans: plans.map((p) => ({
        ...p,
        is_active_for_user: activePlanIds.has(Number(p.id)),
      })),
    });
  });

  router.get('/public/store/materials', (req: AuthedRequest, res) => {
    const db = getDb();
    const user = resolveBearerUser(req);

    const materials = db
      .prepare(
        `SELECT sm.id, sm.title_en, sm.title_hi, sm.description_en, sm.description_hi,
                sm.subject_name, sm.chapter_name, sm.file_name, sm.file_size_bytes, sm.download_count,
                pmc.price_paise, pmc.discount_price_paise, pmc.max_downloads, pmc.validity_days
         FROM study_materials sm
         INNER JOIN paid_material_catalog pmc ON pmc.material_id = sm.id
         WHERE sm.is_active = 1 AND pmc.is_active = 1
         ORDER BY sm.id DESC`
      )
      .all() as Array<Record<string, unknown>>;

    const bundles = db
      .prepare('SELECT * FROM material_bundles WHERE is_active = 1 ORDER BY id DESC')
      .all() as Array<Record<string, unknown>>;

    const bundleItems = db
      .prepare(
        `SELECT mbi.bundle_id, sm.id as material_id, sm.title_en, sm.title_hi
         FROM material_bundle_items mbi
         INNER JOIN study_materials sm ON sm.id = mbi.material_id`
      )
      .all() as Array<{ bundle_id: number; material_id: number; title_en: string; title_hi: string }>;

    return res.json({
      materials: materials.map((m) => ({
        ...m,
        has_access: user ? checkPaidMaterialEntitlement(user.id, Number(m.id)).allowed : false,
      })),
      bundles: bundles.map((b) => ({
        ...b,
        items: bundleItems.filter((bi) => bi.bundle_id === Number(b.id)),
      })),
    });
  });

  router.get('/public/store/bundles', (req: AuthedRequest, res) => {
    const db = getDb();
    const user = resolveBearerUser(req);
    const bundles = db
      .prepare('SELECT * FROM course_bundles WHERE is_active = 1 ORDER BY is_featured DESC, id DESC')
      .all() as Array<Record<string, unknown>>;

    const courseLinks = db
      .prepare(
        `SELECT cbc.bundle_id, c.id as course_id, c.slug, c.title_en, c.title_hi, c.price_inr, c.discount_price_inr, c.thumbnail_url
         FROM course_bundle_courses cbc
         INNER JOIN courses c ON c.id = cbc.course_id`
      )
      .all() as Array<Record<string, unknown>>;

    const seriesLinks = db
      .prepare(
        `SELECT cbts.bundle_id, ts.id as test_series_id, ts.slug, ts.title_en, ts.title_hi, ts.price_inr, ts.discount_price_inr
         FROM course_bundle_test_series cbts
         INNER JOIN test_series ts ON ts.id = cbts.test_series_id`
      )
      .all() as Array<Record<string, unknown>>;

    const enriched = bundles.map((b) => {
      const bid = Number(b.id);
      const courses = courseLinks.filter((cl) => Number(cl.bundle_id) === bid);
      const testSeries = seriesLinks.filter((sl) => Number(sl.bundle_id) === bid);
      const individualTotalInr =
        courses.reduce((acc, c) => acc + Number((Number(c.discount_price_inr) > 0 && Number(c.discount_price_inr) < Number(c.price_inr)) ? c.discount_price_inr : c.price_inr || 0), 0) +
        testSeries.reduce((acc, ts) => acc + Number((Number(ts.discount_price_inr) > 0 && Number(ts.discount_price_inr) < Number(ts.price_inr)) ? ts.discount_price_inr : ts.price_inr || 0), 0);
      const owned = user
        ? Boolean(
            db
              .prepare(
                "SELECT id FROM user_product_entitlements WHERE user_id = ? AND product_type = 'course_bundle' AND product_id = ? AND status = 'active' AND (expires_at IS NULL OR expires_at > datetime('now'))"
              )
              .get(user.id, bid)
          )
        : false;
      return {
        ...b,
        courses,
        testSeries,
        individual_total_inr: individualTotalInr,
        has_access: owned,
      };
    });

    return res.json({ bundles: enriched });
  });

  // =========================================================================
  // 2. UNIFIED SHOPPING CART (COURSES, TEST SERIES, TESTS, PDFS, PLANS)
  // =========================================================================

  router.get('/cart', requireAuth, (req: AuthedRequest, res) => {
    const billingState = String(req.query.billing_state || '');
    const walletPaise = Number(req.query.wallet_paise || 0);
    const state = buildCartStateForUser(req.user!.id, {
      billingStateCode: billingState,
      walletRequestedPaise: walletPaise,
    });
    return res.json(state);
  });

  router.post('/cart/items', requireAuth, (req: AuthedRequest, res) => {
    const { product_type, product_id, quantity } = req.body || {};
    const validTypes: ProductType[] = [
      'course',
      'test_series',
      'mock_test',
      'pdf_material',
      'material_bundle',
      'subscription_plan',
      'course_bundle',
    ];
    if (!validTypes.includes(product_type)) {
      return res.status(400).json({ error: 'Unsupported product type.' });
    }
    const pid = Number(product_id);
    if (!Number.isInteger(pid) || pid <= 0) {
      return res.status(400).json({ error: 'Valid product ID is required.' });
    }

    const prod = resolveAuthoritativeProduct(product_type, pid);
    if (!prod) {
      return res.status(404).json({ error: 'Paid product not found or not available for purchase.' });
    }

    if (userAlreadyOwnsActiveProduct(req.user!.id, product_type, pid)) {
      return res.status(409).json({
        error: 'You already have active access to this item. Duplicate purchase is prevented.',
      });
    }

    const db = getDb();
    db.prepare('INSERT OR IGNORE INTO carts (user_id) VALUES (?)').run(req.user!.id);
    const cart = db.prepare('SELECT id FROM carts WHERE user_id = ?').get(req.user!.id) as { id: number };
    const qty = product_type === 'material_bundle' ? Math.max(1, Math.min(5, Number(quantity) || 1)) : 1;

    db.prepare(
      `INSERT INTO cart_items (cart_id, product_type, product_id, quantity)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(cart_id, product_type, product_id) DO UPDATE SET quantity = excluded.quantity`
    ).run(cart.id, product_type, pid, qty);
    db.prepare("UPDATE carts SET updated_at = datetime('now') WHERE id = ?").run(cart.id);

    return res.status(201).json(buildCartStateForUser(req.user!.id));
  });

  router.patch('/cart/items/:itemId', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const itemId = Number(req.params.itemId);
    const qty = Math.max(1, Math.min(5, Number(req.body?.quantity) || 1));
    const billingState = String(req.body?.billing_state || req.query.billing_state || '');
    const walletPaise = Number(req.body?.wallet_paise || req.query.wallet_paise || 0);

    const item = db
      .prepare(
        `SELECT ci.id, ci.product_type FROM cart_items ci
         INNER JOIN carts c ON c.id = ci.cart_id
         WHERE ci.id = ? AND c.user_id = ?`
      )
      .get(itemId, req.user!.id) as { id: number; product_type: ProductType } | undefined;
    if (!item) {
      return res.status(404).json({ error: 'Cart item not found.' });
    }
    const finalQty = item.product_type === 'material_bundle' ? qty : 1;
    db.prepare('UPDATE cart_items SET quantity = ? WHERE id = ?').run(finalQty, item.id);
    return res.json(
      buildCartStateForUser(req.user!.id, {
        billingStateCode: billingState,
        walletRequestedPaise: walletPaise,
      })
    );
  });

  router.delete('/cart/items/:itemId', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const itemId = Number(req.params.itemId);
    const billingState = String(req.query.billing_state || '');
    const walletPaise = Number(req.query.wallet_paise || 0);
    db.prepare(
      `DELETE FROM cart_items WHERE id = ? AND cart_id IN (SELECT id FROM carts WHERE user_id = ?)`
    ).run(itemId, req.user!.id);
    return res.json(
      buildCartStateForUser(req.user!.id, {
        billingStateCode: billingState,
        walletRequestedPaise: walletPaise,
      })
    );
  });

  router.get('/cart/available-coupons', requireAuth, (req: AuthedRequest, res) => {
    const state = buildCartStateForUser(req.user!.id);
    return res.json({ coupons: state.availableCoupons || [] });
  });

  router.post('/cart/coupon', requireAuth, (req: AuthedRequest, res) => {
    const code = String(req.body?.code || '').trim().toUpperCase();
    const billingState = String(req.body?.billing_state || '');
    const walletPaise = Number(req.body?.wallet_paise || 0);
    const db = getDb();
    const userId = req.user!.id;

    db.prepare('INSERT OR IGNORE INTO carts (user_id) VALUES (?)').run(userId);

    // Clearing coupon always succeeds cleanly
    if (!code) {
      db.prepare("UPDATE carts SET coupon_code = NULL, updated_at = datetime('now') WHERE user_id = ?").run(userId);
      return res.json(
        buildCartStateForUser(userId, {
          billingStateCode: billingState,
          walletRequestedPaise: walletPaise,
        })
      );
    }

    // Validate candidate coupon BEFORE persisting so an invalid code never overwrites a previously applied valid coupon
    const currentState = buildCartStateForUser(userId, {
      billingStateCode: billingState,
      walletRequestedPaise: walletPaise,
    });

    if (currentState.itemsWithIds.length === 0) {
      return res.status(400).json({
        error: 'Add at least one item to your cart before applying a coupon code.',
        cart: currentState,
      });
    }

    const cRow = db
      .prepare('SELECT * FROM coupons WHERE UPPER(code) = UPPER(?)')
      .get(code) as CouponRule | undefined;
    if (!cRow) {
      return res.status(400).json({
        error: `Coupon code "${code}" was not found. Please check the code and try again.`,
        cart: currentState,
      });
    }

    const totalRedemptions = (
      db
        .prepare("SELECT COUNT(*) as c FROM coupon_redemptions WHERE coupon_id = ? AND status = 'applied'")
        .get(cRow.id) as { c: number }
    ).c;
    const userRedemptions = (
      db
        .prepare("SELECT COUNT(*) as c FROM coupon_redemptions WHERE coupon_id = ? AND user_id = ? AND status = 'applied'")
        .get(cRow.id, userId) as { c: number }
    ).c;
    const userPriorPaidOrders = (
      db
        .prepare("SELECT COUNT(*) as c FROM orders WHERE user_id = ? AND status IN ('paid', 'partially_refunded')")
        .get(userId) as { c: number }
    ).c;

    const validation = validateCouponForCart({
      coupon: cRow,
      items: currentState.itemsWithIds.map((it) => ({
        product_type: it.product_type,
        product_id: it.product_id,
        title_en: it.title_en,
        title_hi: it.title_hi,
        unit_price_paise: it.unit_price_paise,
        quantity: it.quantity,
        tax_rate_bps: it.tax_rate_bps,
        validity_days: it.validity_days,
      })),
      totalRedemptions,
      userRedemptions,
      userPriorPaidOrders,
    });

    if (!validation.valid) {
      return res.status(400).json({
        error: validation.reason || 'This coupon cannot be applied to your current cart.',
        cart: currentState,
      });
    }

    db.prepare("UPDATE carts SET coupon_code = ?, updated_at = datetime('now') WHERE user_id = ?").run(
      cRow.code,
      userId
    );
    const updatedState = buildCartStateForUser(userId, {
      billingStateCode: billingState,
      walletRequestedPaise: walletPaise,
    });
    return res.json(updatedState);
  });

  // =========================================================================
  // 3. SERVER-AUTHORITATIVE CHECKOUT, RAZORPAY ORDER & SIGNATURE VERIFICATION
  // =========================================================================

  router.post('/checkout/create-order', requireAuth, async (req: AuthedRequest, res) => {
    const gw = getGatewayRuntimeConfig();
    if (!gw.enabled) {
      return res.status(503).json({ error: 'Payment gateway is temporarily disabled by administrator.' });
    }
    if (!gw.hasRealKeys && !gw.simulatorAvailable) {
      return res.status(503).json({
        error: 'Razorpay live credentials are not configured in server environment variables.',
      });
    }

    const {
      billing_name,
      billing_address,
      billing_state,
      billing_pin,
      billing_gstin,
      wallet_requested_paise,
      wallet_paise,
      idempotency_key,
    } = req.body || {};

    const userId = req.user!.id;
    const db = getDb();

    // Prevent accidental duplicate order creation via idempotency key
    const cleanIdem = String(idempotency_key || '').trim().slice(0, 80);
    if (cleanIdem) {
      const existingPending = db
        .prepare("SELECT * FROM orders WHERE user_id = ? AND idempotency_key = ? AND status IN ('pending', 'payment_processing') LIMIT 1")
        .get(userId, cleanIdem) as Record<string, unknown> | undefined;
      if (existingPending) {
        return res.json({
          order: existingPending,
          razorpay: {
            keyId: gw.hasRealKeys ? gw.keyId : 'rzp_test_simulator',
            orderId: existingPending.gateway_order_id,
            amountPaise: existingPending.final_paise,
            currency: 'INR',
            mode: gw.mode,
            simulatorMode: gw.simulatorAvailable,
          },
        });
      }
    }

    const cartState = buildCartStateForUser(userId, {
      billingStateCode: String(billing_state || ''),
      walletRequestedPaise: Number(wallet_requested_paise ?? wallet_paise ?? 0),
    });

    if (cartState.summary.items.length === 0) {
      return res.status(400).json({ error: 'Your shopping cart is empty.' });
    }

    // Re-check duplicate active purchases
    for (const item of cartState.summary.items) {
      if (userAlreadyOwnsActiveProduct(userId, item.product_type, item.product_id)) {
        return res.status(409).json({
          error: `You already own active access to "${item.title_en}". Remove it from cart to continue.`,
        });
      }
    }

    const finalPaise = cartState.summary.final_payable_paise;
    const orderSeq = (db.prepare('SELECT COUNT(*) as c FROM orders').get() as { c: number }).c + 1;
    const orderNumber = generateOrderNumber(orderSeq);

    // Create gateway order on Razorpay API when real keys are present, else server-generated test order ID.
    let gatewayOrderId = `order_TDTEST_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    if (gw.hasRealKeys && finalPaise > 0) {
      try {
        const authHeader = Buffer.from(`${gw.keyId}:${gw.effectiveKeySecret}`).toString('base64');
        const rzpResp = await fetch('https://api.razorpay.com/v1/orders', {
          method: 'POST',
          headers: { Authorization: `Basic ${authHeader}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            amount: finalPaise, currency: 'INR', receipt: orderNumber,
            notes: { taiyaridesk_order: orderNumber, user_id: String(userId) },
          }),
          signal: AbortSignal.timeout(10000),
        });
        const rzpJson = await rzpResp.json() as { id?: string; error?: { description?: string } };
        if (!rzpResp.ok || !rzpJson.id) {
          return res.status(502).json({ error: rzpJson.error?.description || 'Unable to create Razorpay order. Please retry.' });
        }
        gatewayOrderId = rzpJson.id;
      } catch {
        return res.status(502).json({ error: 'Unable to reach Razorpay API. Please try again.' });
      }
    }

    let orderId = 0;
    let createdOrder: Record<string, unknown> | undefined;
    try {
      const persisted = await withAuthTransaction(async (tx) => {
        if (cleanIdem) {
          const duplicate = (await tx.query<Record<string, unknown>>(
            `SELECT * FROM orders WHERE user_id = ? AND idempotency_key = ?
             AND status IN ('pending', 'payment_processing') LIMIT 1`,
            [userId, cleanIdem]
          ))[0];
          if (duplicate) return { kind: 'duplicate' as const, order: duplicate };
        }

        const orderInsert = await tx.execute(
          `INSERT INTO orders
           (order_number, user_id, status, currency, original_paise, discount_paise, taxable_paise,
            cgst_paise, sgst_paise, igst_paise, tax_paise, wallet_applied_paise, final_paise,
            coupon_id, coupon_code, gateway_order_id, billing_name, billing_address, billing_state,
            billing_pin, billing_gstin, idempotency_key)
           VALUES (?, ?, 'payment_processing', 'INR', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            orderNumber, userId, cartState.summary.original_paise, cartState.summary.discount_paise,
            cartState.summary.taxable_paise, cartState.summary.cgst_paise, cartState.summary.sgst_paise,
            cartState.summary.igst_paise, cartState.summary.tax_paise, cartState.summary.wallet_applied_paise,
            finalPaise, cartState.summary.applied_coupon_code ? cartState.couponId : null,
            cartState.summary.applied_coupon_code || '', gatewayOrderId,
            String(billing_name || req.user!.name).trim().slice(0, 140),
            String(billing_address || '').trim().slice(0, 260),
            String(billing_state || '').trim().toUpperCase().slice(0, 30),
            String(billing_pin || '').trim().slice(0, 12),
            String(billing_gstin || '').trim().toUpperCase().slice(0, 20),
            cleanIdem || null,
          ]
        );
        const insertedOrderId = orderInsert.insertId;

        for (const item of cartState.summary.items) {
          await tx.execute(
            `INSERT INTO order_items
             (order_id, product_type, product_id, title_en, title_hi, quantity, unit_price_paise,
              original_paise, discount_paise, taxable_paise, tax_rate_bps, cgst_paise, sgst_paise,
              igst_paise, tax_paise, final_paise, validity_days)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              insertedOrderId, item.product_type, item.product_id, item.title_en, item.title_hi,
              item.quantity, item.unit_price_paise, item.original_paise, item.discount_paise,
              item.taxable_paise, item.tax_rate_bps, item.cgst_paise, item.sgst_paise,
              item.igst_paise, item.tax_paise, item.final_paise, item.validity_days ?? null,
            ]
          );
        }

        const paymentInsert = await tx.execute(
          `INSERT INTO payments
           (order_id, user_id, gateway, gateway_mode, gateway_order_id, amount_paise, currency, status)
           VALUES (?, ?, 'razorpay', ?, ?, ?, 'INR', 'created')`,
          [insertedOrderId, userId, gw.mode, gatewayOrderId, finalPaise]
        );
        await tx.execute(
          `INSERT INTO payment_events (payment_id, order_id, event_type, from_status, to_status, details_json)
           VALUES (?, ?, 'order.created', '', 'created', ?)`,
          [
            paymentInsert.insertId, insertedOrderId,
            JSON.stringify({ gateway_order_id: gatewayOrderId, amount_paise: finalPaise }),
          ]
        );
        const order = (await tx.query<Record<string, unknown>>(
          'SELECT * FROM orders WHERE id = ?', [insertedOrderId]
        ))[0];
        return { kind: 'created' as const, orderId: insertedOrderId, order };
      });

      if (persisted.kind === 'duplicate') {
        const duplicate = persisted.order;
        return res.json({
          order: duplicate,
          razorpay: {
            keyId: gw.hasRealKeys ? gw.keyId : 'rzp_test_simulator',
            orderId: duplicate.gateway_order_id,
            amountPaise: duplicate.final_paise,
            currency: 'INR', mode: gw.mode, simulatorMode: gw.simulatorAvailable,
          },
        });
      }
      orderId = persisted.orderId;
      createdOrder = persisted.order;
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to create checkout order.' });
    }

      // Handle 100%-covered order (wallet or 100% coupon resulting in ₹0 payable)
      if (finalPaise === 0) {
        const zeroPayId = `pay_ZERO_${orderId}_${Date.now()}`;
        const zeroSig = computeRazorpayPaymentSignature(gatewayOrderId, zeroPayId, gw.effectiveKeySecret || EPHEMERAL_TEST_SIM_SECRET);
        const settled = settlePaidOrderTransactionally({
          orderId,
          gatewayPaymentId: zeroPayId,
          gatewaySignature: zeroSig,
          reportedAmountPaise: 0,
          method: cartState.summary.wallet_applied_paise > 0 ? 'wallet' : 'coupon_100',
          verifiedVia: 'checkout_signature',
          ipAddress: getClientIp(req),
        });
        return res.status(201).json({
          instantSettled: true,
          orderId,
          orderNumber: settled.orderNumber,
          invoiceNumber: settled.invoiceNumber,
        });
      }

      const orderForResponse = createdOrder;
      return res.status(201).json({
        order: orderForResponse,
        razorpay: {
          keyId: gw.hasRealKeys ? gw.keyId : 'rzp_test_simulator',
          orderId: gatewayOrderId,
          amountPaise: finalPaise,
          currency: 'INR',
          mode: gw.mode,
          simulatorMode: gw.simulatorAvailable,
          prefill: {
            name: String(billing_name || req.user!.name),
            email: req.user!.email,
          },
        },
      });
    } catch (err) {
      db.exec('ROLLBACK');
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to create checkout order.' });
    }
  });

  router.post('/checkout/verify-payment', requireAuth, async (req: AuthedRequest, res) => {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature, method } = req.body || {};
    const gw = getGatewayRuntimeConfig();
    const orderId = String(razorpay_order_id || '');
    const paymentId = String(razorpay_payment_id || '');
    const signature = String(razorpay_signature || '');

    const db = getDb();
    const order = (await getAsyncDb().query<Record<string, unknown>>(
      'SELECT * FROM orders WHERE gateway_order_id = ? AND user_id = ?', [orderId, req.user!.id]
    ))[0];

    if (!order) {
      return res.status(404).json({ error: 'Matching checkout order not found for this account.' });
    }

    const sigOk = verifyRazorpayPaymentSignature({
      razorpayOrderId: orderId,
      razorpayPaymentId: paymentId,
      signature,
      keySecret: gw.effectiveKeySecret,
    });

    if (!sigOk) {
      await withAuthTransaction(async (tx) => {
        await tx.execute(
          `INSERT INTO payment_events (order_id, event_type, from_status, to_status, details_json)
           VALUES (?, 'signature.rejected', ?, ?, ?)`,
          [Number(order.id), String(order.status), String(order.status), JSON.stringify({ reason: 'invalid_hmac' })]
        );
      });
      return res.status(400).json({ error: 'Payment signature verification failed. Entitlements were not unlocked.' });
    }

    // The checkout browser is not an authority for payment amount or capture state.
    // Verify the payment directly with Razorpay before granting any entitlement.
    let reportedAmount = Number(order.final_paise);
    let verifiedMethod = String(method || 'upi');
    if (gw.hasRealKeys) {
      try {
        const gatewayResponse = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}`, {
          method: 'GET',
          headers: {
            Authorization: `Basic ${Buffer.from(`${gw.keyId}:${gw.effectiveKeySecret}`).toString('base64')}`,
            Accept: 'application/json',
          },
          signal: AbortSignal.timeout(10000),
        });
        if (!gatewayResponse.ok) {
          return res.status(502).json({ error: 'Unable to verify payment with Razorpay. Please retry shortly.' });
        }
        const gatewayPayment = await gatewayResponse.json() as {
          id?: string; order_id?: string; amount?: number; currency?: string; status?: string; method?: string;
        };
        if (
          gatewayPayment.id !== paymentId ||
          gatewayPayment.order_id !== orderId ||
          gatewayPayment.status !== 'captured' ||
          gatewayPayment.currency !== 'INR' ||
          !Number.isSafeInteger(gatewayPayment.amount)
        ) {
          return res.status(400).json({ error: 'Razorpay payment is not captured or does not match this order.' });
        }
        reportedAmount = Number(gatewayPayment.amount);
        verifiedMethod = String(gatewayPayment.method || verifiedMethod);
      } catch {
        return res.status(502).json({ error: 'Razorpay verification is temporarily unavailable. Please retry shortly.' });
      }
    } else if (gw.simulatorAvailable) {
      // The simulator never represents a real charge. Keep its tamper-test behavior,
      // but derive the settlement amount exclusively from the persisted server order.
      const simulatorReportedAmount =
        req.body?.amount_paise !== undefined && req.body?.amount_paise !== null
          ? Number(req.body.amount_paise)
          : Number(order.final_paise);
      if (!verifyPaymentAmountPaise(Number(order.final_paise), simulatorReportedAmount)) {
        await withAuthTransaction(async (tx) => {
          await tx.execute(
            `INSERT INTO payment_events (order_id, event_type, from_status, to_status, details_json)
             VALUES (?, 'amount.mismatch', ?, ?, ?)`,
            [
              Number(order.id), String(order.status), String(order.status),
              JSON.stringify({ expected: Number(order.final_paise), reported: simulatorReportedAmount, source: 'test_simulator' }),
            ]
          );
        });
        return res.status(400).json({ error: 'Simulated payment amount mismatch detected against server order total.' });
      }
      // Never use the browser value to settle, even in test mode.
      reportedAmount = Number(order.final_paise);
    } else {
      return res.status(503).json({ error: 'A configured Razorpay gateway is required to verify checkout payments.' });
    }

    if (!verifyPaymentAmountPaise(Number(order.final_paise), reportedAmount)) {
      await withAuthTransaction(async (tx) => {
        await tx.execute(
          `INSERT INTO payment_events (order_id, event_type, from_status, to_status, details_json)
           VALUES (?, 'amount.mismatch', ?, ?, ?)`,
          [
            Number(order.id), String(order.status), String(order.status),
            JSON.stringify({ expected: Number(order.final_paise), reported: reportedAmount, source: 'razorpay_api' }),
          ]
        );
      });
      return res.status(400).json({ error: 'Payment amount mismatch detected against Razorpay payment details.' });
    }

    try {
      const settled = settlePaidOrderTransactionally({
        orderId: Number(order.id),
        gatewayPaymentId: paymentId,
        gatewaySignature: signature,
        reportedAmountPaise: reportedAmount,
        method: verifiedMethod,
        verifiedVia: 'checkout_signature',
        ipAddress: getClientIp(req),
      });
      return res.json({
        verified: true,
        alreadySettled: settled.alreadySettled,
        orderId: Number(order.id),
        orderNumber: settled.orderNumber,
        invoiceNumber: settled.invoiceNumber,
      });
    } catch (err) {
      return res.status(409).json({ error: err instanceof Error ? err.message : 'Unable to settle payment.' });
    }
  });

  /**
   * Server-Signed Test-Mode Simulator (strictly disabled in live mode or when live keys are active).
   * Exercises the exact same HMAC-SHA256 verification, failure, cancel, and tamper paths.
   */
  router.post('/checkout/test-simulate', requireAuth, (req: AuthedRequest, res) => {
    const gw = getGatewayRuntimeConfig();
    if (!gw.simulatorAvailable) {
      return res.status(403).json({
        error: 'Test-mode checkout simulator is disabled when live mode or real Razorpay keys are active.',
      });
    }

    const { gateway_order_id, outcome, method } = req.body || {};
    const db = getDb();
    const order = db
      .prepare('SELECT * FROM orders WHERE gateway_order_id = ? AND user_id = ?')
      .get(String(gateway_order_id || ''), req.user!.id) as Record<string, unknown> | undefined;

    if (!order) {
      return res.status(404).json({ error: 'Test checkout order not found.' });
    }

    const cleanOutcome = String(outcome || 'success');
    const simPaymentId = `pay_TDTEST_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;

    if (cleanOutcome === 'failed' || cleanOutcome === 'cancelled') {
      const nextOrderStatus = cleanOutcome === 'cancelled' ? 'cancelled' : 'failed';
      db.prepare("UPDATE orders SET status = ?, updated_at = datetime('now') WHERE id = ?").run(
        nextOrderStatus,
        Number(order.id)
      );
      db.prepare(
        "UPDATE payments SET status = 'failed', failure_code = ?, failure_reason = ?, updated_at = datetime('now') WHERE order_id = ?"
      ).run(
        cleanOutcome === 'cancelled' ? 'USER_CANCELLED' : 'GATEWAY_DECLINED',
        cleanOutcome === 'cancelled'
          ? 'Payment cancelled by student in checkout modal.'
          : 'Simulated bank/UPI decline in test mode.',
        Number(order.id)
      );
      db.prepare(
        `INSERT INTO payment_events (order_id, event_type, from_status, to_status, details_json)
         VALUES (?, ?, 'payment_processing', ?, '{}')`
      ).run(Number(order.id), `payment.${cleanOutcome}`, nextOrderStatus);

      pushFinanceNotification(
        req.user!.id,
        `Payment ${cleanOutcome === 'cancelled' ? 'Cancelled' : 'Failed'} — ${order.order_number}`,
        `भुगतान ${cleanOutcome === 'cancelled' ? 'रद्द' : 'असफल'} — ${order.order_number}`,
        'No entitlements were activated. You can retry checkout anytime from your Cart or Orders.',
        'कोई एक्सेस सक्रिय नहीं किया गया। आप कार्ट या ऑर्डर से कभी भी पुनः प्रयास कर सकते हैं।'
      );

      return res.status(200).json({
        verified: false,
        status: nextOrderStatus,
        orderNumber: order.order_number,
        message:
          cleanOutcome === 'cancelled'
            ? 'Payment cancelled. No charges were captured.'
            : 'Payment failed in test gateway. Please retry.',
      });
    }

    // Server-signed valid HMAC-SHA256 signature verified through the exact same settlement path
    const validSig = computeRazorpayPaymentSignature(
      String(order.gateway_order_id),
      simPaymentId,
      gw.effectiveKeySecret
    );

    const sigVerified = verifyRazorpayPaymentSignature({
      razorpayOrderId: String(order.gateway_order_id),
      razorpayPaymentId: simPaymentId,
      signature: validSig,
      keySecret: gw.effectiveKeySecret,
    });
    if (!sigVerified) {
      return res.status(500).json({ error: 'Internal test signature check failed.' });
    }

    try {
      const settled = settlePaidOrderTransactionally({
        orderId: Number(order.id),
        gatewayPaymentId: simPaymentId,
        gatewaySignature: validSig,
        reportedAmountPaise: Number(order.final_paise),
        method: String(method || 'upi'),
        verifiedVia: 'checkout_signature',
        ipAddress: getClientIp(req),
      });
      return res.json({
        verified: true,
        alreadySettled: settled.alreadySettled,
        orderId: Number(order.id),
        orderNumber: settled.orderNumber,
        invoiceNumber: settled.invoiceNumber,
        gatewayPaymentId: simPaymentId,
      });
    } catch (err) {
      return res.status(409).json({ error: err instanceof Error ? err.message : 'Unable to settle test payment.' });
    }
  });

  router.post('/checkout/mark-failed', requireAuth, (req: AuthedRequest, res) => {
    const { gateway_order_id, status, reason } = req.body || {};
    const db = getDb();
    const order = db
      .prepare('SELECT * FROM orders WHERE gateway_order_id = ? AND user_id = ?')
      .get(String(gateway_order_id || ''), req.user!.id) as Record<string, unknown> | undefined;
    if (!order) return res.status(404).json({ error: 'Order not found.' });
    if (String(order.status) === 'paid') {
      return res.status(409).json({ error: 'Paid orders cannot be marked failed.' });
    }
    const nextStatus = status === 'cancelled' ? 'cancelled' : 'failed';
    db.prepare("UPDATE orders SET status = ?, updated_at = datetime('now') WHERE id = ?").run(
      nextStatus,
      Number(order.id)
    );
    db.prepare(
      "UPDATE payments SET status = 'failed', failure_reason = ?, updated_at = datetime('now') WHERE order_id = ?"
    ).run(String(reason || 'Checkout did not complete.').slice(0, 220), Number(order.id));
    db.prepare(
      `INSERT INTO payment_events (order_id, event_type, from_status, to_status, details_json)
       VALUES (?, ?, ?, ?, ?)`
    ).run(Number(order.id), `payment.${nextStatus}`, String(order.status), nextStatus, JSON.stringify({ reason }));

    return res.json({ ok: true, status: nextStatus });
  });

  // =========================================================================
  // 4. IDEMPOTENT RAW-BODY RAZORPAY WEBHOOK HANDLER
  // =========================================================================

  const webhookRateLimit = createPersistentRateLimiter(sqliteRateLimitStore, {
    prefix: 'rzp_webhook',
    windowMs: 60_000,
    maxRequests: 120,
  });

  router.post('/webhooks/razorpay', webhookRateLimit, (req: RawBodyRequest, res) => {
    const gw = getGatewayRuntimeConfig();
    const signatureHeader = String(req.headers['x-razorpay-signature'] || '');
    const rawBody = req.rawBody ?? Buffer.from(JSON.stringify(req.body || {}), 'utf8');

    const valid = verifyRazorpayWebhookSignature({
      rawBody,
      signatureHeader,
      webhookSecret: gw.effectiveWebhookSecret,
    });

    const payloadHash = crypto.createHash('sha256').update(rawBody).digest('hex');
    const eventId = String(req.headers['x-razorpay-event-id'] || req.body?.id || `evt_${payloadHash.slice(0, 24)}`);
    const eventType = String(req.body?.event || 'unknown');

    if (!valid) {
      return res.status(401).json({ error: 'Invalid Razorpay webhook signature.' });
    }

    const db = getDb();
    // Idempotency guard on unique gateway_event_id
    const existingEvt = db
      .prepare('SELECT id, processed FROM payment_webhook_events WHERE gateway_event_id = ?')
      .get(eventId) as { id: number; processed: number } | undefined;
    if (existingEvt?.processed === 1) {
      return res.status(200).json({ received: true, duplicate: true, eventId });
    }

    // A previously received but unprocessed event is a retry, not a completed duplicate.
    if (!existingEvt) {
      db.prepare(
        `INSERT INTO payment_webhook_events (gateway, gateway_event_id, event_type, signature_valid, payload_hash, processed)
         VALUES ('razorpay', ?, ?, 1, ?, 0)`
      ).run(eventId, eventType, payloadHash);
    } else {
      db.prepare(
        `UPDATE payment_webhook_events
         SET event_type = ?, payload_hash = ?, processing_result = NULL
         WHERE gateway_event_id = ? AND processed = 0`
      ).run(eventType, payloadHash, eventId);
    }

    let resultSummary = 'ignored';
    try {
      const payEntity = req.body?.payload?.payment?.entity;
      if (eventType === 'payment.captured' && payEntity) {
        const order = db
          .prepare('SELECT * FROM orders WHERE gateway_order_id = ?')
          .get(String(payEntity.order_id || '')) as Record<string, unknown> | undefined;
        if (order) {
          const settled = settlePaidOrderTransactionally({
            orderId: Number(order.id),
            gatewayPaymentId: String(payEntity.id || ''),
            gatewaySignature: signatureHeader,
            reportedAmountPaise: Number(payEntity.amount),
            method: String(payEntity.method || 'upi'),
            verifiedVia: 'webhook',
            ipAddress: getClientIp(req),
          });
          resultSummary = settled.alreadySettled ? 'already_settled' : `settled:${settled.orderNumber}`;
        }
      } else if (eventType === 'payment.failed' && payEntity) {
        const order = db
          .prepare('SELECT * FROM orders WHERE gateway_order_id = ?')
          .get(String(payEntity.order_id || '')) as Record<string, unknown> | undefined;
        if (order && String(order.status) !== 'paid') {
          db.prepare("UPDATE orders SET status = 'failed', updated_at = datetime('now') WHERE id = ?").run(
            Number(order.id)
          );
          db.prepare(
            "UPDATE payments SET status = 'failed', failure_reason = ?, updated_at = datetime('now') WHERE order_id = ?"
          ).run(String(payEntity.error_description || 'Failed via webhook'), Number(order.id));
          resultSummary = 'marked_failed';
        }
      }

      db.prepare(
        "UPDATE payment_webhook_events SET processed = 1, processing_result = ?, processed_at = datetime('now') WHERE gateway_event_id = ?"
      ).run(resultSummary, eventId);
      return res.status(200).json({ received: true, duplicate: false, eventId, result: resultSummary });
    } catch (err) {
      db.prepare(
        "UPDATE payment_webhook_events SET processed = 0, processing_result = ? WHERE gateway_event_id = ?"
      ).run(err instanceof Error ? err.message : 'processing_error', eventId);
      return res.status(500).json({ error: 'Webhook processing failed; gateway retry is required.' });
    }
  });

  // =========================================================================
  // 5. STUDENT PAYMENT, INVOICE, SUBSCRIPTION, REFERRAL, REFUND & WALLET HUB
  // =========================================================================

  router.get('/student/finance-hub', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const userId = req.user!.id;

    const orders = db
      .prepare('SELECT * FROM orders WHERE user_id = ? ORDER BY id DESC LIMIT 50')
      .all(userId) as Array<Record<string, unknown>>;
    const orderItems = db
      .prepare(
        `SELECT oi.* FROM order_items oi
         INNER JOIN orders o ON o.id = oi.order_id
         WHERE o.user_id = ? ORDER BY oi.id ASC`
      )
      .all(userId) as Array<Record<string, unknown>>;

    const payments = db
      .prepare('SELECT * FROM payments WHERE user_id = ? ORDER BY id DESC LIMIT 50')
      .all(userId);

    const invoices = db
      .prepare(
        `SELECT i.*, o.order_number, o.status as order_status
         FROM invoices i
         INNER JOIN orders o ON o.id = i.order_id
         WHERE i.user_id = ? ORDER BY i.id DESC LIMIT 50`
      )
      .all(userId);

    const subscriptions = db
      .prepare(
        `SELECT s.*, p.name_en, p.name_hi, p.billing_cycle, p.duration_days, p.includes_all_courses,
                p.includes_all_test_series, p.includes_all_pdfs
         FROM subscriptions s
         INNER JOIN subscription_plans p ON p.id = s.plan_id
         WHERE s.user_id = ? ORDER BY s.id DESC`
      )
      .all(userId);

    const productEntitlements = db
      .prepare('SELECT * FROM user_product_entitlements WHERE user_id = ? ORDER BY id DESC')
      .all(userId) as Array<Record<string, unknown>>;

    // Enrich entitlements with titles
    const enrichedEntitlements = productEntitlements.map((e) => {
      const prod = resolveAuthoritativeProduct(e.product_type as ProductType, Number(e.product_id));
      return {
        ...e,
        title_en: prod?.title_en || `${e.product_type} #${e.product_id}`,
        title_hi: prod?.title_hi || `${e.product_type} #${e.product_id}`,
      };
    });

    const refundRequests = db
      .prepare(
        `SELECT rr.*, o.order_number, o.final_paise as order_final_paise,
                r.gateway_refund_id, r.status as gateway_refund_status, r.amount_paise as refunded_amount_paise
         FROM refund_requests rr
         INNER JOIN orders o ON o.id = rr.order_id
         LEFT JOIN refunds r ON r.refund_request_id = rr.id
         WHERE rr.user_id = ? ORDER BY rr.id DESC`
      )
      .all(userId);

    const couponHistory = db
      .prepare(
        `SELECT cr.*, c.code, c.title_en, c.title_hi, o.order_number
         FROM coupon_redemptions cr
         INNER JOIN coupons c ON c.id = cr.coupon_id
         INNER JOIN orders o ON o.id = cr.order_id
         WHERE cr.user_id = ? ORDER BY cr.id DESC`
      )
      .all(userId);

    const myReferralCode = generateReferralCode(req.user!.name, userId);
    const referrals = db
      .prepare(
        `SELECT r.*, u.name as referred_name, rw.reward_type, rw.reward_paise, rw.reward_coupon_code, rw.status as reward_status
         FROM referrals r
         INNER JOIN users u ON u.id = r.referred_user_id
         LEFT JOIN referral_rewards rw ON rw.referral_id = r.id
         WHERE r.referrer_user_id = ? ORDER BY r.id DESC`
      )
      .all(userId);

    const walletOn = isWalletEnabled();
    let walletData: { enabled: boolean; balance_paise: number; transactions: unknown[] } = {
      enabled: false,
      balance_paise: 0,
      transactions: [],
    };
    if (walletOn) {
      const wRow = db.prepare('SELECT balance_paise FROM wallets WHERE user_id = ?').get(userId) as
        | { balance_paise: number }
        | undefined;
      const wTxns = db
        .prepare('SELECT * FROM wallet_transactions WHERE user_id = ? ORDER BY id DESC LIMIT 50')
        .all(userId);
      walletData = {
        enabled: true,
        balance_paise: wRow?.balance_paise ?? 0,
        transactions: wTxns,
      };
    }

    return res.json({
      orders: orders.map((o) => ({
        ...o,
        items: orderItems.filter((oi) => Number(oi.order_id) === Number(o.id)),
      })),
      payments,
      invoices,
      subscriptions,
      entitlements: enrichedEntitlements,
      refundRequests,
      couponHistory,
      referral: {
        enabled: getSetting('referral_enabled', '1') === '1',
        code: myReferralCode,
        minOrderPaise: Number(getSetting('referral_min_order_paise', '19900')) || 19900,
        rewardPaise: Number(getSetting('referral_reward_paise', '10000')) || 10000,
        rewardType: getSetting('referral_reward_type', 'coupon'),
        history: referrals,
      },
      wallet: walletData,
    });
  });

  router.get('/student/invoices/:invoiceNumber/pdf', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const inv = db
      .prepare(
        `SELECT i.*, o.order_number, o.gateway_payment_id
         FROM invoices i
         INNER JOIN orders o ON o.id = i.order_id
         WHERE i.invoice_number = ?`
      )
      .get(String(req.params.invoiceNumber || '')) as Record<string, unknown> | undefined;

    if (!inv) return res.status(404).json({ error: 'Invoice not found.' });
    if (Number(inv.user_id) !== req.user!.id && !isFinanceAdmin(req.user)) {
      return res.status(403).json({ error: 'You are not authorized to download this invoice.' });
    }

    const items = db
      .prepare('SELECT title_en, quantity, original_paise, discount_paise, tax_paise, final_paise FROM order_items WHERE order_id = ?')
      .all(Number(inv.order_id)) as Array<{
      title_en: string;
      quantity: number;
      original_paise: number;
      discount_paise: number;
      tax_paise: number;
      final_paise: number;
    }>;

    const pdfBuf = generateInvoicePdf({
      invoiceNumber: String(inv.invoice_number),
      orderNumber: String(inv.order_number),
      issuedDate: String(inv.issued_at).slice(0, 10),
      sellerName: String(inv.seller_name),
      sellerAddress: String(inv.seller_address),
      sellerGstin: String(inv.seller_gstin || ''),
      billingName: String(inv.billing_name),
      billingEmail: String(inv.billing_email),
      billingAddress: String(inv.billing_address || ''),
      billingState: String(inv.billing_state || ''),
      billingPin: String(inv.billing_pin || ''),
      billingGstin: String(inv.billing_gstin || ''),
      paymentRef: String(inv.gateway_payment_id || ''),
      items: items.map((i) => ({
        title: i.title_en,
        quantity: i.quantity,
        original_paise: i.original_paise,
        discount_paise: i.discount_paise,
        tax_paise: i.tax_paise,
        final_paise: i.final_paise,
      })),
      originalPaise: Number(inv.original_paise),
      discountPaise: Number(inv.discount_paise),
      taxablePaise: Number(inv.taxable_paise),
      cgstPaise: Number(inv.cgst_paise),
      sgstPaise: Number(inv.sgst_paise),
      igstPaise: Number(inv.igst_paise),
      walletAppliedPaise: Number(inv.wallet_applied_paise),
      finalPayablePaise: Number(inv.final_paise),
      taxNote:
        Number(inv.tax_paise) > 0
          ? 'GST computed per configured TaiyariDesk tax profile.'
          : '0% GST applied (tax module disabled pending Indian tax review).',
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${String(inv.invoice_number)}.pdf"`);
    res.setHeader('Cache-Control', 'private, no-store');
    return res.send(pdfBuf);
  });

  router.post('/student/subscriptions/:id/cancel-renewal', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const subId = Number(req.params.id);
    const sub = db
      .prepare('SELECT id, user_id, status FROM subscriptions WHERE id = ? AND user_id = ?')
      .get(subId, req.user!.id) as { id: number; user_id: number; status: string } | undefined;
    if (!sub) return res.status(404).json({ error: 'Subscription not found.' });

    db.prepare(
      "UPDATE subscriptions SET cancel_renewal_requested = 1, cancelled_at = datetime('now'), updated_at = datetime('now') WHERE id = ?"
    ).run(subId);
    return res.json({ ok: true, message: 'Renewal reminder cancelled. Current prepaid validity remains active until expiry.' });
  });

  router.post('/student/refund-requests', requireAuth, (req: AuthedRequest, res) => {
    const { order_id, reason, requested_paise } = req.body || {};
    const cleanReason = String(reason || '').trim();
    if (cleanReason.length < 8) {
      return res.status(400).json({ error: 'Please provide a clear refund reason (at least 8 characters).' });
    }

    const db = getDb();
    const order = db
      .prepare('SELECT * FROM orders WHERE id = ? AND user_id = ?')
      .get(Number(order_id), req.user!.id) as Record<string, unknown> | undefined;
    if (!order) return res.status(404).json({ error: 'Order not found.' });
    if (!['paid', 'partially_refunded'].includes(String(order.status))) {
      return res.status(400).json({ error: 'Only paid orders are eligible for a refund request.' });
    }

    const remainingRefundable = Number(order.final_paise) - Number(order.refunded_paise || 0);
    if (remainingRefundable <= 0) {
      return res.status(400).json({ error: 'This order has already been fully refunded.' });
    }

    const windowDays = Number(getSetting('refund_window_days', '7')) || 7;
    if (order.paid_at) {
      const paidMs = new Date(String(order.paid_at)).getTime();
      if (!Number.isNaN(paidMs) && Date.now() - paidMs > windowDays * 24 * 60 * 60 * 1000) {
        return res.status(400).json({
          error: `Refund requests must be submitted within ${windowDays} days of payment.`,
        });
      }
    }

    const openReq = db
      .prepare("SELECT id FROM refund_requests WHERE order_id = ? AND status IN ('requested', 'approved')")
      .get(Number(order.id));
    if (openReq) {
      return res.status(409).json({ error: 'A refund request is already open for this order.' });
    }

    const reqPaise = requested_paise
      ? Math.min(remainingRefundable, Math.max(100, Math.round(Number(requested_paise))))
      : remainingRefundable;

    const ins = db
      .prepare(
        `INSERT INTO refund_requests (order_id, user_id, requested_paise, reason, status)
         VALUES (?, ?, ?, ?, 'requested')`
      )
      .run(Number(order.id), req.user!.id, reqPaise, cleanReason.slice(0, 500));

    pushFinanceNotification(
      req.user!.id,
      `Refund Request Received — ${order.order_number}`,
      `रिफंड अनुरोध प्राप्त — ${order.order_number}`,
      `Your refund request for ${formatInrFromPaise(reqPaise)} is under administrator review.`,
      `${formatInrFromPaise(reqPaise)} के लिए आपका रिफंड अनुरोध प्रशासक समीक्षा में है।`
    );

    return res.status(201).json({
      id: Number(ins.lastInsertRowid),
      status: 'requested',
      requested_paise: reqPaise,
    });
  });

  // =========================================================================
  // 6. ADMIN REVENUE, GATEWAY, COUPON, REFERRAL, REFUND & RECONCILIATION CONSOLE
  // =========================================================================

  const requireFinanceAdmin = [requireAuth, requirePermission('payments.manage')];

  // Instructor earnings are visible only to the authenticated instructor owning the ledger rows.
  router.get('/instructor/earnings', requireAuth, (req: AuthedRequest, res) => {
    const user = req.user!;
    if (!user.roles.includes('instructor')) return res.status(403).json({ error: 'Instructor access required.' });
    const db = getDb();
    const rows = db.prepare(
      `SELECT e.id, e.course_id, c.title_en AS course_title, e.order_id, e.gross_paise,
              e.platform_fee_paise, e.net_earning_paise, e.revenue_share_bps, e.status,
              e.available_at, e.created_at
       FROM instructor_earnings e INNER JOIN courses c ON c.id = e.course_id
       WHERE e.instructor_user_id = ? ORDER BY e.created_at DESC LIMIT 250`
    ).all(user.id);
    const totals = db.prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN status = 'pending' AND available_at <= datetime('now') THEN net_earning_paise ELSE 0 END), 0) AS available_paise,
         COALESCE(SUM(CASE WHEN status = 'pending' AND available_at > datetime('now') THEN net_earning_paise ELSE 0 END), 0) AS pending_paise,
         COALESCE(SUM(CASE WHEN status = 'requested' THEN net_earning_paise ELSE 0 END), 0) AS requested_paise,
         COALESCE(SUM(CASE WHEN status = 'paid' THEN net_earning_paise ELSE 0 END), 0) AS paid_paise
       FROM instructor_earnings WHERE instructor_user_id = ?`
    ).get(user.id);
    return res.json({ earnings: rows, summary: totals, payout_minimum_paise: Number(getSetting('instructor_payout_min_paise', '100000')) });
  });

  router.post('/instructor/payouts', requireAuth, (req: AuthedRequest, res) => {
    const user = req.user!;
    if (!user.roles.includes('instructor')) return res.status(403).json({ error: 'Instructor access required.' });
    const db = getDb();
    const minPaise = Math.max(1, Number(getSetting('instructor_payout_min_paise', '100000')) || 100000);
    db.exec('BEGIN IMMEDIATE');
    try {
      const available = (db.prepare(
        `SELECT COALESCE(SUM(net_earning_paise), 0) AS total
         FROM instructor_earnings WHERE instructor_user_id = ? AND status = 'pending'
           AND available_at <= datetime('now')`
      ).get(user.id) as { total: number }).total;
      if (!isPayoutEligible(available, minPaise)) {
        db.exec('ROLLBACK');
        return res.status(409).json({ error: 'Available earnings have not reached the payout minimum.', available_paise: available, minimum_paise: minPaise });
      }
      const profile = db.prepare('SELECT payout_method, payout_handle FROM instructor_payout_profiles WHERE user_id = ?').get(user.id) as { payout_method: string; payout_handle: string } | undefined;
      const totals = db.prepare(
        `SELECT COALESCE(SUM(gross_paise), 0) AS gross,
                COALESCE(SUM(net_earning_paise), 0) AS net,
                COALESCE(ROUND(SUM(net_earning_paise * revenue_share_bps) / NULLIF(SUM(net_earning_paise), 0) / 100), 70) AS share_percent
         FROM instructor_earnings WHERE instructor_user_id = ? AND status = 'pending' AND available_at <= datetime('now')`
      ).get(user.id) as { gross: number; net: number; share_percent: number };
      const payout = db.prepare(
        `INSERT INTO instructor_payouts
         (instructor_user_id, period_label, gross_revenue_paise, net_revenue_paise, share_percent,
          requested_paise, status, payout_method, payout_handle)
         VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?)`
      ).run(
        user.id,
        new Date().toISOString().slice(0, 7),
        totals.gross,
        totals.net,
        totals.share_percent,
        available,
        profile?.payout_method || 'upi',
        profile?.payout_handle || ''
      );
      const payoutId = Number(payout.lastInsertRowid);
      db.prepare(
        `INSERT INTO instructor_payout_items (payout_id, earning_id, amount_paise)
         SELECT ?, id, net_earning_paise FROM instructor_earnings
         WHERE instructor_user_id = ? AND status = 'pending' AND available_at <= datetime('now')`
      ).run(payoutId, user.id);
      db.prepare(
        `UPDATE instructor_earnings SET status = 'requested', updated_at = datetime('now')
         WHERE id IN (SELECT earning_id FROM instructor_payout_items WHERE payout_id = ?)`
      ).run(payoutId);
      logAudit(db, { actorUserId: user.id, actorEmail: user.email, action: 'instructor.payout.requested', entityType: 'instructor_payout', entityId: payoutId, details: `Requested payout of ${available} paise.`, ipAddress: getClientIp(req) });
      db.exec('COMMIT');
      return res.status(201).json({ id: payoutId, status: 'pending', amount_paise: available });
    } catch (err) {
      try { db.exec('ROLLBACK'); } catch { /* transaction already closed */ }
      throw err;
    }
  });

  router.get('/admin/instructor-payouts', ...requireFinanceAdmin, (req: AuthedRequest, res) => {
    const status = String(req.query.status || 'pending');
    const allowed = ['pending', 'approved', 'paid', 'rejected'];
    if (!allowed.includes(status)) return res.status(400).json({ error: 'Invalid payout status filter.' });
    const rows = getDb().prepare(
      `SELECT p.*, u.name AS instructor_name, u.email AS instructor_email
       FROM instructor_payouts p INNER JOIN users u ON u.id = p.instructor_user_id
       WHERE p.status = ? ORDER BY p.requested_at ASC LIMIT 250`
    ).all(status);
    return res.json({ payouts: rows });
  });

  router.post('/admin/instructor-payouts/:id/mark-paid', ...requireFinanceAdmin, (req: AuthedRequest, res) => {
    const payoutId = Number(req.params.id);
    const reference = String(req.body?.payout_reference || '').trim();
    const method = String(req.body?.payment_method || '').trim();
    if (!Number.isSafeInteger(payoutId) || payoutId <= 0) return res.status(400).json({ error: 'Invalid payout ID.' });
    if (!reference || reference.length > 120) return res.status(400).json({ error: 'A valid bank/UPI transfer reference is required.' });
    if (!['bank_transfer', 'upi', 'other'].includes(method)) return res.status(400).json({ error: 'Unsupported payout method.' });
    const db = getDb();
    db.exec('BEGIN IMMEDIATE');
    try {
      const payout = db.prepare('SELECT * FROM instructor_payouts WHERE id = ?').get(payoutId) as { id: number; instructor_user_id: number; requested_paise: number; status: string } | undefined;
      if (!payout) {
        db.exec('ROLLBACK');
        return res.status(404).json({ error: 'Payout request not found.' });
      }
      const itemSummary = db.prepare(
        `SELECT COALESCE(SUM(i.amount_paise), 0) AS total, COUNT(*) AS item_count,
                SUM(CASE WHEN e.status = 'requested' THEN 1 ELSE 0 END) AS reserved_count
         FROM instructor_payout_items i INNER JOIN instructor_earnings e ON e.id = i.earning_id
         WHERE i.payout_id = ?`
      ).get(payoutId) as { total: number; item_count: number; reserved_count: number };
      if (itemSummary.item_count <= 0 || itemSummary.reserved_count !== itemSummary.item_count) {
        db.exec('ROLLBACK');
        return res.status(409).json({ error: 'Payout contains earnings that are no longer reserved for this request.' });
      }
      const itemTotal = itemSummary.total;
      const settlementCheck = validatePayoutSettlement({
        payoutAmountPaise: payout.requested_paise,
        ledgerAmountPaise: itemTotal,
        status: payout.status,
        reference,
      });
      if (!settlementCheck.valid) {
        db.exec('ROLLBACK');
        return res.status(409).json({ error: settlementCheck.reason, status: payout.status });
      }
      db.prepare(
        `UPDATE instructor_payouts SET status = 'paid', reference_note = ?,
         processed_by = ?, paid_at = datetime('now') WHERE id = ? AND status IN ('pending', 'approved')`
      ).run(`${method}: ${reference}`, req.user!.id, payoutId);
      db.prepare(
        `UPDATE instructor_earnings SET status = 'paid', updated_at = datetime('now')
         WHERE id IN (SELECT earning_id FROM instructor_payout_items WHERE payout_id = ?) AND status = 'requested'`
      ).run(payoutId);
      logAudit(db, { actorUserId: req.user!.id, actorEmail: req.user!.email, action: 'instructor.payout.marked_paid', entityType: 'instructor_payout', entityId: payoutId, details: `Payout paid via ${method}; reference ${reference}.`, ipAddress: getClientIp(req) });
      db.exec('COMMIT');
      return res.json({ id: payoutId, status: 'paid', amount_paise: payout.requested_paise, payout_reference: reference });
    } catch (err) {
      try { db.exec('ROLLBACK'); } catch { /* transaction already closed */ }
      throw err;
    }
  });

  router.get('/admin/finance/overview', ...requireFinanceAdmin, (req: AuthedRequest, res) => {
    const db = getDb();
    const dateFrom = String(req.query.date_from || '').trim();
    const dateTo = String(req.query.date_to || '').trim();
    const statusFilter = String(req.query.status || 'all').trim();
    const productFilter = String(req.query.product_type || 'all').trim();

    const where: string[] = ['1=1'];
    const params: (string | number)[] = [];
    if (dateFrom) {
      where.push('o.created_at >= ?');
      params.push(dateFrom);
    }
    if (dateTo) {
      where.push('o.created_at <= ?');
      params.push(`${dateTo} 23:59:59`);
    }
    if (statusFilter && statusFilter !== 'all') {
      where.push('o.status = ?');
      params.push(statusFilter);
    }
    if (productFilter && productFilter !== 'all') {
      where.push('EXISTS (SELECT 1 FROM order_items oi WHERE oi.order_id = o.id AND oi.product_type = ?)');
      params.push(productFilter);
    }

    const orders = db
      .prepare(
        `SELECT o.*, u.name as student_name, u.email as student_email
         FROM orders o
         INNER JOIN users u ON u.id = o.user_id
         WHERE ${where.join(' AND ')}
         ORDER BY o.id DESC LIMIT 100`
      )
      .all(...params) as Array<Record<string, unknown>>;

    // Distinct captured vs pending vs failed KPIs
    const kpis = db
      .prepare(
        `SELECT
           COUNT(*) as total_orders,
           SUM(CASE WHEN status IN ('paid', 'partially_refunded', 'refunded') THEN 1 ELSE 0 END) as paid_orders,
           SUM(CASE WHEN status IN ('pending', 'payment_processing') THEN 1 ELSE 0 END) as pending_orders,
           SUM(CASE WHEN status IN ('failed', 'cancelled') THEN 1 ELSE 0 END) as failed_orders,
           COALESCE(SUM(CASE WHEN status IN ('paid', 'partially_refunded', 'refunded') THEN original_paise ELSE 0 END), 0) as gross_sales_paise,
           COALESCE(SUM(CASE WHEN status IN ('paid', 'partially_refunded', 'refunded') THEN discount_paise ELSE 0 END), 0) as total_discounts_paise,
           COALESCE(SUM(CASE WHEN status IN ('paid', 'partially_refunded', 'refunded') THEN tax_paise ELSE 0 END), 0) as total_tax_paise,
           COALESCE(SUM(CASE WHEN status IN ('paid', 'partially_refunded', 'refunded') THEN final_paise ELSE 0 END), 0) as captured_revenue_paise,
           COALESCE(SUM(refunded_paise), 0) as total_refunded_paise
         FROM orders`
      )
      .get() as Record<string, number>;

    const revenueByProduct = db
      .prepare(
        `SELECT oi.product_type, COUNT(*) as units_sold, COALESCE(SUM(oi.final_paise), 0) as revenue_paise
         FROM order_items oi
         INNER JOIN orders o ON o.id = oi.order_id
         WHERE o.status IN ('paid', 'partially_refunded')
         GROUP BY oi.product_type`
      )
      .all();

    const pendingRefundCount = (
      db.prepare("SELECT COUNT(*) as c FROM refund_requests WHERE status = 'requested'").get() as { c: number }
    ).c;
    const couponUsesCount = (
      db.prepare("SELECT COUNT(*) as c FROM coupon_redemptions WHERE status = 'applied'").get() as { c: number }
    ).c;

    const plans = db.prepare('SELECT * FROM subscription_plans ORDER BY sort_order ASC, id ASC').all();
    const coupons = db
      .prepare(
        `SELECT c.*, (SELECT COUNT(*) FROM coupon_redemptions cr WHERE cr.coupon_id = c.id AND cr.status = 'applied') as redemptions_count
         FROM coupons c ORDER BY c.id DESC`
      )
      .all();
    const refundRequests = db
      .prepare(
        `SELECT rr.*, o.order_number, o.final_paise, o.refunded_paise, u.name as student_name, u.email as student_email,
                r.gateway_refund_id, r.status as refund_status, r.amount_paise as refunded_amount_paise
         FROM refund_requests rr
         INNER JOIN orders o ON o.id = rr.order_id
         INNER JOIN users u ON u.id = rr.user_id
         LEFT JOIN refunds r ON r.refund_request_id = rr.id
         ORDER BY rr.id DESC LIMIT 80`
      )
      .all();
    const referralRewards = db
      .prepare(
        `SELECT rw.*, r.referral_code, u1.name as referrer_name, u1.email as referrer_email,
                u2.name as referred_name, o.order_number, o.final_paise as qualifying_order_paise
         FROM referral_rewards rw
         INNER JOIN referrals r ON r.id = rw.referral_id
         INNER JOIN users u1 ON u1.id = rw.referrer_user_id
         INNER JOIN users u2 ON u2.id = r.referred_user_id
         LEFT JOIN orders o ON o.id = r.qualifying_order_id
         ORDER BY rw.id DESC LIMIT 60`
      )
      .all();
    const webhookLogs = db
      .prepare('SELECT * FROM payment_webhook_events ORDER BY id DESC LIMIT 40')
      .all();
    const reconciliationLogs = db
      .prepare('SELECT * FROM gateway_reconciliation_logs ORDER BY id DESC LIMIT 40')
      .all();
    const walletTransactions = db
      .prepare(
        `SELECT wt.*, u.name as user_name, u.email as user_email
         FROM wallet_transactions wt
         INNER JOIN users u ON u.id = wt.user_id
         ORDER BY wt.id DESC LIMIT 40`
      )
      .all();

    const gw = getGatewayRuntimeConfig();
    const tax = getTaxConfig();

    const courseBundles = db
      .prepare('SELECT * FROM course_bundles ORDER BY id DESC')
      .all() as Array<Record<string, unknown>>;
    const cbCourses = db
      .prepare('SELECT bundle_id, course_id FROM course_bundle_courses')
      .all() as Array<{ bundle_id: number; course_id: number }>;
    const cbSeries = db
      .prepare('SELECT bundle_id, test_series_id FROM course_bundle_test_series')
      .all() as Array<{ bundle_id: number; test_series_id: number }>;

    return res.json({
      kpis: {
        ...kpis,
        net_revenue_paise: Math.max(0, Number(kpis.captured_revenue_paise || 0) - Number(kpis.total_refunded_paise || 0)),
        pending_refunds: pendingRefundCount,
        coupon_redemptions: couponUsesCount,
      },
      revenueByProduct,
      orders,
      plans,
      courseBundles: courseBundles.map((cb) => ({
        ...cb,
        course_ids: cbCourses.filter((x) => x.bundle_id === Number(cb.id)).map((x) => x.course_id),
        test_series_ids: cbSeries.filter((x) => x.bundle_id === Number(cb.id)).map((x) => x.test_series_id),
      })),
      coupons,
      refundRequests,
      referralRewards,
      webhookLogs,
      reconciliationLogs,
      walletTransactions,
      settings: {
        razorpay_enabled: gw.enabled,
        razorpay_mode: gw.mode,
        razorpay_key_id: gw.keyId,
        has_real_keys: gw.hasRealKeys,
        has_key_secret: Boolean((getSetting('razorpay_key_secret') || process.env.RAZORPAY_KEY_SECRET || '').trim()),
        has_webhook_secret: Boolean(
          (getSetting('razorpay_webhook_secret') || process.env.RAZORPAY_WEBHOOK_SECRET || '').trim()
        ),
        simulator_available: gw.simulatorAvailable,
        gst_enabled: tax.gstEnabled,
        gst_pricing_mode: tax.pricingMode,
        gst_default_rate_bps: tax.defaultGstRateBps,
        seller_legal_name: getSetting('seller_legal_name', 'TaiyariDesk Education Services'),
        seller_address: getSetting('seller_address', 'Kanke Road, Ranchi, Jharkhand 834008'),
        seller_state_code: tax.sellerStateCode,
        seller_gstin: getSetting('seller_gstin', ''),
        wallet_enabled: isWalletEnabled(),
        referral_enabled: getSetting('referral_enabled', '1') === '1',
        referral_min_order_paise: Number(getSetting('referral_min_order_paise', '19900')) || 19900,
        referral_reward_type: getSetting('referral_reward_type', 'coupon'),
        referral_reward_paise: Number(getSetting('referral_reward_paise', '10000')) || 10000,
        refund_window_days: Number(getSetting('refund_window_days', '7')) || 7,
      },
    });
  });

  router.get('/admin/finance/export.csv', ...requireFinanceAdmin, (_req, res) => {
    const db = getDb();
    const rows = db
      .prepare(
        `SELECT o.order_number, o.created_at, u.name, u.email, o.status,
                o.original_paise, o.discount_paise, o.tax_paise, o.final_paise, o.refunded_paise,
                o.coupon_code, o.gateway_payment_id
         FROM orders o
         INNER JOIN users u ON u.id = o.user_id
         ORDER BY o.id DESC`
      )
      .all() as Array<Record<string, unknown>>;

    const header =
      'OrderNumber,CreatedAt,StudentName,StudentEmail,Status,OriginalINR,DiscountINR,TaxINR,FinalINR,RefundedINR,Coupon,GatewayPaymentId';
    const csvLines = [header];
    for (const r of rows) {
      const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      csvLines.push(
        [
          esc(r.order_number),
          esc(r.created_at),
          esc(r.name),
          esc(r.email),
          esc(r.status),
          (Number(r.original_paise) / 100).toFixed(2),
          (Number(r.discount_paise) / 100).toFixed(2),
          (Number(r.tax_paise) / 100).toFixed(2),
          (Number(r.final_paise) / 100).toFixed(2),
          (Number(r.refunded_paise) / 100).toFixed(2),
          esc(r.coupon_code),
          esc(r.gateway_payment_id),
        ].join(',')
      );
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="taiyaridesk_revenue_ledger.csv"');
    return res.send(csvLines.join('\n'));
  });

  router.put('/admin/finance/settings', ...requireFinanceAdmin, (req: AuthedRequest, res) => {
    const db = getDb();
    const b = req.body || {};
    const upsert = db.prepare(
      `INSERT INTO settings (setting_key, setting_value, setting_group) VALUES (?, ?, ?)
       ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value`
    );

    if (b.razorpay_enabled !== undefined) upsert.run('razorpay_enabled', b.razorpay_enabled ? '1' : '0', 'payments');
    if (b.razorpay_mode === 'test' || b.razorpay_mode === 'live') {
      upsert.run('razorpay_mode', b.razorpay_mode, 'payments');
    }
    if (b.razorpay_key_id !== undefined) {
      upsert.run('razorpay_key_id', String(b.razorpay_key_id).trim().slice(0, 160), 'payments');
    }
    if (b.clear_razorpay_key_secret === true) {
      upsert.run('razorpay_key_secret', '', 'payments');
    } else if (typeof b.razorpay_key_secret === 'string' && b.razorpay_key_secret.trim().length > 0) {
      upsert.run('razorpay_key_secret', b.razorpay_key_secret.trim().slice(0, 240), 'payments');
    }
    if (b.clear_razorpay_webhook_secret === true) {
      upsert.run('razorpay_webhook_secret', '', 'payments');
    } else if (typeof b.razorpay_webhook_secret === 'string' && b.razorpay_webhook_secret.trim().length > 0) {
      upsert.run('razorpay_webhook_secret', b.razorpay_webhook_secret.trim().slice(0, 240), 'payments');
    }
    if (b.gst_enabled !== undefined) upsert.run('gst_enabled', b.gst_enabled ? '1' : '0', 'tax');
    if (b.gst_pricing_mode === 'inclusive' || b.gst_pricing_mode === 'exclusive') {
      upsert.run('gst_pricing_mode', b.gst_pricing_mode, 'tax');
    }
    if (b.gst_default_rate_bps !== undefined) {
      upsert.run('gst_default_rate_bps', String(Math.max(0, Math.min(2800, Number(b.gst_default_rate_bps) || 0))), 'tax');
    }
    if (b.seller_legal_name !== undefined) upsert.run('seller_legal_name', String(b.seller_legal_name).slice(0, 140), 'tax');
    if (b.seller_address !== undefined) upsert.run('seller_address', String(b.seller_address).slice(0, 240), 'tax');
    if (b.seller_state_code !== undefined) {
      upsert.run('seller_state_code', String(b.seller_state_code).trim().toUpperCase().slice(0, 10), 'tax');
    }
    if (b.seller_gstin !== undefined) {
      upsert.run('seller_gstin', String(b.seller_gstin).trim().toUpperCase().slice(0, 20), 'tax');
    }
    if (b.wallet_enabled !== undefined) upsert.run('wallet_enabled', b.wallet_enabled ? '1' : '0', 'wallet');
    if (b.referral_enabled !== undefined) upsert.run('referral_enabled', b.referral_enabled ? '1' : '0', 'referrals');
    if (b.referral_min_order_paise !== undefined) {
      upsert.run('referral_min_order_paise', String(Math.max(0, Number(b.referral_min_order_paise) || 19900)), 'referrals');
    }
    if (b.referral_reward_type === 'coupon' || b.referral_reward_type === 'wallet') {
      upsert.run('referral_reward_type', b.referral_reward_type, 'referrals');
    }
    if (b.referral_reward_paise !== undefined) {
      upsert.run('referral_reward_paise', String(Math.max(0, Number(b.referral_reward_paise) || 10000)), 'referrals');
    }
    if (b.refund_window_days !== undefined) {
      upsert.run('refund_window_days', String(Math.max(1, Math.min(90, Number(b.refund_window_days) || 7))), 'payments');
    }

    logAudit(db, {
      actorUserId: req.user!.id,
      actorEmail: req.user!.email,
      action: 'finance.settings_updated',
      entityType: 'settings',
      details: 'Updated Phase 4 gateway/GST/wallet/referral settings.',
      ipAddress: getClientIp(req),
    });

    return res.json({ ok: true });
  });

  router.post('/admin/finance/coupons', ...requireFinanceAdmin, (req: AuthedRequest, res) => {
    const b = req.body || {};
    const code = String(b.code || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    if (code.length < 3 || code.length > 32) {
      return res.status(400).json({ error: 'Coupon code must be 3–32 alphanumeric characters.' });
    }
    const discountType = b.discount_type === 'fixed' ? 'fixed' : 'percentage';
    const discountValue =
      discountType === 'percentage'
        ? Math.max(1, Math.min(100, Math.round(Number(b.discount_value) || 10)))
        : Math.max(100, Math.round(Number(b.discount_value) || 5000));

    const db = getDb();
    try {
      const ins = db
        .prepare(
          `INSERT INTO coupons
           (code, title_en, title_hi, discount_type, discount_value, min_order_paise, max_discount_paise,
            first_purchase_only, applicable_product_type, expires_at, total_usage_limit, per_user_limit, is_active, created_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
        )
        .run(
          code,
          String(b.title_en || `${code} Discount`).slice(0, 140),
          String(b.title_hi || `${code} छूट`).slice(0, 140),
          discountType,
          discountValue,
          Math.max(0, Math.round(Number(b.min_order_paise) || 0)),
          b.max_discount_paise ? Math.max(0, Math.round(Number(b.max_discount_paise))) : null,
          b.first_purchase_only ? 1 : 0,
          String(b.applicable_product_type || 'all'),
          b.expires_at ? String(b.expires_at) : null,
          b.total_usage_limit ? Math.max(1, Math.round(Number(b.total_usage_limit))) : null,
          b.per_user_limit ? Math.max(1, Math.round(Number(b.per_user_limit))) : 1,
          req.user!.id
        );
      return res.status(201).json({ id: Number(ins.lastInsertRowid), code });
    } catch {
      return res.status(409).json({ error: 'A coupon with this code already exists.' });
    }
  });

  router.patch('/admin/finance/coupons/:id', ...requireFinanceAdmin, (req: AuthedRequest, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const isActive = req.body?.is_active ? 1 : 0;
    db.prepare('UPDATE coupons SET is_active = ? WHERE id = ?').run(isActive, id);
    return res.json({ ok: true });
  });

  router.post('/admin/finance/plans', ...requireFinanceAdmin, (req: AuthedRequest, res) => {
    const b = req.body || {};
    const nameEn = String(b.name_en || '').trim();
    const nameHi = String(b.name_hi || nameEn).trim();
    if (nameEn.length < 3) return res.status(400).json({ error: 'Plan name is required.' });
    const slug =
      String(b.slug || nameEn)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') + `-${Date.now().toString().slice(-4)}`;

    const db = getDb();
    const ins = db
      .prepare(
        `INSERT INTO subscription_plans
         (slug, name_en, name_hi, description_en, description_hi, billing_cycle, duration_days,
          price_paise, discount_price_paise, includes_all_courses, includes_all_test_series,
          includes_all_pdfs, attempt_limit_bonus, is_featured, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
      )
      .run(
        slug,
        nameEn,
        nameHi,
        String(b.description_en || ''),
        String(b.description_hi || b.description_en || ''),
        String(b.billing_cycle || 'quarterly'),
        Math.max(1, Math.round(Number(b.duration_days) || 90)),
        Math.max(100, Math.round(Number(b.price_paise) || 99900)),
        Math.max(0, Math.round(Number(b.discount_price_paise) || 0)),
        b.includes_all_courses ? 1 : 0,
        b.includes_all_test_series ? 1 : 0,
        b.includes_all_pdfs ? 1 : 0,
        Math.max(0, Math.round(Number(b.attempt_limit_bonus) || 0)),
        b.is_featured ? 1 : 0
      );
    return res.status(201).json({ id: Number(ins.lastInsertRowid), slug });
  });

  router.patch('/admin/finance/plans/:id', ...requireFinanceAdmin, (req: AuthedRequest, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const isActive = req.body?.is_active ? 1 : 0;
    db.prepare('UPDATE subscription_plans SET is_active = ? WHERE id = ?').run(isActive, id);
    return res.json({ ok: true });
  });

  router.get('/admin/finance/bundles', ...requireFinanceAdmin, (_req, res) => {
    const db = getDb();
    const bundles = db.prepare('SELECT * FROM course_bundles ORDER BY id DESC').all() as Array<Record<string, unknown>>;
    const cbCourses = db.prepare('SELECT bundle_id, course_id FROM course_bundle_courses').all() as Array<{ bundle_id: number; course_id: number }>;
    const cbSeries = db.prepare('SELECT bundle_id, test_series_id FROM course_bundle_test_series').all() as Array<{ bundle_id: number; test_series_id: number }>;
    return res.json({
      bundles: bundles.map((cb) => ({
        ...cb,
        course_ids: cbCourses.filter((x) => x.bundle_id === Number(cb.id)).map((x) => x.course_id),
        test_series_ids: cbSeries.filter((x) => x.bundle_id === Number(cb.id)).map((x) => x.test_series_id),
      })),
    });
  });

  router.post('/admin/finance/bundles', ...requireFinanceAdmin, (req: AuthedRequest, res) => {
    const b = req.body || {};
    const titleEn = String(b.title_en || '').trim();
    const titleHi = String(b.title_hi || titleEn).trim();
    if (titleEn.length < 4) return res.status(400).json({ error: 'Bundle title (min 4 chars) is required.' });
    const courseIds: number[] = Array.isArray(b.course_ids) ? b.course_ids.map(Number).filter(Boolean) : [];
    const seriesIds: number[] = Array.isArray(b.test_series_ids) ? b.test_series_ids.map(Number).filter(Boolean) : [];
    if (courseIds.length === 0 && seriesIds.length === 0) {
      return res.status(400).json({ error: 'Select at least one course or test series for the bundle.' });
    }
    const slug =
      String(b.slug || titleEn)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') + `-${Date.now().toString().slice(-4)}`;

    const db = getDb();
    db.exec('BEGIN IMMEDIATE');
    try {
      const ins = db
        .prepare(
          `INSERT INTO course_bundles
           (slug, title_en, title_hi, description_en, description_hi, thumbnail_url,
            price_paise, discount_price_paise, validity_days, is_active, is_featured)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          slug,
          titleEn,
          titleHi,
          String(b.description_en || '').trim(),
          String(b.description_hi || b.description_en || '').trim(),
          String(b.thumbnail_url || '').trim(),
          Math.max(100, Math.round(Number(b.price_paise) || 99900)),
          Math.max(0, Math.round(Number(b.discount_price_paise) || 0)),
          Math.max(1, Math.round(Number(b.validity_days) || 365)),
          b.is_active === false ? 0 : 1,
          b.is_featured ? 1 : 0
        );
      const bundleId = Number(ins.lastInsertRowid);
      const insC = db.prepare('INSERT OR IGNORE INTO course_bundle_courses (bundle_id, course_id) VALUES (?, ?)');
      for (const cid of courseIds) insC.run(bundleId, cid);
      const insTs = db.prepare('INSERT OR IGNORE INTO course_bundle_test_series (bundle_id, test_series_id) VALUES (?, ?)');
      for (const sid of seriesIds) insTs.run(bundleId, sid);
      db.exec('COMMIT');
      return res.status(201).json({ id: bundleId, slug });
    } catch (err) {
      db.exec('ROLLBACK');
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to create combo bundle.' });
    }
  });

  router.put('/admin/finance/bundles/:id', ...requireFinanceAdmin, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const db = getDb();
    const existing = db.prepare('SELECT * FROM course_bundles WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existing) return res.status(404).json({ error: 'Combo bundle not found.' });
    const b = req.body || {};

    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare(
        `UPDATE course_bundles SET
          title_en = ?, title_hi = ?, description_en = ?, description_hi = ?, thumbnail_url = ?,
          price_paise = ?, discount_price_paise = ?, validity_days = ?, is_active = ?, is_featured = ?
         WHERE id = ?`
      ).run(
        String(b.title_en ?? existing.title_en).trim(),
        String(b.title_hi ?? existing.title_hi).trim(),
        String(b.description_en ?? existing.description_en ?? '').trim(),
        String(b.description_hi ?? existing.description_hi ?? '').trim(),
        String(b.thumbnail_url ?? existing.thumbnail_url ?? '').trim(),
        Math.max(100, Math.round(Number(b.price_paise ?? existing.price_paise ?? 99900))),
        Math.max(0, Math.round(Number(b.discount_price_paise ?? existing.discount_price_paise ?? 0))),
        Math.max(1, Math.round(Number(b.validity_days ?? existing.validity_days ?? 365))),
        b.is_active !== undefined ? (b.is_active ? 1 : 0) : Number(existing.is_active ?? 1),
        b.is_featured !== undefined ? (b.is_featured ? 1 : 0) : Number(existing.is_featured ?? 0),
        id
      );
      if (Array.isArray(b.course_ids)) {
        db.prepare('DELETE FROM course_bundle_courses WHERE bundle_id = ?').run(id);
        const insC = db.prepare('INSERT OR IGNORE INTO course_bundle_courses (bundle_id, course_id) VALUES (?, ?)');
        for (const cid of b.course_ids.map(Number).filter(Boolean)) insC.run(id, cid);
      }
      if (Array.isArray(b.test_series_ids)) {
        db.prepare('DELETE FROM course_bundle_test_series WHERE bundle_id = ?').run(id);
        const insTs = db.prepare('INSERT OR IGNORE INTO course_bundle_test_series (bundle_id, test_series_id) VALUES (?, ?)');
        for (const sid of b.test_series_ids.map(Number).filter(Boolean)) insTs.run(id, sid);
      }
      db.exec('COMMIT');
      return res.json({ ok: true, id });
    } catch (err) {
      db.exec('ROLLBACK');
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to update combo bundle.' });
    }
  });

  router.delete('/admin/finance/bundles/:id', ...requireFinanceAdmin, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const db = getDb();
    db.prepare('DELETE FROM course_bundles WHERE id = ?').run(id);
    return res.json({ ok: true });
  });

  router.post('/admin/finance/referrals/:rewardId/review', ...requireFinanceAdmin, (req: AuthedRequest, res) => {
    const db = getDb();
    const rewardId = Number(req.params.rewardId);
    const decision = req.body?.decision === 'approve' ? 'approved' : 'rejected';
    const note = String(req.body?.admin_note || '').slice(0, 240);

    const rw = db.prepare('SELECT * FROM referral_rewards WHERE id = ?').get(rewardId) as
      | { id: number; referrer_user_id: number; reward_type: string; reward_paise: number; status: string }
      | undefined;
    if (!rw) return res.status(404).json({ error: 'Referral reward not found.' });
    if (rw.status !== 'pending_approval') {
      return res.status(409).json({ error: 'Referral reward has already been reviewed.' });
    }

    db.exec('BEGIN IMMEDIATE');
    try {
      let generatedCoupon = '';
      if (decision === 'approved') {
        if (rw.reward_type === 'wallet' && isWalletEnabled()) {
          postWalletLedgerEntry({
            userId: rw.referrer_user_id,
            txnType: 'credit',
            sourceType: 'referral',
            amountPaise: rw.reward_paise,
            referenceId: `REF-${rw.id}`,
            description: 'Approved referral reward credit',
            actorUserId: req.user!.id,
          });
        } else {
          // Issue single-use reward coupon for the referrer
          generatedCoupon = `REF${rw.id}${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
          db.prepare(
            `INSERT INTO coupons
             (code, title_en, title_hi, discount_type, discount_value, min_order_paise, max_discount_paise,
              first_purchase_only, applicable_product_type, total_usage_limit, per_user_limit, is_active, created_by)
             VALUES (?, ?, ?, 'fixed', ?, ?, ?, 0, 'all', 1, 1, 1, ?)`
          ).run(
            generatedCoupon,
            `Referral Reward (${formatInrFromPaise(rw.reward_paise)})`,
            `रेफरल पुरस्कार (${formatInrFromPaise(rw.reward_paise)})`,
            rw.reward_paise,
            rw.reward_paise,
            rw.reward_paise,
            req.user!.id
          );
        }

        pushFinanceNotification(
          rw.referrer_user_id,
          'Referral Reward Approved!',
          'रेफरल पुरस्कार स्वीकृत!',
          generatedCoupon
            ? `Your ${formatInrFromPaise(rw.reward_paise)} referral reward coupon is ready: ${generatedCoupon}`
            : `${formatInrFromPaise(rw.reward_paise)} has been credited to your TaiyariDesk Wallet.`,
          generatedCoupon
            ? `आपका ${formatInrFromPaise(rw.reward_paise)} रेफरल कूपन तैयार है: ${generatedCoupon}`
            : `आपके TaiyariDesk वॉलेट में ${formatInrFromPaise(rw.reward_paise)} जोड़े गए हैं।`
        );
      }

      db.prepare(
        `UPDATE referral_rewards
         SET status = ?, reward_coupon_code = ?, admin_note = ?, reviewed_by = ?, reviewed_at = datetime('now')
         WHERE id = ?`
      ).run(decision, generatedCoupon, note, req.user!.id, rewardId);

      logAudit(db, {
        actorUserId: req.user!.id,
        actorEmail: req.user!.email,
        action: `referral.${decision}`,
        entityType: 'referral_reward',
        entityId: rewardId,
        details: generatedCoupon ? `Coupon ${generatedCoupon}` : note,
        ipAddress: getClientIp(req),
      });

      db.exec('COMMIT');
      return res.json({ ok: true, status: decision, couponCode: generatedCoupon || undefined });
    } catch (err) {
      db.exec('ROLLBACK');
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to review referral.' });
    }
  });

  router.post('/admin/finance/refunds/:requestId/process', ...requireFinanceAdmin, async (req: AuthedRequest, res) => {
    const db = getDb();
    const requestId = Number(req.params.requestId);
    const action = req.body?.action === 'reject' ? 'reject' : 'approve';
    const adminNote = String(req.body?.admin_note || '').slice(0, 300);
    const revokeEntitlements = req.body?.revoke_entitlements !== false;

    const rr = db.prepare('SELECT * FROM refund_requests WHERE id = ?').get(requestId) as
      | { id: number; order_id: number; user_id: number; requested_paise: number; status: string }
      | undefined;
    if (!rr) return res.status(404).json({ error: 'Refund request not found.' });
    if (rr.status !== 'requested') {
      return res.status(409).json({ error: 'This refund request has already been processed.' });
    }

    if (action === 'reject') {
      db.prepare(
        "UPDATE refund_requests SET status = 'rejected', admin_note = ?, reviewed_by = ?, reviewed_at = datetime('now') WHERE id = ?"
      ).run(adminNote, req.user!.id, requestId);
      pushFinanceNotification(
        rr.user_id,
        'Refund Request Update',
        'रिफंड अनुरोध अपडेट',
        `Your refund request #${requestId} was declined. Note: ${adminNote || 'Outside refund eligibility policy.'}`,
        `आपका रिफंड अनुरोध #${requestId} अस्वीकार कर दिया गया। टिप्पणी: ${adminNote || 'रिफंड नीति के बाहर।'}`
      );
      return res.json({ ok: true, status: 'rejected' });
    }

    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(rr.order_id) as Record<string, unknown>;
    const payment = db
      .prepare("SELECT * FROM payments WHERE order_id = ? AND status IN ('captured', 'partially_refunded') ORDER BY id DESC LIMIT 1")
      .get(rr.order_id) as Record<string, unknown> | undefined;
    if (!payment) {
      return res.status(400).json({ error: 'No captured payment found for this order.' });
    }

    const remaining = Number(order.final_paise) - Number(order.refunded_paise || 0);
    const approvePaise = Math.min(
      remaining,
      Math.max(100, Math.round(Number(req.body?.amount_paise) || rr.requested_paise))
    );
    const refundType = approvePaise >= remaining ? 'full' : 'partial';

    const gw = getGatewayRuntimeConfig();
    let gatewayRefundId = `rfnd_TDTEST_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    let verifiedGatewayStatus: 'processed' | 'failed' = 'processed';

    if (gw.hasRealKeys && payment.gateway_payment_id && !String(payment.gateway_payment_id).startsWith('pay_ZERO_')) {
      try {
        const authHeader = Buffer.from(`${gw.keyId}:${gw.effectiveKeySecret}`).toString('base64');
        const rzpResp = await fetch(`https://api.razorpay.com/v1/payments/${payment.gateway_payment_id}/refund`, {
          method: 'POST',
          headers: {
            Authorization: `Basic ${authHeader}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            amount: approvePaise,
            notes: { order_number: String(order.order_number), refund_request_id: String(requestId) },
          }),
        });
        const rzpJson = (await rzpResp.json()) as { id?: string; status?: string; error?: { description?: string } };
        if (!rzpResp.ok || !rzpJson.id) {
          return res.status(502).json({
            error: rzpJson.error?.description || 'Razorpay refund API rejected the request. Refund was NOT marked processed.',
          });
        }
        gatewayRefundId = rzpJson.id;
        verifiedGatewayStatus = rzpJson.status === 'failed' ? 'failed' : 'processed';
      } catch {
        return res.status(502).json({ error: 'Unable to reach Razorpay refund API. Refund not marked processed.' });
      }
    }

    if (verifiedGatewayStatus !== 'processed') {
      return res.status(502).json({ error: 'Gateway did not confirm refund completion.' });
    }

    db.exec('BEGIN IMMEDIATE');
    try {
      const nextRefundedTotal = Number(order.refunded_paise || 0) + approvePaise;
      const nextOrderStatus = nextRefundedTotal >= Number(order.final_paise) ? 'refunded' : 'partially_refunded';
      const nextPaymentStatus = nextOrderStatus === 'refunded' ? 'refunded' : 'partially_refunded';

      db.prepare(
        `INSERT INTO refunds
         (refund_request_id, order_id, payment_id, user_id, gateway_refund_id, amount_paise, refund_type,
          status, destination, entitlements_revoked, processed_by, processed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'processed', 'original_method', ?, ?, datetime('now'))`
      ).run(
        requestId,
        rr.order_id,
        Number(payment.id),
        rr.user_id,
        gatewayRefundId,
        approvePaise,
        refundType,
        revokeEntitlements ? 1 : 0,
        req.user!.id
      );

      db.prepare(
        "UPDATE refund_requests SET status = 'processed', admin_note = ?, reviewed_by = ?, reviewed_at = datetime('now') WHERE id = ?"
      ).run(adminNote, req.user!.id, requestId);

      db.prepare(
        "UPDATE orders SET refunded_paise = ?, status = ?, updated_at = datetime('now') WHERE id = ?"
      ).run(nextRefundedTotal, nextOrderStatus, rr.order_id);

      db.prepare(
        "UPDATE payments SET status = ?, updated_at = datetime('now') WHERE id = ?"
      ).run(nextPaymentStatus, Number(payment.id));

      db.prepare(
        `INSERT INTO payment_events (payment_id, order_id, event_type, from_status, to_status, details_json)
         VALUES (?, ?, 'refund.processed', ?, ?, ?)`
      ).run(
        Number(payment.id),
        rr.order_id,
        String(payment.status),
        nextPaymentStatus,
        JSON.stringify({ gateway_refund_id: gatewayRefundId, amount_paise: approvePaise, refund_type: refundType })
      );

      // Suspend/revoke linked entitlements when refund completes
      if (revokeEntitlements) {
        const orderItems = db
          .prepare('SELECT product_type, product_id FROM order_items WHERE order_id = ?')
          .all(rr.order_id) as Array<{ product_type: ProductType; product_id: number }>;

        for (const it of orderItems) {
          if (it.product_type === 'course') {
            db.prepare(
              `UPDATE course_enrollments
               SET status = 'refunded', refund_status = 'refunded', updated_at = datetime('now')
               WHERE user_id = ? AND course_id = ?`
            ).run(rr.user_id, it.product_id);
          } else if (it.product_type === 'course_bundle') {
            const bundledCourses = db
              .prepare('SELECT course_id FROM course_bundle_courses WHERE bundle_id = ?')
              .all(it.product_id) as Array<{ course_id: number }>;
            for (const bc of bundledCourses) {
              db.prepare(
                `UPDATE course_enrollments
                 SET status = 'refunded', refund_status = 'refunded', updated_at = datetime('now')
                 WHERE user_id = ? AND course_id = ?`
              ).run(rr.user_id, bc.course_id);
            }
          }
        }
        db.prepare(
          "UPDATE user_product_entitlements SET status = 'refunded', updated_at = datetime('now') WHERE order_id = ?"
        ).run(rr.order_id);
        db.prepare(
          "UPDATE subscriptions SET status = 'refunded', updated_at = datetime('now') WHERE order_id = ?"
        ).run(rr.order_id);
        db.prepare(
          "UPDATE subscription_entitlements SET status = 'revoked' WHERE subscription_id IN (SELECT id FROM subscriptions WHERE order_id = ?)"
        ).run(rr.order_id);
      }

      pushFinanceNotification(
        rr.user_id,
        `Refund Processed — ${order.order_number}`,
        `रिफंड पूर्ण — ${order.order_number}`,
        `A ${refundType} refund of ${formatInrFromPaise(approvePaise)} (Ref: ${gatewayRefundId}) has been processed.`,
        `${formatInrFromPaise(approvePaise)} का रिफंड (संदर्भ: ${gatewayRefundId}) संसाधित कर दिया गया है।`
      );

      logAudit(db, {
        actorUserId: req.user!.id,
        actorEmail: req.user!.email,
        action: 'refund.processed',
        entityType: 'order',
        entityId: rr.order_id,
        details: `Refund ${gatewayRefundId} (${formatInrFromPaise(approvePaise)}), revoked=${revokeEntitlements}`,
        ipAddress: getClientIp(req),
      });

      db.exec('COMMIT');
      return res.json({
        ok: true,
        gatewayRefundId,
        refundStatus: 'processed',
        orderStatus: nextOrderStatus,
        entitlementsRevoked: revokeEntitlements,
      });
    } catch (err) {
      db.exec('ROLLBACK');
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to finalize refund.' });
    }
  });

  router.post('/admin/finance/wallet/adjust', ...requireFinanceAdmin, (req: AuthedRequest, res) => {
    if (!isWalletEnabled()) {
      return res.status(400).json({
        error: 'Student Wallet is currently disabled. Enable Wallet in Finance Settings after legal/business review.',
      });
    }
    const { user_id, txn_type, amount_paise, description } = req.body || {};
    const uid = Number(user_id);
    const amt = Math.round(Number(amount_paise) || 0);
    const type = txn_type === 'debit' ? 'debit' : 'credit';
    const desc = String(description || 'Administrator wallet adjustment').trim().slice(0, 200);
    if (!uid || amt <= 0) {
      return res.status(400).json({ error: 'Valid student ID and positive amount in paise are required.' });
    }

    const db = getDb();
    try {
      db.exec('BEGIN IMMEDIATE');
      const result = postWalletLedgerEntry({
        userId: uid,
        txnType: type,
        sourceType: 'admin_adjustment',
        amountPaise: amt,
        referenceId: `ADJ-${Date.now()}`,
        description: desc,
        actorUserId: req.user!.id,
      });
      logAudit(db, {
        actorUserId: req.user!.id,
        actorEmail: req.user!.email,
        action: `wallet.admin_${type}`,
        entityType: 'wallet',
        entityId: uid,
        details: `${type} ${formatInrFromPaise(amt)} — ${desc}`,
        ipAddress: getClientIp(req),
      });
      db.exec('COMMIT');
      return res.json({ ok: true, balance_after_paise: result.balanceAfterPaise });
    } catch (err) {
      db.exec('ROLLBACK');
      return res.status(400).json({ error: err instanceof Error ? err.message : 'Wallet adjustment failed.' });
    }
  });

  router.post('/admin/finance/reconcile/:orderId', ...requireFinanceAdmin, (req: AuthedRequest, res) => {
    const db = getDb();
    const orderId = Number(req.params.orderId);
    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId) as Record<string, unknown> | undefined;
    if (!order) return res.status(404).json({ error: 'Order not found.' });

    const payment = db
      .prepare('SELECT * FROM payments WHERE order_id = ? ORDER BY id DESC LIMIT 1')
      .get(orderId) as Record<string, unknown> | undefined;

    const expectedPaise = Number(order.final_paise);
    const paymentPaise = payment ? Number(payment.amount_paise) : 0;
    const localStatus = String(order.status);
    const gatewayStatus = payment ? String(payment.status) : 'missing';

    const discrepancy =
      expectedPaise !== paymentPaise ||
      (localStatus === 'paid' && gatewayStatus !== 'captured') ||
      (localStatus !== 'paid' && localStatus !== 'refunded' && localStatus !== 'partially_refunded' && gatewayStatus === 'captured');

    const notes = discrepancy
      ? `Mismatch detected: order=${localStatus} (${expectedPaise}), payment=${gatewayStatus} (${paymentPaise})`
      : `Reconciled clean: order=${localStatus}, payment=${gatewayStatus}, amount=${expectedPaise} paise`;

    const ins = db
      .prepare(
        `INSERT INTO gateway_reconciliation_logs
         (order_id, payment_id, gateway_order_id, gateway_payment_id, expected_paise, gateway_paise,
          local_status, gateway_status, discrepancy_flag, notes, checked_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        orderId,
        payment ? Number(payment.id) : null,
        String(order.gateway_order_id || ''),
        String(payment?.gateway_payment_id || ''),
        expectedPaise,
        paymentPaise,
        localStatus,
        gatewayStatus,
        discrepancy ? 1 : 0,
        notes,
        req.user!.id
      );

    return res.json({
      id: Number(ins.lastInsertRowid),
      discrepancy,
      notes,
    });
  });

  return router;
}
