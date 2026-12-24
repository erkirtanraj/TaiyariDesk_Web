# TaiyariDesk Rollback & Backup Runbook

## Automated Daily Backups
Schedule a cPanel Cron Job (daily at 02:00 IST) to back up the database and private vault off-webroot:

### SQLite (Current Stack)
Use SQLite's safe online backup command (never raw `cp` while writes are active in WAL mode):
```bash
sqlite3 /path/to/data/taiyaridesk.db ".backup '/path/to/backups/taiyaridesk-$(date +%F).db'"
tar -czf /path/to/backups/vault-$(date +%F).tar.gz /path/to/private_storage /path/to/data/public-uploads
find /path/to/backups -type f -mtime +30 -delete
```

### MySQL 8.0+ (Post-Migration Target)
```bash
mysqldump --single-transaction --routines --triggers -u "$DB_USER" -p"$DB_PASS" "$DB_NAME" | gzip > "/path/to/backups/taiyaridesk-$(date +%F).sql.gz"
```

## Periodic Restore Drill (Monthly)
1. Restore the latest backup into a **staging** path or database.
2. Verify row counts (`users`, `orders`, `test_results`, `user_product_entitlements`, `wallets`).
3. Verify financial totals match production (`SUM(orders.final_paise)`, `SUM(wallets.balance_paise)`).
4. Run `GET /api/health` and confirm HTTP `200` with `"database": "connected"`.

## Application Rollback Procedure
1. In cPanel **Setup Node.js App**, switch back to the previous release tag/commit (or deploy the last known good artifact).
2. Rebuild frontend assets if reverting client code: `npm ci && npm run build`.
3. Restart the application worker and verify `GET /api/health` returns `200`.
4. **Database rollback:** Only restore a DB backup if a destructive migration occurred; additive indexes and `rate_limit_buckets` are fully backward-compatible and safe to keep across app rollbacks.
5. Check `audit_logs` and Razorpay webhook logs for any transactions captured during rollback windows and reconcile via Admin Finance Console.
