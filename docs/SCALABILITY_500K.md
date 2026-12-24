# Phase 7 — Database Performance & 500k-Student Readiness

## Current architecture and honest capacity boundary

The current root application is an Express + TypeScript service backed by Node's synchronous node:sqlite API. It opens one SQLite database connection per process and uses WAL. This is suitable for local development, a single-instance pilot, and controlled low-write workloads. It is **not** a validated architecture for 500,000 registered students or thousands of concurrent CBT submissions.

A registration target is not a concurrency target. Capacity planning must separately define simultaneous authenticated users, concurrent active exam attempts, submission bursts, background jobs, read/write ratio, file bandwidth, and recovery objectives.

Do not run multiple application instances against a shared SQLite file on network storage. Do not place the SQLite database on NFS/shared hosting storage and expect horizontal write scaling.

## Changes in this phase

- Add bounded, environment-configurable SQLite connection settings for the existing single-process mode.
- Add composite indexes for common result lookups, battle registrations, study activity, doubt-answer aggregation, role lookup, and test question ordering.
- Add automated tests proving the runtime PRAGMA settings and environment bounds.
- Add a k6 smoke/load profile for the public battle and leaderboard read APIs.
- Document a staged production architecture and migration acceptance checklist.

## SQLite runtime settings

Defaults are conservative and configurable:

| Environment variable | Default | Allowed range |
|---|---:|---:|
| SQLITE_BUSY_TIMEOUT_MS | 10000 | 1000–60000 |
| SQLITE_CACHE_SIZE_KIB | 65536 | 8192–262144 |
| SQLITE_MMAP_SIZE_BYTES | 268435456 | 0–1073741824 |
| SQLITE_WAL_AUTOCHECKPOINT_PAGES | 2000 | 100–20000 |
| SQLITE_JOURNAL_SIZE_LIMIT_BYTES | 67108864 | 1048576–536870912 |

Values outside these ranges are clamped. These settings can improve local/single-instance behaviour; they do not turn SQLite into a horizontally scalable multi-writer database. Monitor WAL size, checkpoint latency, disk latency, and SQLITE_BUSY/locked errors.

## Recommended production architecture for the 500k registration goal

1. **Primary database:** MySQL 8.0+ or a managed MySQL-compatible service using InnoDB, strict SQL mode, UTC timestamps, utf8mb4, foreign keys, and online migration support.
2. **Application:** stateless Node/Express workers behind a reverse proxy/load balancer. Store sessions and rate-limit counters centrally; do not rely on process memory or a local SQLite file for shared state.
3. **Caching:** Redis for short-lived catalogue/cache data, distributed rate limits, idempotency coordination, and hot leaderboard snapshots. Cache invalidation must follow committed writes.
4. **CBT write path:** short transactions, unique idempotency keys, server-authoritative deadlines, batched writes where safe, and no external network calls inside database transactions.
5. **Read path:** composite indexes verified with EXPLAIN ANALYZE, bounded pagination, read replicas only for queries that tolerate replication lag, and precomputed leaderboard/analytics snapshots.
6. **Background work:** durable queue workers for email, PDF generation, exports, notifications, analytics aggregation, and media processing.
7. **Files/media:** private object storage with signed access, CDN for public assets, malware/content validation, and lifecycle policies. Do not store large blobs in relational rows.
8. **Operations:** automated encrypted backups, point-in-time recovery, tested restore drills, migration rollback plans, central logs/metrics/traces, alerting, and documented incident runbooks.

The current application code and the separate Laravel/MySQL deliverables are not yet a verified, unified production deployment. A database engine switch requires a complete adapter/repository migration and integration test run; changing only a connection string is unsafe.

## Load test

Install k6 on a staging machine and run:

    BASE_URL=https://staging.taiyaridesk.in TARGET_VUS=100 k6 run load-tests/public-read-smoke.js

Windows PowerShell:

    $env:BASE_URL = "https://staging.taiyaridesk.in"
    $env:TARGET_VUS = "100"
    k6 run load-tests/public-read-smoke.js

The script exercises the public arena list and leaderboard APIs with a ramp to the configured VU target. Default thresholds are less than 1% failed checks and p95 below 1.5 seconds. These are initial regression thresholds, not a 500k capacity certification. Run only against an authorized staging environment with production-like synthetic data; do not use a live payment or student database.

## Required staged acceptance tests

| Stage | Active virtual users | Purpose |
|---|---:|---|
| Smoke | 10 | Verify endpoint correctness and instrumentation |
| Baseline | 100 | Establish latency and error baseline |
| Scale | 500 | Identify CPU, DB and pool saturation |
| Stress | 1,000+ | Find saturation point and failure modes |
| Soak | 100–300 for 2–4 hours | Detect leaks, queue growth and checkpoint issues |

After read-only tests, add authenticated scenarios for login, test start, autosave, final submission, payment webhook retries, and simultaneous battle registration. Use synthetic users, unique attempts, deterministic payment-provider mocks, and test-only credentials.

Capture p50/p95/p99 latency, request rate, HTTP errors, Node CPU/memory/event-loop delay, DB connections/locks/slow queries, queue lag, cache hit ratio, disk IOPS, and backup/restore duration. Do not claim capacity based on VU count alone.

## MySQL migration acceptance checklist

- [ ] Inventory every SQL statement and SQLite-specific feature (INSERT OR IGNORE, AUTOINCREMENT, datetime(), PRAGMA, lastInsertRowid, JSON/text assumptions).
- [ ] Define canonical MySQL migrations for every Phase 1–7 table and index; verify schema parity.
- [ ] Introduce a typed repository/database adapter and remove direct DatabaseSync calls from route handlers.
- [ ] Convert and test transaction semantics, generated IDs, upserts, date/time handling, collations, and JSON columns.
- [ ] Migrate a production-sized anonymized snapshot and reconcile row counts, foreign keys, financial totals, and entitlements.
- [ ] Run dual-read or controlled shadow validation before cutover; avoid dual writes without an explicit consistency design.
- [ ] Test backup restore and point-in-time recovery before accepting real payments or exams.
- [ ] Perform staged load tests and publish measured capacity results before the 500k target is approved.

## Operational rule

No production database engine change, migration, schema mutation, or deployment is performed by this phase. Deploy only after a reviewed migration plan, verified backup, staging load test, and explicit production deployment approval.
