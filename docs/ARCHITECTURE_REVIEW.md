# TaiyariDesk Architecture Review

**Audit Date:** 2026-12-24  
**Current Stack:** React 19 + TypeScript + Vite 8 + Express 4 + `node:sqlite` (WAL mode)  
**Production Target:** cPanel hosting, MySQL 8.0+, 500,000 registered students

## Coexisting Codebases Found
The repository contains two distinct implementations:
1. **Active Running Application (`server/`, `server.ts`, `src/`):** Full-stack bilingual TypeScript/Express 4 + SQLite platform with all 7 phases implemented and covered by automated tests (CBT engine, LMS/PDF vault, Razorpay payments/GST/wallets/referrals, Current Affairs + AI quiz, Doubt forum, SM-2 Flashcards, Exam Arena, Rank Predictor, Leaderboards, Instructor Payouts, SMTP mailer).
2. **Laravel Phase Foundations (`deliverables/taiyaridesk-laravel-phase1` through `phase4`):** Additive PHP/Laravel SQL schemas and reference service classes prepared for cPanel deployment.

> **Important:** Per audit policy, neither Express→Laravel nor SQLite→MySQL was rewritten without explicit owner approval.

## Production Database & Backend Strategy Comparison

| Criterion | Strategy A: Express 4 + MySQL 8.0+ (`mysql2` pool) | Strategy B: Laravel + MySQL 8.0+ (cPanel Native) |
|---|---|---|
| Feature Parity | **100% immediate parity** with Phases 1–7, tests, and React SPA | Requires porting Phases 5–7 (Arena, Flashcards, Doubts, AI extraction, Payouts, SMTP) |
| cPanel Compatibility | Requires Node.js App Selector (Passenger) & persistent worker | Native PHP 8.2/8.3 hosting on standard cPanel with built-in cron/queues |
| Migration Effort & Risk | Low–medium: introduce repository/DB adapter replacing `DatabaseSync` with pooled `mysql2/promise` | High: multi-week rewrite of business logic, CBT engine, and tests |
| Concurrency to 500K Users | Strong with MySQL 8 + Redis cache/rate-limiter + CDN + PM2/container scaling | Strong with MySQL 8 + Redis cache/queues + PHP-FPM + Horizon/cron |
| Recommendation | **Recommended near-term path** to preserve 100% feature parity & velocity while migrating persistence off SQLite | Viable **long-term option only** if cPanel PHP-only constraints forbid Node.js hosting |

## Target Scaling Architecture (500,000 Registered Students)
```text
Browser / Mobile PWA
   │
   ▼
CDN / Cloudflare (Static assets, TLS, WAF, DDoS shield)
   │
   ▼
Nginx / Passenger Reverse Proxy (HTTPS, HSTS, gzip/brotli, raw body preserved)
   │
   ├──► Node.js App Servers (Stateless, async scrypt, bounded JSON limits)
   │         ├──► MySQL 8.0+ Primary (InnoDB, utf8mb4, connection pool, transactions)
   │         ├──► MySQL 8.0+ Read Replica (Catalog, Leaderboards, Analytics)
   │         ├──► Redis (Sessions, Rate Limits, Cached Leaderboards & Bootstrap)
   │         └──► Background Queue (SMTP delivery, PDF/invoice jobs, Rank recalc)
   └──► Private Object Storage / Vault (Paid PDFs, signed short-lived downloads)
```

## Key Architectural Gaps Remaining (Not Implemented Yet)
- **Database engine switch (SQLite → MySQL 8.0+):** Requires owner decision (Strategy A vs Strategy B) and staging validation.
- **Distributed cache & rate limiter (Redis):** Currently SQLite-persistent (`rate_limit_buckets`), suitable for single-instance deployment only.
- **Async job queue:** SMTP emails currently use fire-and-forget sockets; high-volume campaigns should move to a persistent queue worker.
- **Session cookies:** Currently in-memory Bearer tokens (`src/lib/api.ts`); consider HttpOnly/Secure/SameSite cookies backed by Redis sessions for multi-tab persistence without JS token access.
