# TaiyariDesk Security Audit

**Audit Date:** 2026-12-24  
**Scope:** Full-stack Express 4 + TypeScript + SQLite + React 19 application (`server/`, `server.ts`, `src/`, `.gitignore`)  
**Production Target:** `https://taiyaridesk.in` (cPanel + MySQL 8.0+, target scale 500,000 registered students)  
**Dependency Audit:** `bun audit` checked 263 packages — **0 vulnerabilities found**

> **Repository Status Disclosure:** The current workspace does not contain a `.git` repository or remote credentials, so no branch (`feature/production-security-hardening`), commit SHA, or pull request URL was created from this session. Exact Git commands for pushing and opening a PR are provided in `docs/RELEASE_NOTES.md`.

## Findings Summary

| ID | Area | Finding | Classification | Status | Location |
|---|---|---|---|---|---|
| SEC-01 | Authentication / Throttling | `getClientIp()` blindly trusted the leftmost `X-Forwarded-For` header, allowing spoofed IPs to bypass login rate limits and skew audit logs. | Confirmed vulnerability | Fixed and verified | `server/routes.ts:52`, `server/security.ts` |
| SEC-02 | Availability / Rate Limiting | In-memory rate-limit `Map` instances had no eviction cap or persistence across restarts, risking unbounded memory growth under IP spray attacks. | Confirmed vulnerability | Fixed and verified | `server/security.ts`, `server/db.ts`, `server/routes.ts`, `server/phase2Routes.ts`, `server/phase5Routes.ts`, `server/phase6Routes.ts`, `server/phase7Routes.ts` |
| SEC-03 | Brute-Force Protection | `POST /api/auth/login` recorded failures in `login_attempts` but never enforced per-account throttling after repeated failures. | Confirmed vulnerability | Fixed and verified | `server/routes.ts` (`/auth/login`) |
| SEC-04 | Event-Loop DoS | Synchronous `crypto.scryptSync` on auth routes blocked the single Node.js event loop under concurrent sign-in/register load. | Confirmed bug | Fixed and verified | `server/security.ts`, `server/routes.ts` |
| SEC-05 | Access Control / Integrity | `POST /api/student/flashcards/decks/:id/cards` allowed any signed-in student to add cards into shared public flashcard decks. | Confirmed vulnerability | Fixed and verified | `server/phase6Routes.ts:520` |
| SEC-06 | URL Validation | `sanitizeUrl()` accepted protocol-relative URLs starting with `//` (e.g., `//evil.example/phish`). | Confirmed vulnerability | Fixed and verified | `server/security.ts:75` |
| SEC-07 | File Uploads | Upload path confinement used `startsWith(DIR)` without a trailing `path.sep` check. | Potential risk | Fixed and verified | `server/phase5Routes.ts:917,963` |
| SEC-08 | AI Content Governance | AI-extracted MCQs defaulted to `'approved'` (`approve_immediately !== false`) instead of entering human review. | Confirmed bug | Fixed and verified | `server/phase7Routes.ts:847` |
| SEC-09 | AI Service Resilience | Gemini API requests had no timeout guard and echoed raw upstream errors back to callers. | Confirmed bug | Fixed and verified | `server/geminiService.ts` |
| SEC-10 | Payment / Wallet Atomicity | `postWalletLedgerEntry()` checked wallet balance in JS before issuing an unconditional `UPDATE`. | Potential risk | Fixed and verified | `server/phase4Routes.ts:138` |
| SEC-11 | Payment Webhook Protection | `POST /api/webhooks/razorpay` lacked a rate limiter. | Potential risk | Fixed and verified | `server/phase4Routes.ts:1975` |
| SEC-12 | HTTP Security Headers & CORS | Missing CSP, HSTS, `Permissions-Policy`, `X-Powered-By` removal, strict CORS allowlist, route-scoped JSON limits, and safe global error handler. | Confirmed vulnerability | Fixed and verified | `server.ts` |
| SEC-13 | Source Control Hygiene | `.gitignore` did not exclude `data/*.db*`, `data/public-uploads/`, or `private_storage/`. | Potential risk | Fixed and verified | `.gitignore` |
| SEC-14 | SMTP STARTTLS Enforcement | On non-465 SMTP ports, if the remote server omits `STARTTLS`, credentials could be transmitted without transport encryption. | Improvement recommendation | Not implemented | `server/smtpService.ts:290` |
| SEC-15 | Account Registration Enumeration | `POST /api/auth/register` returns `409 Conflict` when an email already exists (standard UX trade-off). | Potential risk | Not implemented | `server/routes.ts:391` |
| SEC-16 | In-Memory Session Persistence | Frontend stores Bearer token exclusively in memory (`src/lib/api.ts`), preventing `localStorage` exposure but requiring re-login on full page reload. Recommended upgrade for MySQL/production: HttpOnly + Secure + SameSite cookies. | Improvement recommendation | Not implemented | `src/lib/api.ts:1` |
| SEC-17 | Redis-Backed Distributed Throttling | SQLite-backed persistent rate limiting protects single-instance deployments; multi-node horizontal scaling requires Redis. | Improvement recommendation | Not implemented | `server/db.ts` |

## Verified Controls Already in Place (No Regression)
- **Password hashing & secrets:** Salted `scrypt` hashes, SHA-256 hashed session/reset tokens, constant-time `timingSafeEqual` comparisons (`server/security.ts`).
- **RBAC:** Granular permission checks via `requirePermission(...)`, super-admin escalation guards on user creation/editing (`server/routes.ts:1598,1653,1670`), and write-only secret handling (`SECRET_SETTING_KEYS`).
- **CBT integrity:** Active attempts strictly omit `correct_answer` and explanations (`server/phase2Routes.ts:730`), server-authoritative deadline enforcement, idempotent finalization.
- **Private PDF vault:** Entitlement verification and traversal protection via `resolveSafeVaultPath` (`server/lmsEngine.ts:313`, `server/phase3Routes.ts:1669`).
- **Razorpay payments:** Integer-paise math, server-derived prices, raw-body HMAC-SHA256 webhook signature verification, test simulator strictly disabled in live mode or when real keys exist (`server/phase4Routes.ts:67`).
- **CSV export safety:** Spreadsheet formula-injection neutralization via `sanitizeCsvCell()` (`server/phase7Engine.ts`).
- **Upload magic-byte checks:** Rejects disguised executables and SVG scripts (`server/phase5Engine.ts`).
- **Frontend rendering safety:** Zero `dangerouslySetInnerHTML`, `innerHTML`, `eval`, or `localStorage` token usage in `src/`.
