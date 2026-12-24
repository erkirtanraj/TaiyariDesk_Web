# Phase 8A — MySQL Migration Architecture Baseline

## Status and scope

This document records the first implementation gate for Phase 8. It is an architecture and compatibility baseline, **not a completed MySQL migration**. The application continues to use SQLite by default. No production database, credentials, records, or deployment settings are changed by this phase.

## Verified current-state findings

The repository's root runtime is an Express + TypeScript application:

- `server.ts` imports and calls `getDb()` during startup, then mounts the Phase 1–7 routers.
- `server/db.ts` imports Node's synchronous `DatabaseSync` from `node:sqlite`.
- `getDb()` opens a single process-local SQLite connection, configures WAL/PRAGMA settings, and runs the base schema plus Phase 2–7 schema initialization and seed functions.
- The schema initializers in `server/phase2Db.ts` through `server/phase7Db.ts` are typed against `DatabaseSync`.
- SQL is embedded in application schema initializer functions. The base schema and later phase schemas use SQLite constructs including `INTEGER PRIMARY KEY AUTOINCREMENT` and `datetime('now')`.
- Phase 7's runtime indexes and rate-limit store are also created and queried directly through the SQLite connection.
- The package manifest currently has no MySQL driver dependency and the root CI workflow does not start a MySQL service.
- The repository also contains separate Laravel/MySQL deliverables. Those deliverables are not the runtime database layer used by the root Express application and must not be treated as proof of parity.

## Critical compatibility finding

The existing application is built around a synchronous SQLite API (`db.exec`, `db.prepare(...).get/all/run`, SQLite result metadata and `DatabaseSync` transaction semantics). A production MySQL driver such as `mysql2/promise` is asynchronous and has different connection, result, generated-ID, placeholder, upsert, DDL and transaction behaviour.

Consequently, swapping the connection implementation or changing an environment variable is not a safe migration. A complete migration requires an explicit asynchronous repository boundary and conversion of every call site, or a separately maintained compatibility layer whose concurrency and transaction behaviour is proven. A synchronous MySQL shim is not an acceptable shortcut.

## Target production database contract

- MySQL 8.0+ with InnoDB for all transactional application tables.
- `utf8mb4` and an explicitly selected collation; do not depend on server defaults.
- Strict SQL mode enabled; UTC connection/session timezone.
- Foreign keys and unique constraints retained for ownership, idempotency, financial and CBT invariants.
- Parameterized queries only; no string interpolation for user-controlled values.
- A bounded connection pool with explicit acquire/connect/query timeouts and graceful shutdown.
- Short transactions; never hold a database transaction open across a payment-provider, email, AI, object-storage or other network call.
- Database health/readiness checks must distinguish liveness from database readiness.
- Secrets supplied only through deployment environment/secret management; never committed.

## Required implementation sequence

### 8A — Architecture and compatibility baseline (this document)

- Record the current runtime boundary and migration hazards.
- Preserve SQLite as the default local/test adapter.
- Define the target MySQL contract and staged acceptance gates.
- Do not claim MySQL runtime support yet.

### 8B — Async database boundary and connection lifecycle

- [x] Add typed async query, mutation, transaction, health-check and shutdown contracts in `server/database/types.ts`.
- [x] Add explicit dialect parsing (`DB_DIALECT=sqlite|mysql`), defaulting to SQLite and rejecting unknown values.
- [x] Add a MySQL 8 connection pool foundation using `mysql2/promise`, bounded pool/queue/timeouts, utf8mb4, UTC and parameterized execution.
- [x] Pin transaction callbacks to one acquired connection; commit on success, rollback on failure and always release.
- [x] Require TLS when `NODE_ENV=production` and MySQL is selected/configured.
- [x] Add configuration and dialect regression tests.
- [ ] Add a real MySQL 8 CI service and integration tests in Phase 8E.
- [ ] Move existing route/service call sites behind this boundary in Phase 8D.

**Important boundary:** this is an adapter foundation only. `server.ts` and existing routes still use synchronous SQLite `getDb()`; setting `DB_DIALECT=mysql` does not switch the application runtime yet. Do not set it in production until Phase 8C/8D is complete.

### 8C — Schema migrations and data contract

- [x] Audited all seven SQLite schema initializers and captured 116 application tables, 1,095 columns and 67 declared/runtime indexes.
- [x] Added an ordered schema-only migration (`0001_phase1_to_phase7_schema`) with InnoDB, utf8mb4, explicit collation, generated IDs, timestamp defaults and MySQL-compatible text/index handling.
- [x] Added `schema_migrations` tracking and retry-safe DDL application. MySQL DDL is not falsely wrapped in a transaction because MySQL implicitly commits DDL.
- [x] Added `information_schema` table/column/index parity verification and dependency-ordered table creation.
- [x] Added fake-adapter tests for coverage, dialect cleanup, idempotent application and parity reporting.
- [x] Added explicit operator command: `npm run db:migrate:mysql`.
- [ ] Run the migration and full application suite against a real MySQL 8 instance in Phase 8E.
- [ ] Verify column types, constraints, generated-ID semantics and application query compatibility while converting call sites in Phase 8D.

**Important boundary:** Phase 8C provides schema DDL and a migration command, not an application cutover. Run it only against a dedicated empty/staging MySQL database until Phase 8D/8E has verified the full application. Do not run it against production yet.

### 8D — Application query and transaction conversion

**8D1 foundation (in progress)**
- [x] Add an async SQLite adapter implementing the same `AsyncDatabase` contract as MySQL.
- [x] Serialize SQLite operations with a FIFO mutex so unrelated requests cannot interleave with an active async transaction.
- [x] Add `BEGIN IMMEDIATE` / commit / rollback behavior and safe mutation-result mapping.
- [x] Add an explicit dialect factory; reject missing SQLite connections and invalid/misconfigured MySQL settings rather than silently falling back.
- [x] Add adapter tests for parameterized reads/writes, commit, rollback, concurrent query serialization, date/boolean binding and dialect selection.
- [x] Expand CI discovery to execute `server/database/*.test.ts` (these adapter/migration tests were not included by the previous test glob).
- [ ] Convert production call sites in controlled batches; the Express runtime remains on its existing SQLite path until every call site is converted.

**8D2 auth/session read path (in progress)**
- [x] Add a shared async SQLite runtime adapter over the initialized connection; it refreshes automatically if the admin switches SQLite database paths.
- [x] Convert bearer-session lookup, expiry cleanup, user/role/permission hydration, authentication middleware and permission-denial audit writes to async database calls.
- [x] Convert logout session deletion and logout audit logging to the async adapter.
- [x] Keep this batch transaction-free because legacy synchronous call sites still share the SQLite connection; do not use async adapter transactions until those call sites are migrated.
- [ ] Convert login, registration, admin bootstrap, verification, password reset/change and account deletion flows with transaction-aware repository methods.

**8D3+ route/service conversion (remaining)**
- Inventory and convert every direct `DatabaseSync` import and every `getDb()` consumer.
- Convert auth/session, rate limiting, audit logging, route modules, engines, payment/payout flows, CBT autosave/finalization, entitlements and leaderboard queries.
- Replace SQLite-only SQL (`INSERT OR IGNORE`, `datetime()`, `MAX()`, `RANDOM()`, `PRAGMA`, `lastInsertRowid`) with explicit dialect-safe repository operations or carefully tested SQL variants.
- Preserve atomicity and idempotency for payment settlement, webhook processing, test submission, answer autosave and payout processing.
- Use explicit row mapping and typed result contracts; do not leak driver-specific row shapes into business logic.

**Runtime gate:** `DB_DIALECT=mysql` is not an application runtime switch yet. Do not deploy or enable it until all production call sites and MySQL integration tests are complete.

### 8E — MySQL integration and operational readiness

- Run CI against both SQLite and a pinned MySQL 8 service/container.
- Exercise all tests and API flows against MySQL, including concurrency and rollback tests.
- Validate query plans with `EXPLAIN ANALYZE` on representative synthetic data.
- Test backup restore, point-in-time recovery, migration rehearsal, monitoring and alerting.
- Publish measured concurrency/latency results before making any capacity claim.

### 8F — Controlled data migration and cutover (separate approval required)

- Take and verify a consistent source backup.
- Migrate an anonymized production-sized snapshot first.
- Reconcile per-table row counts, foreign keys, users, attempts/results, order totals, refunds, payouts, coupons and entitlements.
- Run read-only shadow comparison; do not dual-write without a separately designed consistency protocol.
- Prepare a timed cutover, rollback decision point and post-cutover reconciliation.
- Production migration and deployment require explicit owner approval and are outside this PR.

## SQLite-to-MySQL conversion checklist

The code audit and migration implementation must explicitly address:

| SQLite behaviour / pattern | Required MySQL treatment |
|---|---|
| `INTEGER PRIMARY KEY AUTOINCREMENT` | `BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY` where IDs may grow; preserve FK type/sign |
| `datetime('now')` | Explicit UTC timestamp strategy; use `CURRENT_TIMESTAMP` with compatible column types |
| `PRAGMA` and `PRAGMA table_info` | Remove from application abstraction; use migrations/information_schema |
| `INSERT OR IGNORE` | Use deliberate `INSERT ... ON DUPLICATE KEY` or conflict-aware handling; never hide unrelated constraint failures |
| `ON CONFLICT ... excluded` | Translate to MySQL upsert syntax and verify affected-row semantics |
| `? ` placeholders | Driver parameter binding with consistent positional or named placeholders |
| `lastInsertRowid` / SQLite run metadata | Use MySQL insert result metadata on the same connection; validate safe integer range |
| `BEGIN IMMEDIATE` | Explicit transaction/locking strategy using InnoDB row locks and suitable isolation |
| SQLite booleans stored as integers | Consistent `TINYINT(1)` mapping and explicit application conversion |
| JSON stored in TEXT | Choose native JSON or text intentionally; validate compatibility and indexing needs |
| SQLite permissive grouping/collation | Strict SQL mode and explicit collation; fix non-portable grouping and comparison assumptions |

This table is a migration checklist, not a claim that every occurrence has already been converted.

## Security and operational guardrails

- Never commit production credentials, connection strings, database dumps, or student/payment personal data.
- Do not expose database hostnames, SQL errors, credentials or stack traces in API responses.
- Use a least-privilege database account; schema migration credentials must be separate from the runtime account.
- Require TLS for remote database connections and verify certificates.
- Keep public uploads and private course/assignment files outside the database; use private object storage or protected filesystem storage with authorization checks.
- Use encrypted backups, retention controls and restore drills.
- Do not run load tests against production or use real payment flows in test environments.

## Completion criteria

Phase 8 is complete only when:

1. No production route/service depends directly on `DatabaseSync` or SQLite-only SQL.
2. All Phase 1–7 tables and constraints have versioned MySQL migrations.
3. The full automated test suite and critical concurrency tests pass against MySQL 8.
4. Payment, CBT, entitlement, payout and rate-limit invariants are verified under concurrent requests.
5. Backup/restore and migration rehearsal are documented and tested.
6. Staging load tests report p50/p95/p99 latency, throughput, errors, pool saturation and database resource usage.
7. The owner approves the production migration and deployment plan separately.

Until those gates are met, the supported root runtime remains SQLite and the 500,000-student target is not a certified capacity claim.
