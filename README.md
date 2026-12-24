# TaiyariDesk — Learn • Prepare • Succeed

Bilingual (English & Hindi) Competitive Examination Preparation Platform covering SSC, Railway RRB, CTET/JTET, JSSC/JPSC, Banking, and Police examinations.

## Implemented Phases
- **Phase 1 (Foundation & RBAC)**: Bilingual portal, 7-role RBAC with granular permissions, dynamic Exam Taxonomy (Categories → Exams → Subjects → Topics), CMS pages, Student Portal, Admin Dashboard, and Security Audit Logs.
- **Phase 2 (CBT Examination & Test Series Engine)**: 7-type Question Bank, CSV Bulk Import, real Computer-Based Test (CBT) interface with server-authoritative timers, negative marking, bilingual solutions, Chart.js analytics, and All-India Leaderboards.
- **Phase 3 (LMS & Online Coaching)**: 5-level Course Hierarchy (Course → Subject → Module → Chapter → Lesson), YouTube/Video player, Private PDF Vault outside public root, Graded Assignments, Live Class schedule, Completion Certificates with public serial verification, and strict Instructor course isolation.
- **Phase 4 (Razorpay Payment Gateway, Subscriptions & Revenue Management)**:
  - Razorpay Standard Checkout (with server-signed Test-Mode Simulator when env keys are unset in `test` mode; strictly disabled in `live` mode), timing-safe HMAC-SHA256 payment & raw-body webhook verification, and duplicate event idempotency.
  - Unified Shopping Cart (Courses, Paid Test Series, Individual Paid Tests, Protected PDFs, Bundles, and Prepaid Exam Passes with manual renewal).
  - Integer-paise financial engine, dynamic Coupons (`TAIYARI15`, `FIRST100`, `PDF50`), GST-ready PDF Invoices (defaulting to `0%` / disabled until admin enables), Referral rewards after first verified paid order ≥ ₹199, optional disabled-by-default Student Wallet ledger, Refund workflows with automatic entitlement revocation, and Admin Revenue & Reconciliation Console with CSV export.

- **Master LMS Upgrade**: Centralized Subject codes/directory, Course Preview modal (`youtube-nocookie.com`, audio/video speed, sample PDF preview), 10 lesson types with drip release & drag-and-drop ordering, capacity & scheduled publishing, reviews, bookmarks, Q&A, announcements, Course+TestSeries Combo Bundles (`course_bundle`), multi-facet Test Series catalog/detail, clean SEO URLs, JSON-LD, and `/sitemap.xml`.

## Production Laravel 11 + MySQL 8.0 + cPanel Deliverables
- `deliverables/taiyaridesk-laravel-phase1/` — Phase 1 MySQL schema, cPanel `public_html` adapters, and deployment guide.
- `deliverables/taiyaridesk-laravel-phase2/` — Phase 2 additive MySQL schema, `ExamScoringService`, and load-test report.
- `deliverables/taiyaridesk-laravel-phase3/` — Phase 3 additive LMS schema, private storage vault & certificate services.
- `deliverables/taiyaridesk-laravel-phase4/` — Phase 4 additive MySQL schema (`database_phase4.sql`), Laravel migration, `RazorpayService`, `OrderSettlementService`, `RazorpayWebhookController`, and `PHASE4_CPANEL_DEPLOYMENT_AND_RECONCILIATION_GUIDE.md`.

## Local Development & Verification
- Start server: `npm run dev` (Express + Vite + SQLite WAL on port 3000)
- Run all automated unit & end-to-end API tests:
  ```bash
  npx --yes tsx --test server/*.test.ts src/lib/i18n.test.ts
  ```

## Phase 7 — Performance & Scalability Readiness
- SQLite single-process performance tuning and hot-path composite indexes: `server/db.ts`.
- Bounded configuration regression tests: `server/db.performance.test.ts`.
- Staging-only k6 public API profile: `load-tests/public-read-smoke.js`.
- Architecture, 500k registration capacity boundary, staged load testing and MySQL migration checklist: `docs/SCALABILITY_500K.md`.
- **Capacity status:** 500k registered students is a target, not a certified capacity. The root Express application still uses SQLite; a production MySQL adapter, shared cache/queue and measured load tests remain prerequisites.

## Phase 8 — MySQL Migration & Production Infrastructure
- **Phase 8A baseline:** `docs/MYSQL_MIGRATION_PHASE8.md` records the verified SQLite runtime boundary, MySQL 8/InnoDB target contract, compatibility hazards, and gated migration plan.
- **Phase 8A:** architecture baseline merged; see `docs/MYSQL_MIGRATION_PHASE8.md`.
- **Phase 8B:** async database contracts and a bounded MySQL 8 pool/transaction foundation added under `server/database/`.
- **Phase 8C:** schema-only migration for 116 Phase 1–7 tables, 1,095 columns and 67 indexes, migration history, column-level parity verifier and `npm run db:migrate:mysql` command. See `docs/MYSQL_MIGRATION_PHASE8.md`.
- **Phase 8D1:** async SQLite adapter, serialized transaction support, explicit dialect factory and adapter regression tests added; CI now runs database adapter/migration tests too.
- **Phase 8D2:** bearer-session resolution, RBAC hydration/middleware, permission-denial audit writes and logout converted to async SQLite adapter calls. This batch avoids transactions while legacy synchronous routes share the connection.
- **Current status:** Phase 8D route/service conversion is still outstanding. Express production routes continue using synchronous SQLite `getDb()`. Do not set `DB_DIALECT=mysql` or run schema migrations against production. MySQL integration tests, cutover and 500k capacity certification remain outstanding.
