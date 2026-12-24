# TaiyariDesk Performance Optimization Report

**Audit Date:** 2026-12-24

## Completed & Verified Optimizations
1. **Eliminated Arena Leaderboard N+1 Query Loop (`server/phase7Routes.ts`):**
   - *Before:* Ran ~5–6 SQL queries per student row (up to ~1,500 queries per request for 250 students).
   - *After:* Replaced with 6 bulk `GROUP BY` SQL queries + in-memory `Map` joins (constant query count regardless of student slice).
2. **Non-Blocking Password Hashing (`server/security.ts`, `server/routes.ts`):**
   - *Before:* Synchronous `crypto.scryptSync` stalled the Node.js event loop on every login, signup, setup, reset, and password change.
   - *After:* Migrated auth routes to async `crypto.scrypt` (`hashPasswordAsync` / `verifyPasswordAsync`).
3. **SQLite Concurrency Tuning (`server/db.ts`):**
   - Enabled `PRAGMA busy_timeout = 5000;` and `PRAGMA synchronous = NORMAL;` alongside `WAL` mode.
   - Switched deferred `BEGIN` write transactions to `BEGIN IMMEDIATE` in `server/routes.ts` and `server/phase2Routes.ts`.
4. **Hot-Path Composite Database Indexes (`server/db.ts`):**
   - Added 13 composite indexes covering `login_attempts`, `notifications`, `test_attempts`, `test_results`, `orders`, `order_items`, `user_product_entitlements`, `course_enrollments`, `community_doubts`, `live_battle_registrations`, `flashcard_progress`, and `rate_limit_buckets`.
5. **Static Asset Caching & Request Limits (`server.ts`):**
   - Production hashed `/assets/*` served with `Cache-Control: public, max-age=31536000, immutable`.
   - `index.html` served with `Cache-Control: no-cache` so deployments propagate immediately.
   - Standard API routes capped at `2mb` JSON payload (18mb restricted to upload/AI extraction endpoints).
6. **Frontend Resilience (`src/components/ErrorBoundary.tsx`, `src/main.tsx`):**
   - Added React `ErrorBoundary` to recover gracefully from unexpected render errors without blank screens.

## Next-Stage Recommendations for 500,000 Users (Not Yet Implemented)
- **Materialized Leaderboard Table / Redis Sorted Sets:** Update XP/rank incrementally on test submission and cache top-100 All-India/State boards (60s TTL).
- **HTTP Compression (Gzip/Brotli):** Terminate behind Nginx/Cloudflare with Brotli/Gzip enabled for JSON and bundle payloads.
- **Public Bootstrap Caching:** Cache `/api/public/bootstrap` and `/api/public/exams` in Redis/CDN for 30–120s (currently computes several `COUNT(*)` subqueries per hit).
- **Cursor Pagination:** Replace `OFFSET` pagination on large tables (`users`, `audit_logs`, `orders`, `test_results`) with keyset/cursor pagination.
- **Bundle Code Splitting:** Lazy-load Admin Console, Instructor Portal, CBT Exam Player, and Chart.js views using `React.lazy` + `Suspense`.
- **Background Queue:** Offload SMTP delivery, invoice PDF generation, and rank recomputations to a worker queue.
