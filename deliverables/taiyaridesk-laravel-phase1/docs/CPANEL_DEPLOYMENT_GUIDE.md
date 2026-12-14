# TaiyariDesk — cPanel Shared Hosting Deployment & Operations Guide

## 1. Recommended cPanel Directory Layout
Keep all Laravel source code, `.env`, private PDF uploads, and backups strictly **outside** `public_html`:

```text
/home/CPANEL_USER/
├── lms_app/                  # Laravel 11 application root (app, config, database, vendor, .env)
├── private_uploads/          # Paid PDFs & private study notes (served only via authorized controllers)
├── backups/                  # Daily automated mysqldump archives (chmod 700)
└── public_html/              # Public web root (copied from lms_app/public + cpanel/public_html/index.php)
```

## 2. PHP 8.2+ Extension Checklist
Enable via **cPanel → Select PHP Version**:
- `pdo_mysql`, `mbstring`, `openssl`, `bcmath`, `ctype`, `fileinfo`, `json`, `tokenizer`, `xml`, `curl`, `zip`, `gd` (or `imagick`).

## 3. MySQL Database Creation & Import
1. Open **cPanel → MySQL Databases**.
2. Create database `cpaneluser_taiyaridesk` (charset `utf8mb4_unicode_ci`).
3. Create database user `cpaneluser_tduser` with a strong 24+ char random password and grant **ALL PRIVILEGES** on `cpaneluser_taiyaridesk`.
4. Import `database/database.sql` via **phpMyAdmin → Import** (or run `php artisan migrate --force` via cPanel Terminal/SSH).

## 4. Production `.env` & Permissions
Configure `/home/CPANEL_USER/lms_app/.env` (chmod `600`):
- `APP_ENV=production`, `APP_DEBUG=false`, `APP_URL=https://taiyaridesk.in`
- `DB_CONNECTION=mysql`, `DB_DATABASE=...`, `DB_USERNAME=...`, `DB_PASSWORD=...`
- `PRIVATE_UPLOADS_PATH=/home/CPANEL_USER/private_uploads`
- Set writable permissions on `storage/` and `bootstrap/cache/` (`chmod -R 775`).

## 5. Production Cache & Composer Commands (SSH / cPanel Terminal)
```bash
cd /home/CPANEL_USER/lms_app
composer install --no-dev --optimize-autoloader
php artisan key:generate --force
php artisan config:cache
php artisan route:cache
php artisan view:cache
```

## 6. Cron Jobs (No Long-Running Daemons Required)
In **cPanel → Cron Jobs**, schedule Laravel's scheduler every minute:
```cron
* * * * * /usr/local/bin/php /home/CPANEL_USER/lms_app/artisan schedule:run >> /dev/null 2>&1
```
Configure `QUEUE_CONNECTION=database` and schedule `queue:work --stop-when-empty` inside `routes/console.php` for shared hosting email & notification dispatch.

## 7. SSL, SMTP & Backups
- **SSL**: Enable **AutoSSL / Let's Encrypt** in cPanel → SSL/TLS Status. `.htaccess` enforces HTTPS 301 redirects.
- **SMTP**: Create `noreply@taiyaridesk.in` in cPanel Email Accounts and configure TLS port `587` in `.env` and Admin → Settings.
- **Daily Backup Cron**:
  ```cron
  0 2 * * * mysqldump --single-transaction -u cpaneluser_tduser -p'YOUR_DB_PASS' cpaneluser_taiyaridesk | gzip > /home/CPANEL_USER/backups/td_$(date +\%F).sql.gz
  ```
- **Restore**: `gunzip < td_YYYY-MM-DD.sql.gz | mysql -u cpaneluser_tduser -p cpaneluser_taiyaridesk`
