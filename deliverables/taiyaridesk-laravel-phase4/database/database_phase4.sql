-- ============================================================================
-- TaiyariDesk Phase 4: Payment Gateway, Subscription & Revenue Management
-- Additive MySQL 8.0+ / MariaDB 10.6+ InnoDB (utf8mb4_unicode_ci) Schema
-- Strictly non-destructive upgrade on top of Phases 1, 2, and 3
-- All monetary amounts stored in integer PAISE (1 INR = 100 paise)
-- ============================================================================

SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

-- 1. Shopping Carts
CREATE TABLE IF NOT EXISTS carts (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL UNIQUE,
  coupon_code VARCHAR(40) DEFAULT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_carts_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2. Shopping Cart Items
CREATE TABLE IF NOT EXISTS cart_items (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  cart_id BIGINT UNSIGNED NOT NULL,
  product_type ENUM('course','test_series','mock_test','pdf_material','material_bundle','subscription_plan') NOT NULL,
  product_id BIGINT UNSIGNED NOT NULL,
  quantity INT UNSIGNED NOT NULL DEFAULT 1,
  added_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_cart_product (cart_id, product_type, product_id),
  CONSTRAINT fk_cart_items_cart FOREIGN KEY (cart_id) REFERENCES carts(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. Standalone Paid Study Material Catalog (extends Phase 3 study_materials)
CREATE TABLE IF NOT EXISTS paid_material_catalog (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  material_id BIGINT UNSIGNED NOT NULL UNIQUE,
  price_paise BIGINT UNSIGNED NOT NULL DEFAULT 0,
  discount_price_paise BIGINT UNSIGNED NOT NULL DEFAULT 0,
  tax_rate_bps SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  max_downloads INT UNSIGNED DEFAULT 5,
  validity_days INT UNSIGNED DEFAULT 365,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_pmc_material FOREIGN KEY (material_id) REFERENCES study_materials(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4. Protected Study Material Bundles
CREATE TABLE IF NOT EXISTS material_bundles (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  slug VARCHAR(140) NOT NULL UNIQUE,
  title_en VARCHAR(180) NOT NULL,
  title_hi VARCHAR(180) NOT NULL,
  description_en TEXT,
  description_hi TEXT,
  price_paise BIGINT UNSIGNED NOT NULL DEFAULT 0,
  discount_price_paise BIGINT UNSIGNED NOT NULL DEFAULT 0,
  tax_rate_bps SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  max_downloads_per_pdf INT UNSIGNED DEFAULT 8,
  validity_days INT UNSIGNED DEFAULT 365,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS material_bundle_items (
  bundle_id BIGINT UNSIGNED NOT NULL,
  material_id BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (bundle_id, material_id),
  CONSTRAINT fk_mbi_bundle FOREIGN KEY (bundle_id) REFERENCES material_bundles(id) ON DELETE CASCADE,
  CONSTRAINT fk_mbi_material FOREIGN KEY (material_id) REFERENCES study_materials(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 5. Subscription Plans (Prepaid Validity Plans — Manual Renewal)
CREATE TABLE IF NOT EXISTS subscription_plans (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  slug VARCHAR(120) NOT NULL UNIQUE,
  name_en VARCHAR(160) NOT NULL,
  name_hi VARCHAR(160) NOT NULL,
  description_en TEXT,
  description_hi TEXT,
  billing_cycle ENUM('monthly','quarterly','annual','custom') NOT NULL DEFAULT 'quarterly',
  duration_days INT UNSIGNED NOT NULL DEFAULT 90,
  price_paise BIGINT UNSIGNED NOT NULL DEFAULT 0,
  discount_price_paise BIGINT UNSIGNED NOT NULL DEFAULT 0,
  tax_rate_bps SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  includes_all_courses TINYINT(1) NOT NULL DEFAULT 0,
  includes_all_test_series TINYINT(1) NOT NULL DEFAULT 1,
  includes_all_pdfs TINYINT(1) NOT NULL DEFAULT 0,
  attempt_limit_bonus INT UNSIGNED NOT NULL DEFAULT 0,
  is_featured TINYINT(1) NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 6. Orders (Server-Authoritative Integer Paise)
CREATE TABLE IF NOT EXISTS orders (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  order_number VARCHAR(64) NOT NULL UNIQUE,
  user_id BIGINT UNSIGNED NOT NULL,
  status ENUM('pending','payment_processing','paid','failed','cancelled','partially_refunded','refunded') NOT NULL DEFAULT 'pending',
  currency CHAR(3) NOT NULL DEFAULT 'INR',
  original_paise BIGINT UNSIGNED NOT NULL DEFAULT 0,
  discount_paise BIGINT UNSIGNED NOT NULL DEFAULT 0,
  taxable_paise BIGINT UNSIGNED NOT NULL DEFAULT 0,
  cgst_paise BIGINT UNSIGNED NOT NULL DEFAULT 0,
  sgst_paise BIGINT UNSIGNED NOT NULL DEFAULT 0,
  igst_paise BIGINT UNSIGNED NOT NULL DEFAULT 0,
  tax_paise BIGINT UNSIGNED NOT NULL DEFAULT 0,
  wallet_applied_paise BIGINT UNSIGNED NOT NULL DEFAULT 0,
  final_paise BIGINT UNSIGNED NOT NULL DEFAULT 0,
  refunded_paise BIGINT UNSIGNED NOT NULL DEFAULT 0,
  coupon_id BIGINT UNSIGNED DEFAULT NULL,
  coupon_code VARCHAR(40) DEFAULT NULL,
  billing_name VARCHAR(160) NOT NULL,
  billing_email VARCHAR(160) NOT NULL,
  billing_address VARCHAR(255) DEFAULT '',
  billing_state VARCHAR(20) DEFAULT '',
  billing_pin VARCHAR(16) DEFAULT '',
  billing_gstin VARCHAR(20) DEFAULT '',
  gateway_provider VARCHAR(32) NOT NULL DEFAULT 'razorpay',
  gateway_order_id VARCHAR(120) DEFAULT NULL UNIQUE,
  gateway_payment_id VARCHAR(120) DEFAULT NULL,
  idempotency_key VARCHAR(120) DEFAULT NULL UNIQUE,
  paid_at TIMESTAMP NULL DEFAULT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_orders_user_status (user_id, status),
  KEY idx_orders_created_status (created_at, status),
  CONSTRAINT fk_orders_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 7. Order Items (Immutable Line-Item Snapshot)
CREATE TABLE IF NOT EXISTS order_items (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  order_id BIGINT UNSIGNED NOT NULL,
  product_type ENUM('course','test_series','mock_test','pdf_material','material_bundle','subscription_plan') NOT NULL,
  product_id BIGINT UNSIGNED NOT NULL,
  title_en VARCHAR(200) NOT NULL,
  title_hi VARCHAR(200) NOT NULL,
  quantity INT UNSIGNED NOT NULL DEFAULT 1,
  unit_price_paise BIGINT UNSIGNED NOT NULL,
  original_paise BIGINT UNSIGNED NOT NULL,
  discount_paise BIGINT UNSIGNED NOT NULL DEFAULT 0,
  taxable_paise BIGINT UNSIGNED NOT NULL DEFAULT 0,
  tax_rate_bps SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  cgst_paise BIGINT UNSIGNED NOT NULL DEFAULT 0,
  sgst_paise BIGINT UNSIGNED NOT NULL DEFAULT 0,
  igst_paise BIGINT UNSIGNED NOT NULL DEFAULT 0,
  tax_paise BIGINT UNSIGNED NOT NULL DEFAULT 0,
  final_paise BIGINT UNSIGNED NOT NULL,
  validity_days INT UNSIGNED DEFAULT NULL,
  KEY idx_order_items_order (order_id),
  KEY idx_order_items_product (product_type, product_id),
  CONSTRAINT fk_order_items_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 8. Payments (Gateway Transaction Ledger)
CREATE TABLE IF NOT EXISTS payments (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  order_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  gateway VARCHAR(32) NOT NULL DEFAULT 'razorpay',
  gateway_mode ENUM('test','live') NOT NULL DEFAULT 'test',
  gateway_order_id VARCHAR(120) NOT NULL,
  gateway_payment_id VARCHAR(120) DEFAULT NULL UNIQUE,
  gateway_signature VARCHAR(255) DEFAULT NULL,
  amount_paise BIGINT UNSIGNED NOT NULL,
  currency CHAR(3) NOT NULL DEFAULT 'INR',
  method VARCHAR(40) DEFAULT '',
  status ENUM('created','authorized','captured','failed','cancelled','refunded') NOT NULL DEFAULT 'created',
  verified_via VARCHAR(40) DEFAULT NULL,
  verified_at TIMESTAMP NULL DEFAULT NULL,
  failure_reason VARCHAR(255) DEFAULT '',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_payments_order (order_id),
  KEY idx_payments_gw_order (gateway_order_id),
  CONSTRAINT fk_payments_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
  CONSTRAINT fk_payments_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 9. Payment Events & Razorpay Webhook Idempotency Log
CREATE TABLE IF NOT EXISTS payment_events (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  payment_id BIGINT UNSIGNED DEFAULT NULL,
  order_id BIGINT UNSIGNED DEFAULT NULL,
  event_type VARCHAR(80) NOT NULL,
  from_status VARCHAR(40) DEFAULT '',
  to_status VARCHAR(40) DEFAULT '',
  details_json JSON DEFAULT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_payment_events_order (order_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS payment_webhook_events (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  gateway VARCHAR(32) NOT NULL DEFAULT 'razorpay',
  gateway_event_id VARCHAR(120) NOT NULL UNIQUE,
  event_type VARCHAR(80) NOT NULL,
  signature_valid TINYINT(1) NOT NULL DEFAULT 0,
  payload_hash CHAR(64) NOT NULL,
  status VARCHAR(40) NOT NULL DEFAULT 'received',
  error_message VARCHAR(255) DEFAULT '',
  received_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  processed_at TIMESTAMP NULL DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 10. Subscriptions & Product Entitlements
CREATE TABLE IF NOT EXISTS subscriptions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  plan_id BIGINT UNSIGNED NOT NULL,
  order_id BIGINT UNSIGNED DEFAULT NULL,
  status ENUM('active','expired','revoked','cancelled') NOT NULL DEFAULT 'active',
  starts_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at TIMESTAMP NOT NULL,
  cancel_renewal_requested TINYINT(1) NOT NULL DEFAULT 0,
  cancelled_at TIMESTAMP NULL DEFAULT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_subs_user_status (user_id, status, expires_at),
  CONSTRAINT fk_subs_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_subs_plan FOREIGN KEY (plan_id) REFERENCES subscription_plans(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS user_product_entitlements (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  product_type ENUM('course','test_series','mock_test','pdf_material','material_bundle') NOT NULL,
  product_id BIGINT UNSIGNED NOT NULL,
  order_id BIGINT UNSIGNED DEFAULT NULL,
  status ENUM('active','expired','revoked') NOT NULL DEFAULT 'active',
  downloads_used INT UNSIGNED NOT NULL DEFAULT 0,
  max_downloads INT UNSIGNED DEFAULT NULL,
  starts_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at TIMESTAMP NULL DEFAULT NULL,
  revoked_at TIMESTAMP NULL DEFAULT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_entitlements_lookup (user_id, product_type, product_id, status),
  CONSTRAINT fk_ent_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 11. Dynamic Coupons & Atomic Redemptions
CREATE TABLE IF NOT EXISTS coupons (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(40) NOT NULL UNIQUE,
  title_en VARCHAR(160) NOT NULL,
  title_hi VARCHAR(160) NOT NULL,
  discount_type ENUM('percentage','fixed') NOT NULL DEFAULT 'percentage',
  discount_value BIGINT UNSIGNED NOT NULL,
  min_order_paise BIGINT UNSIGNED NOT NULL DEFAULT 0,
  max_discount_paise BIGINT UNSIGNED DEFAULT NULL,
  first_purchase_only TINYINT(1) NOT NULL DEFAULT 0,
  applicable_product_type VARCHAR(40) NOT NULL DEFAULT 'all',
  applicable_product_id BIGINT UNSIGNED DEFAULT NULL,
  starts_at TIMESTAMP NULL DEFAULT NULL,
  expires_at TIMESTAMP NULL DEFAULT NULL,
  total_usage_limit INT UNSIGNED DEFAULT NULL,
  per_user_limit INT UNSIGNED DEFAULT 1,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_by BIGINT UNSIGNED DEFAULT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS coupon_redemptions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  coupon_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  order_id BIGINT UNSIGNED NOT NULL UNIQUE,
  discount_paise BIGINT UNSIGNED NOT NULL,
  status ENUM('applied','reversed') NOT NULL DEFAULT 'applied',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_coupon_red_lookup (coupon_id, user_id, status),
  CONSTRAINT fk_cr_coupon FOREIGN KEY (coupon_id) REFERENCES coupons(id) ON DELETE CASCADE,
  CONSTRAINT fk_cr_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 12. Referrals & Referral Rewards (strictly after verified paid order >= min threshold)
CREATE TABLE IF NOT EXISTS referrals (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  referrer_user_id BIGINT UNSIGNED NOT NULL,
  referred_user_id BIGINT UNSIGNED NOT NULL UNIQUE,
  referral_code VARCHAR(40) NOT NULL,
  status ENUM('registered','qualified','rewarded','rejected') NOT NULL DEFAULT 'registered',
  qualifying_order_id BIGINT UNSIGNED DEFAULT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  qualified_at TIMESTAMP NULL DEFAULT NULL,
  CONSTRAINT fk_ref_referrer FOREIGN KEY (referrer_user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_ref_referred FOREIGN KEY (referred_user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS referral_rewards (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  referral_id BIGINT UNSIGNED NOT NULL UNIQUE,
  referrer_user_id BIGINT UNSIGNED NOT NULL,
  reward_type ENUM('coupon','wallet') NOT NULL DEFAULT 'coupon',
  reward_paise BIGINT UNSIGNED NOT NULL DEFAULT 10000,
  reward_coupon_code VARCHAR(40) DEFAULT '',
  status ENUM('pending_approval','approved','rejected') NOT NULL DEFAULT 'pending_approval',
  admin_note VARCHAR(255) DEFAULT '',
  reviewed_by BIGINT UNSIGNED DEFAULT NULL,
  reviewed_at TIMESTAMP NULL DEFAULT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_rrw_referral FOREIGN KEY (referral_id) REFERENCES referrals(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 13. Optional Internal Student Wallet Ledger (Disabled by Default; No Cash Withdrawal)
CREATE TABLE IF NOT EXISTS wallets (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL UNIQUE,
  balance_paise BIGINT UNSIGNED NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_wallets_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS wallet_transactions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  wallet_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  txn_type ENUM('credit','debit') NOT NULL,
  source_type VARCHAR(40) NOT NULL,
  amount_paise BIGINT UNSIGNED NOT NULL,
  balance_after_paise BIGINT UNSIGNED NOT NULL,
  reference_id VARCHAR(100) DEFAULT '',
  description VARCHAR(255) NOT NULL,
  actor_user_id BIGINT UNSIGNED DEFAULT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_wallet_txns_user (user_id, created_at),
  CONSTRAINT fk_wtxn_wallet FOREIGN KEY (wallet_id) REFERENCES wallets(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 14. GST-Ready Invoices (0% default until admin enables after Indian tax review)
CREATE TABLE IF NOT EXISTS invoices (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  invoice_number VARCHAR(64) NOT NULL UNIQUE,
  order_id BIGINT UNSIGNED NOT NULL UNIQUE,
  user_id BIGINT UNSIGNED NOT NULL,
  billing_name VARCHAR(160) NOT NULL,
  billing_email VARCHAR(160) NOT NULL,
  billing_address VARCHAR(255) DEFAULT '',
  billing_state VARCHAR(20) DEFAULT '',
  billing_pin VARCHAR(16) DEFAULT '',
  billing_gstin VARCHAR(20) DEFAULT '',
  seller_name VARCHAR(160) NOT NULL,
  seller_address VARCHAR(255) NOT NULL,
  seller_gstin VARCHAR(20) DEFAULT '',
  original_paise BIGINT UNSIGNED NOT NULL DEFAULT 0,
  discount_paise BIGINT UNSIGNED NOT NULL DEFAULT 0,
  taxable_paise BIGINT UNSIGNED NOT NULL DEFAULT 0,
  cgst_paise BIGINT UNSIGNED NOT NULL DEFAULT 0,
  sgst_paise BIGINT UNSIGNED NOT NULL DEFAULT 0,
  igst_paise BIGINT UNSIGNED NOT NULL DEFAULT 0,
  tax_paise BIGINT UNSIGNED NOT NULL DEFAULT 0,
  wallet_applied_paise BIGINT UNSIGNED NOT NULL DEFAULT 0,
  final_paise BIGINT UNSIGNED NOT NULL DEFAULT 0,
  issued_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_invoices_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 15. Refund Requests, Gateway Refunds & Reconciliation Logs
CREATE TABLE IF NOT EXISTS refund_requests (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  order_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  requested_paise BIGINT UNSIGNED NOT NULL,
  reason TEXT NOT NULL,
  status ENUM('requested','approved','rejected','refunded') NOT NULL DEFAULT 'requested',
  admin_note VARCHAR(255) DEFAULT '',
  reviewed_by BIGINT UNSIGNED DEFAULT NULL,
  reviewed_at TIMESTAMP NULL DEFAULT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_refreq_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS refunds (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  refund_request_id BIGINT UNSIGNED DEFAULT NULL,
  order_id BIGINT UNSIGNED NOT NULL,
  payment_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  gateway_refund_id VARCHAR(120) NOT NULL UNIQUE,
  amount_paise BIGINT UNSIGNED NOT NULL,
  refund_type ENUM('full','partial') NOT NULL DEFAULT 'full',
  status VARCHAR(40) NOT NULL DEFAULT 'processed',
  destination VARCHAR(40) NOT NULL DEFAULT 'original_method',
  entitlements_revoked TINYINT(1) NOT NULL DEFAULT 0,
  reason VARCHAR(255) DEFAULT '',
  processed_by BIGINT UNSIGNED DEFAULT NULL,
  processed_at TIMESTAMP NULL DEFAULT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_refunds_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
  CONSTRAINT fk_refunds_payment FOREIGN KEY (payment_id) REFERENCES payments(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS gateway_reconciliation_logs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  order_id BIGINT UNSIGNED NOT NULL,
  payment_id BIGINT UNSIGNED DEFAULT NULL,
  local_status VARCHAR(40) NOT NULL,
  gateway_status VARCHAR(40) NOT NULL,
  discrepancy_found TINYINT(1) NOT NULL DEFAULT 0,
  resolution_note VARCHAR(255) DEFAULT '',
  checked_by BIGINT UNSIGNED DEFAULT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Default Phase 4 Settings (GST Disabled=0%, Wallet Disabled by Default, Referral Min ₹199)
INSERT IGNORE INTO settings (setting_key, setting_value, setting_group) VALUES
('razorpay_enabled', '1', 'payments'),
('razorpay_mode', 'test', 'payments'),
('gst_enabled', '0', 'tax'),
('gst_pricing_mode', 'exclusive', 'tax'),
('gst_default_rate_bps', '0', 'tax'),
('seller_legal_name', 'TaiyariDesk Education Services', 'tax'),
('seller_address', 'Kanke Road, Ranchi, Jharkhand 834008', 'tax'),
('seller_state_code', 'JH', 'tax'),
('seller_gstin', '', 'tax'),
('wallet_enabled', '0', 'wallet'),
('referral_enabled', '1', 'referrals'),
('referral_min_order_paise', '19900', 'referrals'),
('referral_reward_type', 'coupon', 'referrals'),
('referral_reward_paise', '10000', 'referrals'),
('refund_window_days', '7', 'payments');

-- Seed Prepaid Subscription Plans
INSERT IGNORE INTO subscription_plans
(slug, name_en, name_hi, description_en, description_hi, billing_cycle, duration_days, price_paise, discount_price_paise, includes_all_courses, includes_all_test_series, includes_all_pdfs, attempt_limit_bonus, is_featured, sort_order)
VALUES
('monthly-exam-pass', 'Monthly Exam Pass (30 Days)', 'मासिक परीक्षा पास (30 दिन)', 'Prepaid 30-day access to all TaiyariDesk CBT mock test series and paid practice papers. Manual renewal — no automatic charges.', 'सभी TaiyariDesk CBT मॉक टेस्ट सीरीज़ के लिए 30 दिनों का प्रीपेड पास।', 'monthly', 30, 39900, 29900, 0, 1, 0, 2, 0, 1),
('quarterly-pro-pass', 'Quarterly All-Access Pro Pass (90 Days)', 'त्रैमासिक ऑल-एक्सेस प्रो पास (90 दिन)', 'Unlock all paid video courses, full CBT test series, and protected exam PDF handbooks for 90 days. Prepaid validity with manual renewal.', '90 दिनों के लिए सभी सशुल्क वीडियो कोर्स, CBT टेस्ट सीरीज़ और सुरक्षित PDF नोट्स अनलॉक करें।', 'quarterly', 90, 129900, 89900, 1, 1, 1, 5, 1, 2),
('annual-pro-membership', 'Annual All-Access Pro Membership (365 Days)', 'वार्षिक ऑल-एक्सेस प्रो सदस्यता (365 दिन)', 'Complete 12-month prepaid access to every TaiyariDesk batch, CBT test series, live doubt session, and premium PDF bundle.', 'सभी TaiyariDesk बैच, CBT टेस्ट सीरीज़ और प्रीमियम PDF बंडल तक पूरे 12 महीनों की पहुँच।', 'annual', 365, 349900, 219900, 1, 1, 1, 10, 0, 3);

SET FOREIGN_KEY_CHECKS = 1;
