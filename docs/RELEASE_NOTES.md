# TaiyariDesk Release Notes — Security Hardening & Performance Pass

**Release Date:** 2026-12-24  
**Scope:** Audit, security hardening, bug fixes, query optimization, CI workflow, load test harness, and operational documentation.

## Highlights
- **Authentication & Throttling:** Replaced raw `X-Forwarded-For` parsing with proxy-safe `req.ip`, switched password hashing/verification on all auth endpoints to non-blocking async `scrypt`, added per-account brute-force throttling (8 failures / 15 min → `429` + `Retry-After`), and introduced SQLite-backed persistent rate limiting (`rate_limit_buckets`).
- **Access Control & Content Integrity:** Blocked non-owner students from injecting cards into shared public flashcard decks; defaulted AI-extracted MCQs to `'review'` instead of auto-publishing; tightened upload path confinement (`+ path.sep`) and URL validation (blocking `//` protocol-relative URLs).
- **Payments & Concurrency:** Added atomic SQL balance predicate on wallet debits, persistent rate limiting on Razorpay webhooks, `PRAGMA busy_timeout = 5000` + `synchronous = NORMAL`, and `BEGIN IMMEDIATE` across write transactions.
- **API & AI Resilience:** Added CSP, HSTS (production HTTPS), `Permissions-Policy`, strict CORS allowlist, route-scoped JSON limits (`2mb` default / `18mb` uploads), clean JSON 404 for unknown `/api/*` routes, static asset cache headers, safe global error handler, 30s Gemini timeouts with sanitized errors, and a React `ErrorBoundary`.
- **Performance:** Eliminated the N+1 query loop in `/api/public/arena/leaderboard` (reduced to constant bulk `GROUP BY` queries) and added 13 composite hot-path indexes.
- **DevOps & Quality:** Added `.github/workflows/ci.yml`, `scripts/load-test.mjs`, `server/securityAudit.test.ts`, hardened `.gitignore`, and authored all 10 audit/operations guides in `docs/`.

## Git Workflow Note (Action Required by Repository Owner)
This workspace does not have a `.git` repository or GitHub remote configured. No branch, commit, or PR was pushed automatically. After syncing/exporting to `https://github.com/erkirtanraj/TaiyariDesk_Web`, run:

```bash
git checkout -b feature/production-security-hardening
git add -A
git commit -m "chore(security): harden auth, rate limits, headers, AI review, wallet atomicity, and arena queries"
git push -u origin feature/production-security-hardening
gh pr create --base main --head feature/production-security-hardening --title "Security Hardening, Bug Fixes & Performance Optimization"
```
