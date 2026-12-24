# TaiyariDesk API Security Guidelines

1. **Authentication & Sessions:**
   - Every non-public endpoint must enforce `requireAuth` or `requirePermission(...)`.
   - Passwords must be hashed with async salted `scrypt` (`hashPasswordAsync` / `verifyPasswordAsync`).
   - Session, email-verification, and password-reset tokens must be stored exclusively as SHA-256 hashes (`hashToken`).
2. **Client IP & Rate Limiting:**
   - Always read client IP via `getClientIp(req)` (`getSafeClientIp`), which uses Express's configured `trust proxy` (`req.ip`) — never manually parse raw `X-Forwarded-For` headers.
   - Use `createPersistentRateLimiter(sqliteRateLimitStore, ...)` for auth, contact, CBT saves, webhooks, doubts, and AI endpoints. Migrate the store adapter to Redis when deploying multiple Node.js instances.
3. **Authorization & Ownership (IDOR Prevention):**
   - Check resource ownership (`record.user_id === req.user.id`) or explicit staff/admin permissions before reading, updating, or deleting user-owned records (attempts, results, orders, invoices, flashcard decks, assignments).
   - Never allow non-`super_admin` callers to create, assign, or modify `super_admin` accounts or database paths.
4. **Database & Transactions:**
   - Use parameterized prepared statements everywhere — never concatenate user input into SQL strings.
   - Wrap multi-step state mutations in `BEGIN IMMEDIATE` / `COMMIT` / `ROLLBACK`.
   - Guard balance debits atomically inside SQL (`WHERE id = ? AND balance_paise >= ?`) and assert `changes === 1`.
5. **Payments & Webhooks:**
   - Store and calculate all currency in integer paise (`BIGINT`). Never trust client-supplied prices, discounts, totals, or payment statuses.
   - Verify Razorpay payment and webhook HMAC-SHA256 signatures against the exact raw request body (`req.rawBody`).
   - Keep test-mode checkout simulator strictly disabled when `mode === 'live'` or real gateway keys exist.
6. **Files, URLs & Exports:**
   - Validate uploads by binary magic bytes (never extension or MIME header alone) and enforce `path.resolve` + `target.startsWith(BASE_DIR + path.sep)` confinement.
   - Validate URLs with `sanitizeUrl()` (blocks `javascript:`, `data:`, and protocol-relative `//` URLs).
   - Sanitize all CSV exports using `sanitizeCsvCell()` to prevent spreadsheet formula injection.
7. **AI Endpoints:**
   - Keep API keys strictly server-side (`process.env.GEMINI_API_KEY`).
   - Wrap upstream AI calls in timeouts (`withAiTimeout`) and never echo raw SDK errors to clients.
   - Default AI-generated MCQs to `'review'` status so human reviewers approve before publishing.
8. **Headers, CORS & Error Handling:**
   - Keep `X-Powered-By` disabled, enforce CSP/HSTS/`Permissions-Policy`/`nosniff`, maintain a strict CORS origin allowlist (never `*`), and let the global error handler strip stack traces.
