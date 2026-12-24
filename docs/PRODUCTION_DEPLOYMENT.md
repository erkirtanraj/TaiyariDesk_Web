# TaiyariDesk Production Deployment Guide (cPanel / Node.js)

**Target URL:** `https://taiyaridesk.in`  
**Build Command:** `npm run build`  
**Start Command:** `npm start` (`node server.ts` on Node.js 22+, or `tsx server.ts` if using TypeScript runtime wrapper)

## Pre-Deployment Checklist
1. Confirm `npm run lint`, automated tests (`npx tsx --test server/*.test.ts src/lib/i18n.test.ts`), dependency audit, and `npm run build` pass cleanly in CI (`.github/workflows/ci.yml`).
2. Verify `.env` is configured on the server only (never committed to Git):
   - `NODE_ENV=production`
   - `PORT=3000` (or cPanel Passenger-assigned port)
   - `APP_URL=https://taiyaridesk.in`
   - `CORS_ORIGINS=https://taiyaridesk.in,https://www.taiyaridesk.in`
   - `DATABASE_PATH=/secure/path/outside/public_html/taiyaridesk.db` (or MySQL DSN once migrated)
   - `RAZORPAY_MODE=live`
   - `RAZORPAY_ENABLED=true`
   - `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` (real live keys)
   - `MAIL_HOST`, `MAIL_PORT`, `MAIL_USERNAME`, `MAIL_PASSWORD`, `MAIL_FROM_ADDRESS`
   - `GEMINI_API_KEY` (only if AI drafting/extraction features are enabled)
   - `ADMIN_BOOTSTRAP_EMAIL`, `ADMIN_BOOTSTRAP_PASSWORD` (rotate after first login)
3. Ensure HTTPS/TLS is enforced via cPanel AutoSSL / Cloudflare and forward `X-Forwarded-Proto: https` so HSTS (`Strict-Transport-Security`) activates automatically.
4. Ensure your reverse proxy (Apache/Nginx/Passenger) preserves the exact **raw request body** for `POST /api/webhooks/razorpay` so HMAC-SHA256 signature verification succeeds.
5. Keep `data/` and `private_storage/` **outside** `public_html` with restrictive permissions (`700` dirs, `600` DB/env files).

## Deployment Steps
1. Pull the approved release branch/tag (never push directly to `main`).
2. Run `npm ci --omit=dev` (or full install before build, then prune).
3. Run `npm run build` to generate `dist/`.
4. Restart the Node.js application via cPanel **Setup Node.js App** → **Restart**.
5. Smoke test health & headers:
   ```bash
   curl -i https://taiyaridesk.in/api/health
   ```
   Expected: HTTP `200`, `{"status":"ok","database":"connected",...}`, `X-Content-Type-Options: nosniff`, `Content-Security-Policy`, `Strict-Transport-Security`, and **no** `X-Powered-By` header.
6. Verify Razorpay checkout returns live mode (`simulatorAvailable: false`) and confirm webhook delivery returns HTTP `200`.
7. Test SMTP delivery from **Admin Console → Settings → System Config → Send Test Email**.
