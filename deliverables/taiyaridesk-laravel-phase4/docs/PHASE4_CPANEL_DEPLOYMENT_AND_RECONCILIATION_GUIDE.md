# TaiyariDesk Phase 4 — cPanel Shared Hosting Deployment, Razorpay & Reconciliation Guide

## 1. PHP Extensions & Composer Requirements
Ensure your cPanel PHP Selector (PHP 8.2+) enables:
- `pdo_mysql`, `mbstring`, `openssl`, `curl`, `json`, `bcmath`, `fileinfo`, `gd`, `zip`

Install Razorpay SDK & PDF generator (optional for Blade PDF invoices):
```bash
composer require razorpay/razorpay barryvdh/laravel-dompdf
```

## 2. Environment Variables (`.env`) — Test vs. Live Mode
Never commit secrets to Git or place `RAZORPAY_KEY_SECRET` / `RAZORPAY_WEBHOOK_SECRET` in frontend assets.

```ini
RAZORPAY_ENABLED=true
RAZORPAY_MODE=test
RAZORPAY_KEY_ID=rzp_test_xxxxxxxxxxxxxx
RAZORPAY_KEY_SECRET=your_test_secret_here
RAZORPAY_WEBHOOK_SECRET=your_webhook_secret_here
```

Switch to live mode ONLY after verifying test orders, webhooks, GST settings, and refunds:
```ini
RAZORPAY_MODE=live
RAZORPAY_KEY_ID=rzp_live_xxxxxxxxxxxxxx
RAZORPAY_KEY_SECRET=your_live_secret_here
RAZORPAY_WEBHOOK_SECRET=your_live_webhook_secret_here
```

## 3. Database Upgrade (Zero Data Loss)
1. Back up the existing Phase 1–3 MySQL database from cPanel → phpMyAdmin or `mysqldump`:
   ```bash
   mysqldump -u dbuser -p taiyaridesk_db > backup_before_phase4_$(date +%F).sql
   ```
2. Apply additive Phase 4 schema:
   - Via Laravel migration: `php artisan migrate --force`
   - Or import `database/database_phase4.sql` via phpMyAdmin (strictly `CREATE TABLE IF NOT EXISTS` and `INSERT IGNORE`).

## 4. HTTPS & Razorpay Webhook Registration
1. Ensure AutoSSL / Let's Encrypt HTTPS is active on `https://taiyaridesk.in`.
2. In Razorpay Dashboard → **Settings → Webhooks → Add New Webhook**:
   - **Webhook URL**: `https://taiyaridesk.in/api/webhooks/razorpay`
   - **Secret**: Matches `RAZORPAY_WEBHOOK_SECRET` in `.env`
   - **Active Events**: `payment.captured`, `payment.failed`, `order.paid`, `refund.processed`
3. Exclude `/api/webhooks/razorpay` from Laravel CSRF verification in `bootstrap/app.php` (`validateCsrfTokens(except: ['api/webhooks/razorpay'])`). Security is enforced by timing-safe raw-body HMAC-SHA256 verification.

## 5. GST, Wallet & Referral Defaults
- **GST**: Defaults to **disabled / 0%** (`gst_enabled=0`). After Indian GST/SAC tax consultation, an administrator enables GST, selects `inclusive` or `exclusive` pricing, enters Seller GSTIN & state code, and configures rates in **Admin → Payments & Revenue → Gateway, GST & Logs**.
- **Student Wallet**: Schema & ledger are included and kept **disabled by default** (`wallet_enabled=0`). Cash withdrawal is never supported.
- **Referrals**: Qualifying rewards are created strictly after the referred user's **first server-verified paid order >= ₹199 (`19900` paise)** and require administrator approval.

## 6. cPanel Cron & Queue Compatibility
Use Laravel's database queue driver (`QUEUE_CONNECTION=database`) with a standard cPanel cron job every minute:
```cron
* * * * * /usr/local/bin/php /home/cpaneluser/taiyaridesk/artisan schedule:run >> /dev/null 2>&1
```
Schedule daily subscription expiry sweeps (`subscriptions:expire`) and pending-order reconciliation (`payments:reconcile`) inside `routes/console.php`.

## 7. Payment Reconciliation & Rollback Procedure
- **Reconciliation**: If a student's browser closed before the checkout callback returned, Razorpay's `payment.captured` webhook settles the order idempotently. Administrators can also run **Admin → Payments & Revenue → Orders Ledger → Check** to reconcile any pending order against Razorpay's API and write to `gateway_reconciliation_logs`.
- **Git Branching & Rollback**:
  ```bash
  git checkout -b feature/phase-4-payments
  # To rollback cleanly if needed:
  php artisan migrate:rollback --step=1
  mysql -u dbuser -p taiyaridesk_db < backup_before_phase4_YYYY-MM-DD.sql
  ```


## Master LMS Upgrade Schema & Route Sync Notes
- **Test Series Metadata (`test_series`)**: added `subject_id`, `series_code`, `series_type`, `thumbnail_url`, `instructor_name`, `difficulty`, `passing_percentage`, `validity_days`, `language`, `updated_at`; added `/api/public/test-series/:slug` and admin `PUT/duplicate/DELETE`.
- **Course + Test Series Combo Bundles**: added `course_bundles`, `course_bundle_courses`, and `course_bundle_test_series` with product type `course_bundle` integrated into cart pricing, transactional Razorpay settlement, and automatic refund entitlement revocation.
