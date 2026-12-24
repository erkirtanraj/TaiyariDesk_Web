import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { generateStudyNotePdf } from './lmsEngine.ts';
import { ensurePrivateVaultDirs, PRIVATE_MATERIALS_DIR } from './phase3Db.ts';

export function initializePhase4Schema(db: DatabaseSync): void {
  ensurePrivateVaultDirs();

  db.exec(`
    -- 1. Shopping Carts
    CREATE TABLE IF NOT EXISTS carts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL UNIQUE,
      coupon_code TEXT DEFAULT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    -- 2. Shopping Cart Items
    CREATE TABLE IF NOT EXISTS cart_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      cart_id INTEGER NOT NULL,
      product_type TEXT NOT NULL,
      product_id INTEGER NOT NULL,
      quantity INTEGER NOT NULL DEFAULT 1,
      added_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(cart_id, product_type, product_id),
      FOREIGN KEY (cart_id) REFERENCES carts(id) ON DELETE CASCADE
    );

    -- 3. Paid Study Material Pricing & Bundles (extends Phase 3 study_materials non-destructively)
    CREATE TABLE IF NOT EXISTS paid_material_catalog (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      material_id INTEGER NOT NULL UNIQUE,
      price_paise INTEGER NOT NULL DEFAULT 0,
      discount_price_paise INTEGER NOT NULL DEFAULT 0,
      tax_rate_bps INTEGER NOT NULL DEFAULT 0,
      max_downloads INTEGER DEFAULT 5,
      validity_days INTEGER DEFAULT 365,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (material_id) REFERENCES study_materials(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS material_bundles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      title_en TEXT NOT NULL,
      title_hi TEXT NOT NULL,
      description_en TEXT DEFAULT '',
      description_hi TEXT DEFAULT '',
      price_paise INTEGER NOT NULL DEFAULT 0,
      discount_price_paise INTEGER NOT NULL DEFAULT 0,
      tax_rate_bps INTEGER NOT NULL DEFAULT 0,
      max_downloads_per_pdf INTEGER DEFAULT 5,
      validity_days INTEGER DEFAULT 365,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS material_bundle_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      bundle_id INTEGER NOT NULL,
      material_id INTEGER NOT NULL,
      UNIQUE(bundle_id, material_id),
      FOREIGN KEY (bundle_id) REFERENCES material_bundles(id) ON DELETE CASCADE,
      FOREIGN KEY (material_id) REFERENCES study_materials(id) ON DELETE CASCADE
    );

    -- 3b. Course + Test Series Combo Bundles
    CREATE TABLE IF NOT EXISTS course_bundles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      title_en TEXT NOT NULL,
      title_hi TEXT NOT NULL,
      description_en TEXT DEFAULT '',
      description_hi TEXT DEFAULT '',
      thumbnail_url TEXT DEFAULT '',
      price_paise INTEGER NOT NULL DEFAULT 0,
      discount_price_paise INTEGER NOT NULL DEFAULT 0,
      tax_rate_bps INTEGER NOT NULL DEFAULT 0,
      validity_days INTEGER NOT NULL DEFAULT 365,
      is_active INTEGER NOT NULL DEFAULT 1,
      is_featured INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS course_bundle_courses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      bundle_id INTEGER NOT NULL,
      course_id INTEGER NOT NULL,
      UNIQUE(bundle_id, course_id),
      FOREIGN KEY (bundle_id) REFERENCES course_bundles(id) ON DELETE CASCADE,
      FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS course_bundle_test_series (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      bundle_id INTEGER NOT NULL,
      test_series_id INTEGER NOT NULL,
      UNIQUE(bundle_id, test_series_id),
      FOREIGN KEY (bundle_id) REFERENCES course_bundles(id) ON DELETE CASCADE,
      FOREIGN KEY (test_series_id) REFERENCES test_series(id) ON DELETE CASCADE
    );

    -- 4. Orders (all amounts stored in integer paise)
    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_number TEXT NOT NULL UNIQUE,
      user_id INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      currency TEXT NOT NULL DEFAULT 'INR',
      original_paise INTEGER NOT NULL DEFAULT 0,
      discount_paise INTEGER NOT NULL DEFAULT 0,
      taxable_paise INTEGER NOT NULL DEFAULT 0,
      cgst_paise INTEGER NOT NULL DEFAULT 0,
      sgst_paise INTEGER NOT NULL DEFAULT 0,
      igst_paise INTEGER NOT NULL DEFAULT 0,
      tax_paise INTEGER NOT NULL DEFAULT 0,
      wallet_applied_paise INTEGER NOT NULL DEFAULT 0,
      final_paise INTEGER NOT NULL DEFAULT 0,
      refunded_paise INTEGER NOT NULL DEFAULT 0,
      coupon_id INTEGER DEFAULT NULL,
      coupon_code TEXT DEFAULT '',
      payment_method TEXT DEFAULT '',
      gateway_order_id TEXT DEFAULT NULL,
      gateway_payment_id TEXT DEFAULT NULL,
      billing_name TEXT DEFAULT '',
      billing_address TEXT DEFAULT '',
      billing_state TEXT DEFAULT '',
      billing_pin TEXT DEFAULT '',
      billing_gstin TEXT DEFAULT '',
      idempotency_key TEXT DEFAULT NULL,
      paid_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_orders_user_status ON orders(user_id, status, created_at);
    CREATE INDEX IF NOT EXISTS idx_orders_gateway_order ON orders(gateway_order_id);

    -- 5. Order Items (immutable snapshot at checkout)
    CREATE TABLE IF NOT EXISTS order_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL,
      product_type TEXT NOT NULL,
      product_id INTEGER NOT NULL,
      title_en TEXT NOT NULL,
      title_hi TEXT NOT NULL,
      quantity INTEGER NOT NULL DEFAULT 1,
      unit_price_paise INTEGER NOT NULL DEFAULT 0,
      original_paise INTEGER NOT NULL DEFAULT 0,
      discount_paise INTEGER NOT NULL DEFAULT 0,
      taxable_paise INTEGER NOT NULL DEFAULT 0,
      tax_rate_bps INTEGER NOT NULL DEFAULT 0,
      cgst_paise INTEGER NOT NULL DEFAULT 0,
      sgst_paise INTEGER NOT NULL DEFAULT 0,
      igst_paise INTEGER NOT NULL DEFAULT 0,
      tax_paise INTEGER NOT NULL DEFAULT 0,
      final_paise INTEGER NOT NULL DEFAULT 0,
      validity_days INTEGER DEFAULT NULL,
      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items(order_id);

    -- 6. Payments
    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      gateway TEXT NOT NULL DEFAULT 'razorpay',
      gateway_mode TEXT NOT NULL DEFAULT 'test',
      gateway_order_id TEXT NOT NULL,
      gateway_payment_id TEXT DEFAULT NULL UNIQUE,
      gateway_signature TEXT DEFAULT NULL,
      amount_paise INTEGER NOT NULL,
      currency TEXT NOT NULL DEFAULT 'INR',
      status TEXT NOT NULL DEFAULT 'created',
      method TEXT DEFAULT '',
      failure_code TEXT DEFAULT '',
      failure_reason TEXT DEFAULT '',
      signature_verified INTEGER NOT NULL DEFAULT 0,
      verified_via TEXT DEFAULT '',
      captured_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_payments_order ON payments(order_id, status);

    -- 7. Payment Events (immutable transition audit log)
    CREATE TABLE IF NOT EXISTS payment_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      payment_id INTEGER DEFAULT NULL,
      order_id INTEGER NOT NULL,
      event_type TEXT NOT NULL,
      from_status TEXT DEFAULT '',
      to_status TEXT DEFAULT '',
      details_json TEXT DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (payment_id) REFERENCES payments(id) ON DELETE SET NULL,
      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
    );

    -- 8. Payment Webhook Events (idempotent replay protection)
    CREATE TABLE IF NOT EXISTS payment_webhook_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      gateway TEXT NOT NULL DEFAULT 'razorpay',
      gateway_event_id TEXT NOT NULL UNIQUE,
      event_type TEXT NOT NULL,
      signature_valid INTEGER NOT NULL DEFAULT 0,
      payload_hash TEXT NOT NULL,
      processed INTEGER NOT NULL DEFAULT 0,
      processing_result TEXT DEFAULT '',
      received_at TEXT NOT NULL DEFAULT (datetime('now')),
      processed_at TEXT DEFAULT NULL
    );

    -- 9. Subscription Plans
    CREATE TABLE IF NOT EXISTS subscription_plans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      name_en TEXT NOT NULL,
      name_hi TEXT NOT NULL,
      description_en TEXT DEFAULT '',
      description_hi TEXT DEFAULT '',
      billing_cycle TEXT NOT NULL DEFAULT 'quarterly',
      duration_days INTEGER NOT NULL DEFAULT 90,
      price_paise INTEGER NOT NULL DEFAULT 0,
      discount_price_paise INTEGER NOT NULL DEFAULT 0,
      tax_rate_bps INTEGER NOT NULL DEFAULT 0,
      includes_all_courses INTEGER NOT NULL DEFAULT 0,
      includes_all_test_series INTEGER NOT NULL DEFAULT 0,
      includes_all_pdfs INTEGER NOT NULL DEFAULT 0,
      included_course_ids_json TEXT NOT NULL DEFAULT '[]',
      included_test_series_ids_json TEXT NOT NULL DEFAULT '[]',
      attempt_limit_bonus INTEGER NOT NULL DEFAULT 0,
      renewal_mode TEXT NOT NULL DEFAULT 'manual_prepaid',
      is_featured INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- 10. Subscriptions
    CREATE TABLE IF NOT EXISTS subscriptions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      plan_id INTEGER NOT NULL,
      order_id INTEGER DEFAULT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      starts_at TEXT NOT NULL DEFAULT (datetime('now')),
      expires_at TEXT NOT NULL,
      cancel_renewal_requested INTEGER NOT NULL DEFAULT 0,
      cancelled_at TEXT DEFAULT NULL,
      expiry_reminder_sent_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (plan_id) REFERENCES subscription_plans(id) ON DELETE RESTRICT,
      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE SET NULL
    );
    CREATE INDEX IF NOT EXISTS idx_subscriptions_user_status ON subscriptions(user_id, status, expires_at);

    -- 11. Subscription Entitlements
    CREATE TABLE IF NOT EXISTS subscription_entitlements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      subscription_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      entitlement_scope TEXT NOT NULL,
      target_id INTEGER DEFAULT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (subscription_id) REFERENCES subscriptions(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    -- 12. User Product Entitlements (Phase 2 Test Series / Mock Tests & Phase 3 Paid PDFs / Bundles)
    CREATE TABLE IF NOT EXISTS user_product_entitlements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      order_id INTEGER DEFAULT NULL,
      product_type TEXT NOT NULL,
      product_id INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      starts_at TEXT NOT NULL DEFAULT (datetime('now')),
      expires_at TEXT DEFAULT NULL,
      max_downloads INTEGER DEFAULT NULL,
      downloads_used INTEGER NOT NULL DEFAULT 0,
      attempt_limit_override INTEGER DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(user_id, product_type, product_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE SET NULL
    );
    CREATE INDEX IF NOT EXISTS idx_upe_user_type ON user_product_entitlements(user_id, product_type, status);

    -- 13. Coupons
    CREATE TABLE IF NOT EXISTS coupons (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      title_en TEXT NOT NULL,
      title_hi TEXT NOT NULL,
      discount_type TEXT NOT NULL DEFAULT 'percentage',
      discount_value INTEGER NOT NULL DEFAULT 10,
      min_order_paise INTEGER NOT NULL DEFAULT 0,
      max_discount_paise INTEGER DEFAULT NULL,
      first_purchase_only INTEGER NOT NULL DEFAULT 0,
      applicable_product_type TEXT NOT NULL DEFAULT 'all',
      applicable_product_id INTEGER DEFAULT NULL,
      starts_at TEXT DEFAULT NULL,
      expires_at TEXT DEFAULT NULL,
      total_usage_limit INTEGER DEFAULT NULL,
      per_user_limit INTEGER DEFAULT 1,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_by INTEGER DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- 14. Coupon Redemptions
    CREATE TABLE IF NOT EXISTS coupon_redemptions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      coupon_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      order_id INTEGER NOT NULL,
      discount_paise INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'applied',
      redeemed_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(coupon_id, order_id),
      FOREIGN KEY (coupon_id) REFERENCES coupons(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
    );

    -- 15. Referrals
    CREATE TABLE IF NOT EXISTS referrals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      referrer_user_id INTEGER NOT NULL,
      referred_user_id INTEGER NOT NULL UNIQUE,
      referral_code TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'registered',
      qualifying_order_id INTEGER DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      qualified_at TEXT DEFAULT NULL,
      FOREIGN KEY (referrer_user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (referred_user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (qualifying_order_id) REFERENCES orders(id) ON DELETE SET NULL
    );

    -- 16. Referral Rewards
    CREATE TABLE IF NOT EXISTS referral_rewards (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      referral_id INTEGER NOT NULL UNIQUE,
      referrer_user_id INTEGER NOT NULL,
      reward_type TEXT NOT NULL DEFAULT 'coupon',
      reward_paise INTEGER NOT NULL DEFAULT 10000,
      reward_coupon_code TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending_approval',
      admin_note TEXT DEFAULT '',
      reviewed_by INTEGER DEFAULT NULL,
      reviewed_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (referral_id) REFERENCES referrals(id) ON DELETE CASCADE,
      FOREIGN KEY (referrer_user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    -- 17. Wallets (immutable balance derived from ledger; disabled by default until Admin enables)
    CREATE TABLE IF NOT EXISTS wallets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL UNIQUE,
      balance_paise INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    -- 18. Wallet Transactions (immutable ledger — no direct unlogged balance edits)
    CREATE TABLE IF NOT EXISTS wallet_transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      wallet_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      txn_type TEXT NOT NULL,
      source_type TEXT NOT NULL,
      amount_paise INTEGER NOT NULL,
      balance_after_paise INTEGER NOT NULL,
      reference_id TEXT DEFAULT '',
      description TEXT NOT NULL,
      actor_user_id INTEGER DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (wallet_id) REFERENCES wallets(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_wallet_txns_user ON wallet_transactions(user_id, created_at);

    -- 19. Invoices (GST-ready)
    CREATE TABLE IF NOT EXISTS invoices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_number TEXT NOT NULL UNIQUE,
      order_id INTEGER NOT NULL UNIQUE,
      user_id INTEGER NOT NULL,
      billing_name TEXT NOT NULL,
      billing_email TEXT NOT NULL,
      billing_address TEXT DEFAULT '',
      billing_state TEXT DEFAULT '',
      billing_pin TEXT DEFAULT '',
      billing_gstin TEXT DEFAULT '',
      seller_name TEXT NOT NULL,
      seller_address TEXT NOT NULL,
      seller_gstin TEXT DEFAULT '',
      original_paise INTEGER NOT NULL DEFAULT 0,
      discount_paise INTEGER NOT NULL DEFAULT 0,
      taxable_paise INTEGER NOT NULL DEFAULT 0,
      cgst_paise INTEGER NOT NULL DEFAULT 0,
      sgst_paise INTEGER NOT NULL DEFAULT 0,
      igst_paise INTEGER NOT NULL DEFAULT 0,
      tax_paise INTEGER NOT NULL DEFAULT 0,
      wallet_applied_paise INTEGER NOT NULL DEFAULT 0,
      final_paise INTEGER NOT NULL DEFAULT 0,
      issued_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    -- 20. Refund Requests
    CREATE TABLE IF NOT EXISTS refund_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      requested_paise INTEGER NOT NULL,
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'requested',
      admin_note TEXT DEFAULT '',
      reviewed_by INTEGER DEFAULT NULL,
      reviewed_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    -- 21. Refunds (verified gateway records)
    CREATE TABLE IF NOT EXISTS refunds (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      refund_request_id INTEGER DEFAULT NULL,
      order_id INTEGER NOT NULL,
      payment_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      gateway_refund_id TEXT NOT NULL UNIQUE,
      amount_paise INTEGER NOT NULL,
      refund_type TEXT NOT NULL DEFAULT 'full',
      status TEXT NOT NULL DEFAULT 'processing',
      destination TEXT NOT NULL DEFAULT 'original_method',
      entitlements_revoked INTEGER NOT NULL DEFAULT 0,
      processed_by INTEGER DEFAULT NULL,
      processed_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (refund_request_id) REFERENCES refund_requests(id) ON DELETE SET NULL,
      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
      FOREIGN KEY (payment_id) REFERENCES payments(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    -- 22. Gateway Reconciliation Logs
    CREATE TABLE IF NOT EXISTS gateway_reconciliation_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER DEFAULT NULL,
      payment_id INTEGER DEFAULT NULL,
      gateway_order_id TEXT DEFAULT '',
      gateway_payment_id TEXT DEFAULT '',
      expected_paise INTEGER NOT NULL DEFAULT 0,
      gateway_paise INTEGER NOT NULL DEFAULT 0,
      local_status TEXT DEFAULT '',
      gateway_status TEXT DEFAULT '',
      discrepancy_flag INTEGER NOT NULL DEFAULT 0,
      notes TEXT DEFAULT '',
      checked_by INTEGER DEFAULT NULL,
      checked_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- 23. Immutable instructor earnings ledger. One source row per paid course order item.
    CREATE TABLE IF NOT EXISTS instructor_earnings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      instructor_user_id INTEGER NOT NULL,
      course_id INTEGER NOT NULL,
      order_id INTEGER NOT NULL,
      order_item_id INTEGER NOT NULL,
      student_user_id INTEGER NOT NULL,
      gross_paise INTEGER NOT NULL,
      refund_adjustment_paise INTEGER NOT NULL DEFAULT 0,
      platform_fee_paise INTEGER NOT NULL,
      net_earning_paise INTEGER NOT NULL,
      revenue_share_bps INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      available_at TEXT NOT NULL DEFAULT (datetime('now', '+7 days')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(order_item_id),
      FOREIGN KEY (instructor_user_id) REFERENCES users(id) ON DELETE RESTRICT,
      FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE RESTRICT,
      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE RESTRICT,
      FOREIGN KEY (order_item_id) REFERENCES order_items(id) ON DELETE RESTRICT,
      FOREIGN KEY (student_user_id) REFERENCES users(id) ON DELETE RESTRICT
    );
    CREATE INDEX IF NOT EXISTS idx_instructor_earnings_user_status ON instructor_earnings(instructor_user_id, status, available_at);

    -- 24. Payout batches and immutable settlement references.
    CREATE TABLE IF NOT EXISTS instructor_payouts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      instructor_user_id INTEGER NOT NULL,
      amount_paise INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'requested',
      payout_reference TEXT DEFAULT '',
      payment_method TEXT DEFAULT '',
      admin_note TEXT DEFAULT '',
      requested_at TEXT NOT NULL DEFAULT (datetime('now')),
      processed_at TEXT DEFAULT NULL,
      processed_by INTEGER DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (instructor_user_id) REFERENCES users(id) ON DELETE RESTRICT,
      FOREIGN KEY (processed_by) REFERENCES users(id) ON DELETE SET NULL
    );
    CREATE TABLE IF NOT EXISTS instructor_payout_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      payout_id INTEGER NOT NULL,
      earning_id INTEGER NOT NULL UNIQUE,
      amount_paise INTEGER NOT NULL,
      FOREIGN KEY (payout_id) REFERENCES instructor_payouts(id) ON DELETE RESTRICT,
      FOREIGN KEY (earning_id) REFERENCES instructor_earnings(id) ON DELETE RESTRICT
    );
    CREATE INDEX IF NOT EXISTS idx_instructor_payouts_user_status ON instructor_payouts(instructor_user_id, status, requested_at);
  `);
}

export function seedPhase4Database(db: DatabaseSync): void {
  // 1. Default Phase 4 Settings (GST 0% disabled by default, Wallet disabled by default, Referral min ₹199)
  const insertSetting = db.prepare(
    'INSERT OR IGNORE INTO settings (setting_key, setting_value, setting_group) VALUES (?, ?, ?)'
  );
  const phase4Settings: Array<[string, string, string]> = [
    ['razorpay_enabled', '1', 'payments'],
    ['razorpay_mode', (process.env.RAZORPAY_MODE || 'test').toLowerCase() === 'live' ? 'live' : 'test', 'payments'],
    ['gst_enabled', '0', 'tax'],
    ['gst_pricing_mode', 'exclusive', 'tax'],
    ['gst_default_rate_bps', '0', 'tax'],
    ['seller_legal_name', 'TaiyariDesk Education Services', 'tax'],
    ['seller_address', 'Kanke Road, Ranchi, Jharkhand 834008', 'tax'],
    ['seller_state_code', 'JH', 'tax'],
    ['seller_gstin', '', 'tax'],
    ['wallet_enabled', '0', 'wallet'],
    ['referral_enabled', '1', 'referrals'],
    ['referral_min_order_paise', '19900', 'referrals'],
    ['referral_reward_type', 'coupon', 'referrals'],
    ['referral_reward_paise', '10000', 'referrals'],
    ['refund_window_days', '7', 'payments'],
    ['instructor_revenue_share_bps', '7000', 'instructors'],
    ['instructor_payout_min_paise', '100000', 'instructors'],
  ];
  for (const s of phase4Settings) insertSetting.run(...s);

  // 2. Seed Subscription Plans (prepaid validity plans — honest manual renewal, no fake recurring claim)
  const planCount = (db.prepare('SELECT COUNT(*) as c FROM subscription_plans').get() as { c: number }).c;
  if (planCount === 0) {
    const insPlan = db.prepare(
      `INSERT INTO subscription_plans
       (slug, name_en, name_hi, description_en, description_hi, billing_cycle, duration_days,
        price_paise, discount_price_paise, tax_rate_bps, includes_all_courses, includes_all_test_series,
        includes_all_pdfs, attempt_limit_bonus, renewal_mode, is_featured, is_active, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, 'manual_prepaid', ?, 1, ?)`
    );
    insPlan.run(
      'monthly-starter-pass',
      'Monthly Exam Pass (30 Days)',
      'मासिक परीक्षा पास (30 दिन)',
      'Full access to all paid Test Series, CBT Mock Tests, and revision PDFs for 30 days. Prepaid validity—renew anytime without auto-debit.',
      '30 दिनों के लिए सभी सशुल्क टेस्ट सीरीज़, CBT मॉक टेस्ट और रिवीजन PDF तक पूर्ण पहुँच। प्रीपेड वैधता—बिना ऑटो-डेबिट कभी भी नवीनीकरण करें।',
      'monthly',
      30,
      39900,
      29900,
      0,
      1,
      1,
      3,
      0,
      1
    );
    insPlan.run(
      'quarterly-coaching-pass',
      'Quarterly Coaching & Test Pass (90 Days)',
      'त्रैमासिक कोचिंग और टेस्ट पास (90 दिन)',
      'Unlocks all paid video courses, test series, and private PDF handbooks for 90 days across SSC, Railway, CTET, and JSSC.',
      'SSC, रेलवे, CTET और JSSC के सभी सशुल्क वीडियो कोर्स, टेस्ट सीरीज़ और सुरक्षित PDF नोट्स 90 दिनों के लिए अनलॉक करें।',
      'quarterly',
      90,
      129900,
      89900,
      1,
      1,
      1,
      5,
      1,
      2
    );
    insPlan.run(
      'annual-all-access-pass',
      'Annual All-Access Pro Membership (365 Days)',
      'वार्षिक ऑल-एक्सेस प्रो सदस्यता (365 दिन)',
      'Complete 12-month access to every TaiyariDesk video batch, CBT test series, live revision session, and premium PDF bundle.',
      'सभी TaiyariDesk वीडियो बैच, CBT टेस्ट सीरीज़, लाइव रिवीजन सत्र और प्रीमियम PDF बंडल तक पूरे 12 महीनों की पहुँच।',
      'annual',
      365,
      349900,
      219900,
      1,
      1,
      1,
      10,
      0,
      3
    );
  }

  // 3. Seed Standalone Paid PDF Notes & Study Material Bundle (private vault outside public root)
  const paidMatCount = (db.prepare('SELECT COUNT(*) as c FROM paid_material_catalog').get() as { c: number }).c;
  if (paidMatCount === 0) {
    const pdf1Key = 'ssc_cgl_quant_2027_master_compendium.pdf';
    const pdf2Key = 'jharkhand_gk_cnt_spt_digest_2027.pdf';
    const pdf1Path = path.join(PRIVATE_MATERIALS_DIR, pdf1Key);
    const pdf2Path = path.join(PRIVATE_MATERIALS_DIR, pdf2Key);

    if (!fs.existsSync(pdf1Path)) {
      const buf1 = generateStudyNotePdf({
        title: 'SSC CGL 2027 Quantitative Aptitude 500-Shortcut Master Compendium',
        examLabel: 'SSC CGL Tier I & II',
        subjectLabel: 'Quantitative Aptitude',
        keyPoints: [
          'Chapter 1: Percentage-Fraction Tables (1/2 to 1/25) & Successive Change Formula',
          'Chapter 2: Profit, Loss, Marked Price & Dishonest Dealer Shortcuts',
          'Chapter 3: Time, Speed, Distance, Boats & Streams Tier-II Drills',
          'Chapter 4: Geometry & Mensuration High-Frequency Theorem Sheet',
        ],
      });
      fs.writeFileSync(pdf1Path, buf1);
    }
    if (!fs.existsSync(pdf2Path)) {
      const buf2 = generateStudyNotePdf({
        title: 'JSSC CGL & JPSC Jharkhand GK + CNT/SPT Act High-Yield Digest',
        examLabel: 'JSSC CGL & JPSC',
        subjectLabel: 'Jharkhand General Studies',
        keyPoints: [
          'Section 1: Chotanagpur Tenancy (CNT) Act 1908 — Key Sections & Amendments',
          'Section 2: Santhal Pargana Tenancy (SPT) Act 1949 — Exam Revision Points',
          'Section 3: Jharkhand Tribal Governance, Rivers, Minerals & 2026 Budget Highlights',
        ],
      });
      fs.writeFileSync(pdf2Path, buf2);
    }

    const sscExam = db.prepare("SELECT id FROM exams WHERE slug = 'ssc-cgl'").get() as { id: number } | undefined;
    const jsscExam = db.prepare("SELECT id FROM exams WHERE slug = 'jssc-cgl'").get() as { id: number } | undefined;
    const matCat = db.prepare('SELECT id FROM material_categories ORDER BY id ASC LIMIT 1').get() as
      | { id: number }
      | undefined;

    const insMat = db.prepare(
      `INSERT INTO study_materials
       (course_id, exam_id, category_id, subject_name, chapter_name, title_en, title_hi, description_en, description_hi,
        access_type, file_name, stored_key, mime_type, file_size_bytes, is_active)
       VALUES (NULL, ?, ?, ?, ?, ?, ?, ?, ?, 'paid', ?, ?, 'application/pdf', ?, 1)`
    );

    const m1 = insMat.run(
      sscExam?.id ?? null,
      matCat?.id ?? null,
      'Quantitative Aptitude',
      'Complete Formula Compendium',
      'SSC CGL 2027 Quant 500-Shortcut Master PDF',
      'SSC CGL 2027 गणित 500-शॉर्टकट मास्टर PDF',
      'Bilingual exam-ready formula handbook covering Arithmetic & Advanced Maths with 2024-2026 PYQ patterns.',
      '2024-2026 PYQ पैटर्न के साथ अंकगणित और एडवांस मैथ्स की द्विभाषी शॉर्टकट पुस्तिका।',
      'SSC_CGL_2027_Quant_Master_Compendium.pdf',
      `materials/${pdf1Key}`,
      fs.statSync(pdf1Path).size
    );
    const mat1Id = Number(m1.lastInsertRowid);

    const m2 = insMat.run(
      jsscExam?.id ?? null,
      matCat?.id ?? null,
      'Jharkhand General Studies',
      'CNT / SPT & State GK',
      'JSSC & JPSC Jharkhand GK + CNT/SPT Act PDF Digest',
      'JSSC और JPSC झारखंड GK + CNT/SPT अधिनियम PDF डाइजेस्ट',
      'High-yield bilingual PDF digest for Jharkhand Paper-II & Paper-III preparation with act-wise tables.',
      'झारखंड पेपर-II और पेपर-III के लिए अधिनियम-वार तालिकाओं सहित उच्च-उपयोगी PDF डाइजेस्ट।',
      'JSSC_JPSC_Jharkhand_GK_Digest.pdf',
      `materials/${pdf2Key}`,
      fs.statSync(pdf2Path).size
    );
    const mat2Id = Number(m2.lastInsertRowid);

    const insPrice = db.prepare(
      `INSERT OR IGNORE INTO paid_material_catalog
       (material_id, price_paise, discount_price_paise, tax_rate_bps, max_downloads, validity_days, is_active)
       VALUES (?, ?, ?, 0, ?, ?, 1)`
    );
    insPrice.run(mat1Id, 19900, 14900, 5, 365);
    insPrice.run(mat2Id, 24900, 17900, 5, 365);

    const insBundle = db.prepare(
      `INSERT OR IGNORE INTO material_bundles
       (slug, title_en, title_hi, description_en, description_hi, price_paise, discount_price_paise, tax_rate_bps, max_downloads_per_pdf, validity_days, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, 8, 365, 1)`
    );
    const bRes = insBundle.run(
      'complete-2027-bilingual-pdf-bundle',
      'Complete 2027 Bilingual PDF Study Bundle (SSC + Jharkhand GK)',
      'सम्पूर्ण 2027 द्विभाषी PDF अध्ययन बंडल (SSC + झारखंड GK)',
      'Includes both protected exam-ready PDF handbooks at 35% bundle savings with 8 secure downloads per file.',
      'दोनों सुरक्षित परीक्षा-उपयोगी PDF पुस्तिकाएं 35% बंडल बचत और प्रति फ़ाइल 8 सुरक्षित डाउनलोड के साथ।',
      44800,
      27900
    );
    const bundleId = Number(bRes.lastInsertRowid);
    if (bundleId > 0) {
      db.prepare('INSERT OR IGNORE INTO material_bundle_items (bundle_id, material_id) VALUES (?, ?)').run(
        bundleId,
        mat1Id
      );
      db.prepare('INSERT OR IGNORE INTO material_bundle_items (bundle_id, material_id) VALUES (?, ?)').run(
        bundleId,
        mat2Id
      );
    }
  }

  // 4. Seed Paid Test Series pricing on an existing Phase 2 test series (so Paid Test Series & Individual Test purchasing can be tested immediately without breaking free tests)
  const paidTsCount = (db.prepare('SELECT COUNT(*) as c FROM test_series WHERE is_paid = 1').get() as { c: number }).c;
  if (paidTsCount === 0) {
    // Mark RRB NTPC CBT-1 series as paid while keeping SSC CGL, CTET & JSSC free tests intact
    db.prepare(
      `UPDATE test_series
       SET is_paid = 1, price_inr = 399, discount_price_inr = 249
       WHERE slug = 'rrb-ntpc-cbt1-series'`
    ).run();
    const rrbSeries = db.prepare("SELECT id FROM test_series WHERE slug = 'rrb-ntpc-cbt1-series'").get() as
      | { id: number }
      | undefined;
    if (rrbSeries) {
      db.prepare('UPDATE tests SET is_free = 0 WHERE test_series_id = ?').run(rrbSeries.id);
    }
  }

  // 5. Seed Dynamic Coupons
  const couponCount = (db.prepare('SELECT COUNT(*) as c FROM coupons').get() as { c: number }).c;
  if (couponCount === 0) {
    const insCoupon = db.prepare(
      `INSERT INTO coupons
       (code, title_en, title_hi, discount_type, discount_value, min_order_paise, max_discount_paise,
        first_purchase_only, applicable_product_type, applicable_product_id, starts_at, expires_at,
        total_usage_limit, per_user_limit, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, '2025-01-01T00:00:00Z', '2028-12-31T23:59:59Z', ?, ?, 1)`
    );
    insCoupon.run(
      'TAIYARI15',
      '15% Off All Courses, Test Series & Plans',
      'सभी कोर्स, टेस्ट सीरीज़ और प्लान पर 15% छूट',
      'percentage',
      15,
      19900,
      30000,
      0,
      'all',
      500,
      2
    );
    insCoupon.run(
      'FIRST100',
      'Flat ₹100 Off Your First Paid Order',
      'आपके पहले सशुल्क ऑर्डर पर ₹100 की सीधी छूट',
      'fixed',
      10000,
      24900,
      10000,
      1,
      'all',
      1000,
      1
    );
    insCoupon.run(
      'PDF50',
      'Flat ₹50 Off Protected PDF Notes & Bundles',
      'सुरक्षित PDF नोट्स और बंडल पर ₹50 छूट',
      'fixed',
      5000,
      14900,
      5000,
      0,
      'pdf_material',
      300,
      2
    );
  }

  // 6. Seed Course + Test Series Combo Bundle
  const cbCount = (db.prepare('SELECT COUNT(*) as c FROM course_bundles').get() as { c: number }).c;
  if (cbCount === 0) {
    const rrbCourse = db.prepare("SELECT id FROM courses WHERE slug = 'rrb-ntpc-cbt-master-batch'").get() as
      | { id: number }
      | undefined;
    const rrbSeries = db.prepare("SELECT id FROM test_series WHERE slug = 'rrb-ntpc-cbt1-series'").get() as
      | { id: number }
      | undefined;
    if (rrbCourse && rrbSeries) {
      const cbRes = db.prepare(
        `INSERT INTO course_bundles
         (slug, title_en, title_hi, description_en, description_hi, thumbnail_url, price_paise, discount_price_paise, tax_rate_bps, validity_days, is_active, is_featured)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 365, 1, 1)`
      ).run(
        'rrb-ntpc-complete-video-plus-cbt-combo',
        'RRB NTPC CBT-1 Complete Video Course + Test Series Combo',
        'आरआरबी एनटीपीसी सीबीटी-1 संपूर्ण वीडियो कोर्स + टेस्ट सीरीज़ कॉम्बो',
        'Unlock the full RRB NTPC Master Coaching Video Batch together with the paid RRB NTPC CBT-1 Rapid Practice Test Series for 365 days at combined savings.',
        '365 दिनों के लिए आरआरबी एनटीपीसी मास्टर वीडियो बैच और सशुल्क सीबीटी-1 टेस्ट सीरीज़ एक साथ किफायती कॉम्बो में प्राप्त करें।',
        '/src/assets/images/exam_railway_prep_1797252795019.jpg',
        149900,
        89900
      );
      const comboId = Number(cbRes.lastInsertRowid);
      if (comboId > 0) {
        db.prepare('INSERT OR IGNORE INTO course_bundle_courses (bundle_id, course_id) VALUES (?, ?)').run(
          comboId,
          rrbCourse.id
        );
        db.prepare('INSERT OR IGNORE INTO course_bundle_test_series (bundle_id, test_series_id) VALUES (?, ?)').run(
          comboId,
          rrbSeries.id
        );
      }
    }
  }
}
