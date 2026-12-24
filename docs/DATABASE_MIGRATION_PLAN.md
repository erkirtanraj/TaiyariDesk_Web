# TaiyariDesk Database Migration Plan (SQLite → MySQL 8.0+)

**Status:** Planning document only — **no destructive migration has been executed** pending owner approval of Strategy A (Express + MySQL) vs Strategy B (Laravel + MySQL).

## Why Migrate Off SQLite for Production?
SQLite (now hardened with `WAL`, `synchronous = NORMAL`, `busy_timeout = 5000`, `BEGIN IMMEDIATE`, and composite indexes) handles development and modest single-node traffic well. At 500,000 registered students with concurrent CBT mock battles, checkouts, and analytics writes, SQLite's single-writer lock becomes the primary bottleneck (confirmed by the p99 tail latency in `docs/LOAD_TEST_REPORT.md`).

## Core SQLite → MySQL 8.0+ Type Mapping

| SQLite Type / Syntax | MySQL 8.0+ Equivalent | Notes |
|---|---|---|
| `INTEGER PRIMARY KEY AUTOINCREMENT` | `BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY` | Safe headroom past 2B rows |
| `TEXT` (dates/timestamps) | `DATETIME(3)` / `TIMESTAMP` (UTC) | Enforce UTC on connection pool |
| `TEXT` (enums/slugs/emails) | `VARCHAR(191)` with `utf8mb4_unicode_ci` | Safe unique index length |
| `TEXT` (JSON columns) | `JSON` | Validate shape before insert |
| `INTEGER` booleans (`0`/`1`) | `TINYINT(1) NOT NULL DEFAULT 0` | Preserve strict `0`/`1` semantics |
| Monetary amounts (paise) | `BIGINT NOT NULL DEFAULT 0` | Never use `FLOAT`/`DOUBLE` |
| `INSERT OR IGNORE` | `INSERT IGNORE` | Check `affectedRows` |
| `ON CONFLICT(...) DO UPDATE` | `INSERT ... ON DUPLICATE KEY UPDATE` | Ensure matching unique constraint |
| `BEGIN IMMEDIATE` | `START TRANSACTION` + `SELECT ... FOR UPDATE` | Row-level locking on wallets/orders/attempts |

## Recommended Indexes (Already Added in SQLite Where Applicable)
- `login_attempts (email, succeeded, attempted_at)`
- `notifications (user_id, is_read, created_at DESC)`
- `test_attempts (user_id, test_id, status)`
- `test_results (test_id, final_score DESC)`
- `test_results (user_id, created_at DESC)`
- `orders (status, created_at DESC)` and `(user_id, status)`
- `order_items (product_type, product_id)`
- `user_product_entitlements (user_id, product_type, product_id, status)`
- `course_enrollments (course_id, status)`
- `community_doubts (status, created_at DESC)`
- `live_battle_registrations (user_id, battle_id)`
- `flashcard_progress (user_id, next_review_date)`
- `rate_limit_buckets (reset_at)` (replace with Redis in multi-node production)

## Safe, Reversible Cutover Runbook
1. Provision MySQL 8.0+ (`utf8mb4`, `innodb_buffer_pool_size` sized to 60–70% RAM on dedicated DB host) and a separate staging database.
2. Apply additive schema migrations (`deliverables/` SQL references + Phase 5–7 tables for `current_affairs`, `community_doubts`, `flashcard_*`, `live_battles`, `instructor_payout*`, `email_logs`, `rate_limit_buckets`).
3. Run an offline copy script reading SQLite in read-only mode (`?mode=ro`) and batch-inserting into MySQL inside chunked transactions (1,000 rows/batch).
4. Verify exact row counts and financial ledger checksums (`SUM(orders.final_paise)`, `SUM(wallets.balance_paise)`, `COUNT(test_results)`).
5. Point staging app to MySQL; run full automated test suite + load test harness (`scripts/load-test.mjs`).
6. Keep SQLite backup snapshot intact for 30 days post-cutover for rapid rollback if needed.

## Existing MySQL Reference Assets in Repo
- `deliverables/taiyaridesk-laravel-phase1/` — Phase 1 RBAC, users, academic taxonomy, CMS
- `deliverables/taiyaridesk-laravel-phase2/` — Phase 2 Question bank, CBT engine, results, leaderboards
- `deliverables/taiyaridesk-laravel-phase3/` — Phase 3 LMS courses, lessons, private PDF vault, certificates
- `deliverables/taiyaridesk-laravel-phase4/` — Phase 4 Razorpay integer-paise orders, webhooks, GST, wallets, refunds
