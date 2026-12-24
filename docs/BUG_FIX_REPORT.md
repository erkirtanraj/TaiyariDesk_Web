# TaiyariDesk Bug Fix Report

**Audit Date:** 2026-12-24

All fixes below were applied surgically without removing or breaking existing functionality.

| Bug ID | Summary | Classification | Status | Files Modified |
|---|---|---|---|---|
| BUG-01 | Client IP helper parsed raw `X-Forwarded-For` instead of proxy-verified `req.ip`, enabling rate-limit bypass. | Confirmed vulnerability | Fixed and verified | `server/security.ts`, `server/routes.ts` |
| BUG-02 | Auth endpoints used synchronous `scryptSync`, blocking the Node.js event loop under concurrent logins/registrations. | Confirmed bug | Fixed and verified | `server/security.ts`, `server/routes.ts` |
| BUG-03 | Login flow logged failed attempts without enforcing per-account lockout/backoff. | Confirmed vulnerability | Fixed and verified | `server/routes.ts` |
| BUG-04 | Unbounded in-memory rate-limit maps risked memory growth and reset on restart. | Confirmed vulnerability | Fixed and verified | `server/security.ts`, `server/db.ts`, `server/routes.ts`, `server/phase2Routes.ts`, `server/phase5Routes.ts`, `server/phase6Routes.ts`, `server/phase7Routes.ts` |
| BUG-05 | SQLite write transactions used deferred `BEGIN` instead of `BEGIN IMMEDIATE`, increasing lock-upgrade `SQLITE_BUSY` risk under concurrency. | Confirmed bug | Fixed and verified | `server/routes.ts`, `server/phase2Routes.ts` |
| BUG-06 | Missing `PRAGMA busy_timeout = 5000` and `PRAGMA synchronous = NORMAL` on SQLite connection. | Confirmed bug | Fixed and verified | `server/db.ts` |
| BUG-07 | Non-owner students could inject flashcards into shared public decks (`is_public = 1`). | Confirmed vulnerability | Fixed and verified | `server/phase6Routes.ts` |
| BUG-08 | AI-extracted MCQs defaulted to `'approved'` status instead of `'review'`. | Confirmed bug | Fixed and verified | `server/phase7Routes.ts` |
| BUG-09 | Arena leaderboard executed ~5–6 SQL queries per student (N+1 pattern). | Confirmed bug | Fixed and verified | `server/phase7Routes.ts` |
| BUG-10 | Gemini API calls lacked timeouts and forwarded raw upstream error strings. | Confirmed bug | Fixed and verified | `server/geminiService.ts` |
| BUG-11 | Wallet debit lacked atomic SQL balance predicate (`AND balance_paise >= ?`). | Potential risk | Fixed and verified | `server/phase4Routes.ts` |
| BUG-12 | Upload path confinement omitted trailing `path.sep` check. | Potential risk | Fixed and verified | `server/phase5Routes.ts` |
| BUG-13 | `sanitizeUrl()` allowed protocol-relative URLs (`//...`). | Confirmed vulnerability | Fixed and verified | `server/security.ts` |
| BUG-14 | Missing React `ErrorBoundary` caused unhandled render exceptions to blank the screen. | Confirmed bug | Fixed and verified | `src/components/ErrorBoundary.tsx`, `src/main.tsx` |
| BUG-15 | Express lacked CSP, HSTS, strict CORS allowlist, route-scoped JSON limits, JSON 404 for unknown `/api/*` routes, static cache headers, and safe error middleware. | Confirmed vulnerability | Fixed and verified | `server.ts` |
| BUG-16 | `.gitignore` did not exclude runtime SQLite files, uploaded images, or private PDF storage. | Potential risk | Fixed and verified | `.gitignore` |
