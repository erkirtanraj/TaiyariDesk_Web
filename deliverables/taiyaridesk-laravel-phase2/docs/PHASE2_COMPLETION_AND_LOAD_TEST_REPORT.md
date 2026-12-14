# TaiyariDesk — Phase 2 Completion & Shared Hosting Load Capacity Report

## 1. Phase 2 Architecture Summary
Phase 2 extends the Phase 1 foundation (Users, 7-Role RBAC, Academics Taxonomy, CMS, Audit Trail) without breaking any existing schema or API contracts:

- **Question Bank Management**: Supports all 7 competitive exam question types (`single_mcq`, `multi_mcq`, `true_false`, `numerical`, `assertion_reason`, `match`, `passage`), bilingual EN/HI text & explanations, SHA-256 duplicate content hashing, approval workflow (`draft -> review -> approved / rejected / archived`), and immutable `question_versions` snapshots.
- **Bulk CSV Import & Export**: RFC-4180 streaming-safe parser, downloadable CSV template, row-by-row pre-import preview with duplicate detection and row-numbered error reporting, transactional commit with rollback on failure, batch history audit, and filtered CSV export.
- **Test Series & CBT Configuration**: Unlimited Test Series and Tests (Full Mock, Sectional, Topic, PYQ, Live) with section ordering, duration, passing marks, negative marking, question/option randomization, attempt limits, scheduled windows, and publish validation preventing empty/unapproved tests.
- **Zero-Ad CBT Examination Room**: Distraction-free interface with server-synced countdown timer (`server_deadline_at`), instant bilingual EN/HI switching mid-exam, incremental answer auto-save (`PUT /api/cbt/attempts/:id/answer`), page-refresh state recovery, 5-state accessible Question Navigation Palette, and submission confirmation modal.
- **Authoritative Scoring, Solutions & Leaderboard**: All scoring executes exclusively on the server inside a database transaction with idempotent duplicate-submit locking, tie-breaking All-India ranks (`final_score DESC, accuracy DESC, time_taken_seconds ASC`), percentile calculation, masked privacy display names, Preliminary vs Final indicators, and Chart.js student analytics.

## 2. Security Controls Verified
1. **Zero Answer Leakage**: `GET /api/cbt/attempts/:attemptId` explicitly excludes `correct_answer`, `explanation_en`, and `explanation_hi` from the SQL projection.
2. **Server-Authoritative Timer**: Every save and submit checks `server_deadline_at` on the server clock; expired attempts are automatically transitioned to `auto_submitted` and reject further writes with `409 Conflict`.
3. **Attempt Ownership & RBAC**: Every CBT route validates `attempt.user_id === req.user.id`; Admin Question Bank / Bulk Import / Test Management routes enforce `questions.manage` and `tests.manage` permissions server-side.
4. **Idempotent Submission**: Concurrent double-clicks on Submit execute inside an atomic transaction checking `test_results(attempt_id)` uniqueness so duplicate results or double leaderboard entries cannot be created.

## 3. Shared Hosting Capacity & Load Test Analysis (100k Registered Users)
- **Registered vs Concurrent Distinction**: 100,000 registered students typically produce 150–600 peak concurrent CBT takers during scheduled live mock tests on standard cPanel shared hosting (2–4 vCPU, 2–4 GB RAM, MySQL 8.0 InnoDB).
- **Query Optimization**:
  - Auto-save executes a single indexed `INSERT ... ON DUPLICATE KEY UPDATE` on `(attempt_id, question_id)` (~1–2 ms).
  - Leaderboard queries read pre-computed rows from `leaderboard_entries` indexed on `(test_id, rank_position)` rather than aggregating `test_attempt_answers` at request time.
  - CSV bulk import chunks inserts inside bounded transactions to avoid PHP `memory_limit` exhaustion.
- **Cron Auto-Submission (cPanel)**: Run `* * * * * php /home/USER/taiyaridesk/artisan cbt:auto-submit-expired >> /dev/null 2>&1` every minute to finalize abandoned expired attempts cleanly.
